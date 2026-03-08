import { NextRequest, NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';

export async function POST(
  req: NextRequest,
  { params }: { params: { projectId: string; chronicleId: string } },
) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { projectId, chronicleId } = params;
  const supabase = createServerClient();

  // Fetch the chronicle
  const { data: chronicle } = await supabase
    .from('chronicles')
    .select('id, org_id, status, content_json')
    .eq('id', chronicleId)
    .eq('project_id', projectId)
    .maybeSingle();

  if (!chronicle) {
    return NextResponse.json({ error: 'Chronicle not found' }, { status: 404 });
  }

  // Verify org membership
  const { data: membership } = await supabase
    .from('team_members')
    .select('id, role')
    .eq('user_id', user.id)
    .eq('org_id', chronicle.org_id)
    .maybeSingle();

  if (!membership) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // Validate chronicle is approved
  if (chronicle.status !== 'approved') {
    return NextResponse.json(
      { error: 'Chronicle must be approved before generating an ERD' },
      { status: 422 },
    );
  }

  // Fetch the body to get prdId
  const body = await req.json().catch(() => ({})) as { orgId?: string; prdId?: string };
  const prdId = body.prdId;

  if (!prdId) {
    return NextResponse.json({ error: 'prdId is required' }, { status: 400 });
  }

  // Fetch the PRD and validate it's approved
  const { data: prd } = await supabase
    .from('prds')
    .select('id, status, content_json, title')
    .eq('id', prdId)
    .eq('chronicle_id', chronicleId)
    .maybeSingle();

  if (!prd) {
    return NextResponse.json({ error: 'PRD not found' }, { status: 404 });
  }

  if (prd.status !== 'approved') {
    return NextResponse.json(
      { error: 'PRD must be approved before generating an ERD' },
      { status: 422 },
    );
  }

  // Build input JSON for the job
  const chronicleContent = JSON.stringify(chronicle.content_json ?? {});
  const prdContent = JSON.stringify(prd.content_json ?? {});

  // Insert the generation job
  const { data: newJob, error: insertError } = await supabase
    .from('ai_generation_jobs')
    .insert({
      org_id: chronicle.org_id,
      project_id: projectId,
      chronicle_id: chronicleId,
      prd_id: prdId,
      job_type: 'erd',
      status: 'queued',
      input_json: {
        chronicle_content: chronicleContent,
        prd_content: prdContent,
        stage: 'erd',
      },
    })
    .select('id')
    .single();

  if (insertError || !newJob) {
    return NextResponse.json({ error: 'Failed to create generation job' }, { status: 500 });
  }

  // Invoke the engineering-analyst Edge Function and await result; on failure mark job failed.
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const serviceRoleKey =
    process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

  try {
    const invokeRes = await fetch(`${supabaseUrl}/functions/v1/engineering-analyst`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serviceRoleKey}`,
      },
      body: JSON.stringify({
        org_id: chronicle.org_id,
        project_id: projectId,
        chronicle_id: chronicleId,
        prd_id: prdId,
        stage: 'erd',
        job_id: newJob.id,
      }),
    });

    const invokeData = (await invokeRes.json().catch(() => ({}))) as { status?: string; error?: string; events?: unknown[] };
    if (!invokeRes.ok || invokeData.status === 'failed') {
      const errorMessage = invokeData.error ?? `Edge function returned ${invokeRes.status}`;
      await supabase
        .from('ai_generation_jobs')
        .update({ status: 'failed', error_message: errorMessage, updated_at: new Date().toISOString() })
        .eq('id', newJob.id);
      return NextResponse.json(
        { error: errorMessage, job_id: newJob.id, status: 'failed' },
        { status: 502 },
      );
    }
    if (invokeData.status === 'succeeded' && Array.isArray(invokeData.events)) {
      return NextResponse.json({
        job_id: newJob.id,
        status: 'succeeded',
        events: invokeData.events,
      });
    }
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Invocation failed';
    await supabase
      .from('ai_generation_jobs')
      .update({ status: 'failed', error_message: errorMessage, updated_at: new Date().toISOString() })
      .eq('id', newJob.id);
    return NextResponse.json(
      { error: errorMessage, job_id: newJob.id, status: 'failed' },
      { status: 502 },
    );
  }

  return NextResponse.json({ job_id: newJob.id, status: 'queued' });
}

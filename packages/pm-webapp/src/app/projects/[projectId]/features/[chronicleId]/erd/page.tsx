import { redirect, notFound } from 'next/navigation';
import { getUser } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { ErdSplitPaneEditor } from '@/components/editor/ErdSplitPaneEditor';

interface Props {
  params: { projectId: string; chronicleId: string };
}

export default async function ErdPage({ params }: Props) {
  const { projectId, chronicleId } = params;

  const user = await getUser();
  if (!user) {
    redirect('/login');
  }

  const supabase = createServerClient();

  // Fetch chronicle
  const { data: chronicle } = await supabase
    .from('chronicles')
    .select('id, title, status, org_id, project_id')
    .eq('id', chronicleId)
    .eq('project_id', projectId)
    .maybeSingle();

  if (!chronicle) notFound();

  // Verify membership
  const { data: membership } = await supabase
    .from('team_members')
    .select('id, role')
    .eq('user_id', user.id)
    .eq('org_id', chronicle.org_id)
    .maybeSingle();

  if (!membership) {
    redirect('/access-restricted');
  }

  // Fetch linked PRD (must be approved to enter this page)
  const { data: prds } = await supabase
    .from('prds')
    .select('id, title, status, content_json, version')
    .eq('chronicle_id', chronicleId)
    .order('created_at', { ascending: false })
    .limit(1);

  const prd = prds?.[0] ?? null;

  if (!prd || prd.status !== 'approved') {
    redirect(`/projects/${projectId}/chronicles/${chronicleId}`);
  }

  // Fetch existing ERD (if any)
  const { data: erdRows } = await supabase
    .from('erds')
    .select('id, title, status, content_dsv')
    .eq('chronicle_id', chronicleId)
    .order('created_at', { ascending: false })
    .limit(1);

  const existingErd = erdRows?.[0] ?? null;

  // Fetch any active generation job for this chronicle + erd
  const { data: jobRows } = await supabase
    .from('ai_generation_jobs')
    .select('id, status, result_json, error_message')
    .eq('chronicle_id', chronicleId)
    .eq('job_type', 'erd')
    .in('status', ['queued', 'running', 'succeeded', 'failed'])
    .order('created_at', { ascending: false })
    .limit(1);

  const activeJob = jobRows?.[0] ?? null;

  return (
    <ErdSplitPaneEditor
      projectId={projectId}
      chronicleId={chronicleId}
      chronicleTitle={chronicle.title}
      prdId={prd.id}
      prdTitle={prd.title}
      orgId={chronicle.org_id}
      currentUserId={user.id}
      userRole={membership.role}
      initialErd={existingErd ? {
        id: existingErd.id,
        title: existingErd.title,
        status: existingErd.status,
        content: existingErd.content_dsv ?? '',
      } : null}
      initialJob={activeJob ? {
        id: activeJob.id,
        status: activeJob.status as 'queued' | 'running' | 'succeeded' | 'failed',
        resultJson: activeJob.result_json as Record<string, unknown> | null,
        errorMessage: activeJob.error_message,
      } : null}
    />
  );
}

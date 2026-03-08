import { NextRequest, NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import type { SoftClaim } from '@/lib/types';

interface ArtifactTreeResponse {
  chronicle: { id: string; title: string; status: string };
  prd: { id: string; title: string; status: string; version: string | null } | null;
  erd: { id: string; title: string; status: string } | null;
  specs: Array<{ id: string; title: string; status: string }>;
  tasks: { total: number; done: number };
  softClaims: SoftClaim[];
}

export async function GET(
  _req: NextRequest,
  { params }: { params: { projectId: string; chronicleId: string } },
) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { projectId, chronicleId } = params;
  const supabase = createServerClient();

  // Fetch the chronicle with strict project scoping (id + project_id)
  const { data: chronicle, error: chronicleError } = await supabase
    .from('chronicles')
    .select('id, title, status, org_id, project_id')
    .eq('id', chronicleId)
    .eq('project_id', projectId)
    .maybeSingle();

  if (chronicleError || !chronicle) {
    return NextResponse.json({ error: 'Chronicle not found' }, { status: 404 });
  }

  // Verify org membership
  const { data: membership } = await supabase
    .from('team_members')
    .select('id')
    .eq('user_id', user.id)
    .eq('org_id', chronicle.org_id)
    .maybeSingle();

  if (!membership) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // Fetch the latest approved PRD linked to this chronicle
  const { data: prds } = await supabase
    .from('prds')
    .select('id, title, status, version')
    .eq('chronicle_id', chronicleId)
    .order('created_at', { ascending: false })
    .limit(1);

  const prd = prds?.[0] ?? null;

  // Fetch ERD linked to this chronicle (via chronicle_id or via handoff_packages)
  const { data: directErds } = await supabase
    .from('erds')
    .select('id, title, status')
    .eq('chronicle_id', chronicleId)
    .order('created_at', { ascending: false })
    .limit(1);

  let erd = directErds?.[0] ?? null;

  if (!erd) {
    // Fallback: look up via handoff_packages
    const { data: handoffPackages } = await supabase
      .from('handoff_packages')
      .select('id')
      .eq('chronicle_id', chronicleId)
      .limit(1);

    const handoffId = handoffPackages?.[0]?.id;
    if (handoffId) {
      const { data: handoffErds } = await supabase
        .from('erds')
        .select('id, title, status')
        .eq('handoff_id', handoffId)
        .order('created_at', { ascending: false })
        .limit(1);
      erd = handoffErds?.[0] ?? null;
    }
  }

  // Fetch specs linked to this chronicle's ERD
  let specs: Array<{ id: string; title: string; status: string }> = [];
  if (erd) {
    const { data: specsData } = await supabase
      .from('specs')
      .select('id, title, status')
      .eq('erd_id', erd.id);
    specs = specsData ?? [];
  }

  // Fetch task counts for specs
  let tasksTotal = 0;
  let tasksDone = 0;
  if (specs.length > 0) {
    const specIds = specs.map(s => s.id);
    const { data: tasks } = await supabase
      .from('tasks')
      .select('id, status')
      .in('spec_id', specIds);

    tasksTotal = tasks?.length ?? 0;
    tasksDone = tasks?.filter(t => t.status === 'completed').length ?? 0;
  }

  // Fetch feature claims for this chronicle
  const { data: claimsData } = await supabase
    .from('feature_claims')
    .select('id, feature_id, engineer_id, engineer_name, status, created_at')
    .eq('feature_id', chronicleId)
    .eq('status', 'active');

  const softClaims: SoftClaim[] = (claimsData ?? []).map(c => ({
    id: c.id,
    feature_id: c.feature_id,
    engineer_id: c.engineer_id,
    engineer_name: c.engineer_name,
    status: c.status as 'active' | 'cleared',
    created_at: c.created_at,
  }));

  const response: ArtifactTreeResponse = {
    chronicle: {
      id: chronicle.id,
      title: chronicle.title,
      status: chronicle.status,
    },
    prd: prd
      ? {
          id: prd.id,
          title: prd.title,
          status: prd.status,
          version: prd.version ?? null,
        }
      : null,
    erd: erd
      ? { id: erd.id, title: erd.title, status: erd.status }
      : null,
    specs,
    tasks: { total: tasksTotal, done: tasksDone },
    softClaims,
  };

  return NextResponse.json(response);
}

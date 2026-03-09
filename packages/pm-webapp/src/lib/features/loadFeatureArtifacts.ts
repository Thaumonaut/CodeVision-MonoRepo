import { createServerClient } from '@/lib/supabase/server';
import type { SoftClaim } from '@/lib/types';

export interface FeatureArtifacts {
  chronicle: { id: string; title: string; status: string; org_id: string; updated_at: string };
  prd: { id: string; title: string; status: string; version: string | null; updated_at: string } | null;
  erd: { id: string; title: string; status: string; updated_at: string } | null;
  specs: Array<{ id: string; title: string; status: string; updated_at: string }>;
  tasks: { total: number; done: number };
  softClaims: SoftClaim[];
  latestHandoff: {
    id: string;
    status: string;
    version: string | null;
    sequence: string | null;
    created_at: string;
  } | null;
}

/**
 * Canonical server-side loader for a feature's full artifact tree.
 * Used by both the Feature Detail page and the artifact-tree API route.
 * Does NOT perform auth/membership checks — callers are responsible for that.
 */
export async function loadFeatureArtifacts(
  projectId: string,
  chronicleId: string,
): Promise<FeatureArtifacts | null> {
  const supabase = createServerClient();

  const { data: chronicle } = await supabase
    .from('chronicles')
    .select('id, title, status, org_id, updated_at')
    .eq('id', chronicleId)
    .eq('project_id', projectId)
    .maybeSingle();

  if (!chronicle) return null;

  // Fetch latest PRD and latest handoff in parallel
  const [prdsResult, handoffsResult] = await Promise.all([
    supabase
      .from('prds')
      .select('id, title, status, version, updated_at')
      .eq('chronicle_id', chronicleId)
      .order('created_at', { ascending: false })
      .limit(1),
    supabase
      .from('handoff_packages')
      .select('id, status, version, sequence, created_at')
      .eq('chronicle_id', chronicleId)
      .order('created_at', { ascending: false })
      .limit(1),
  ]);

  const prd = prdsResult.data?.[0] ?? null;
  const latestHandoff = handoffsResult.data?.[0] ?? null;

  // Fetch ERD — direct chronicle_id link first, then fallback via latest handoff
  const { data: directErds } = await supabase
    .from('erds')
    .select('id, title, status, updated_at')
    .eq('chronicle_id', chronicleId)
    .order('created_at', { ascending: false })
    .limit(1);

  let erd = directErds?.[0] ?? null;

  if (!erd && latestHandoff) {
    const { data: handoffErds } = await supabase
      .from('erds')
      .select('id, title, status, updated_at')
      .eq('handoff_id', latestHandoff.id)
      .order('created_at', { ascending: false })
      .limit(1);
    erd = handoffErds?.[0] ?? null;
  }

  // Fetch specs linked to the ERD
  let specs: Array<{ id: string; title: string; status: string; updated_at: string }> = [];
  if (erd) {
    const { data: specsData } = await supabase
      .from('specs')
      .select('id, title, status, updated_at')
      .eq('erd_id', erd.id);
    specs = specsData ?? [];
  }

  // Fetch task counts
  let tasksTotal = 0;
  let tasksDone = 0;
  if (specs.length > 0) {
    const specIds = specs.map(s => s.id);
    const { data: tasks } = await supabase
      .from('tasks')
      .select('id, status')
      .in('spec_id', specIds);
    tasksTotal = tasks?.length ?? 0;
    tasksDone = tasks?.filter(t => (t as { status: string }).status === 'done').length ?? 0;
  }

  // Fetch active soft claims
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

  return {
    chronicle,
    prd,
    erd,
    specs,
    tasks: { total: tasksTotal, done: tasksDone },
    softClaims,
    latestHandoff,
  };
}

import { redirect, notFound } from 'next/navigation';
import { getUser } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { SpecHubClient } from './SpecHubClient';

interface Props {
  params: { projectId: string; chronicleId: string };
}

export default async function SpecHubPage({ params }: Props) {
  const { projectId, chronicleId } = params;

  const user = await getUser();
  if (!user) {
    redirect('/login');
  }

  const supabase = createServerClient();

  const { data: chronicle } = await supabase
    .from('chronicles')
    .select('id, title, org_id')
    .eq('id', chronicleId)
    .eq('project_id', projectId)
    .maybeSingle();

  if (!chronicle) notFound();

  const { data: membership } = await supabase
    .from('team_members')
    .select('id, role')
    .eq('user_id', user.id)
    .eq('org_id', chronicle.org_id)
    .maybeSingle();

  if (!membership) {
    redirect('/access-restricted');
  }

  const { data: prds } = await supabase
    .from('prds')
    .select('id, title, status')
    .eq('chronicle_id', chronicleId)
    .order('created_at', { ascending: false })
    .limit(1);

  const prd = prds?.[0] ?? null;
  if (!prd || prd.status !== 'approved') {
    redirect(`/projects/${projectId}/chronicles/${chronicleId}`);
  }

  const { data: erdRows } = await supabase
    .from('erds')
    .select('id, title, status')
    .eq('chronicle_id', chronicleId)
    .order('created_at', { ascending: false })
    .limit(1);

  const erd = erdRows?.[0] ?? null;
  if (!erd) {
    redirect(`/projects/${projectId}/features/${chronicleId}/erd`);
  }

  const { data: specs } = await supabase
    .from('specs')
    .select('id, title, status')
    .eq('erd_id', erd.id)
    .order('created_at', { ascending: false });

  const { data: latestSpecJob } = await supabase
    .from('ai_generation_jobs')
    .select('id, status, error_message')
    .eq('chronicle_id', chronicleId)
    .eq('job_type', 'spec')
    .in('status', ['queued', 'running', 'succeeded', 'failed'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  return (
    <SpecHubClient
      projectId={projectId}
      chronicleId={chronicleId}
      chronicleTitle={chronicle.title}
      prdId={prd.id}
      prdTitle={prd.title}
      erdId={erd.id}
      orgId={chronicle.org_id}
      specs={specs ?? []}
      latestJob={
        latestSpecJob
          ? {
              id: latestSpecJob.id,
              status: latestSpecJob.status as 'queued' | 'running' | 'succeeded' | 'failed',
              errorMessage: latestSpecJob.error_message,
            }
          : null
      }
    />
  );
}

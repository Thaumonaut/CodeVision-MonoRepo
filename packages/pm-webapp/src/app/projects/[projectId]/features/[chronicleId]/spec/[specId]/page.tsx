import { redirect, notFound } from 'next/navigation';
import { getUser } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';
import { SpecSplitPaneEditor } from '@/components/editor/SpecSplitPaneEditor';

interface Props {
  params: { projectId: string; chronicleId: string; specId: string };
}

export default async function SpecDocumentPage({ params }: Props) {
  const { projectId, chronicleId, specId } = params;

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

  const { data: spec } = await supabase
    .from('specs')
    .select('id, title, status, content_dsv, erd_id, project_id')
    .eq('id', specId)
    .eq('project_id', projectId)
    .maybeSingle();

  if (!spec) notFound();

  return (
    <SpecSplitPaneEditor
      projectId={projectId}
      chronicleId={chronicleId}
      chronicleTitle={chronicle.title}
      specTitle={spec.title}
      orgId={chronicle.org_id}
      currentUserId={user.id}
      initialSpec={{
        id: spec.id,
        title: spec.title,
        status: spec.status,
        content: spec.content_dsv ?? '',
      }}
    />
  );
}

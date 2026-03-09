import { NextRequest, NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { createServerClient, createServiceRoleClient } from '@/lib/supabase/server';

export async function DELETE(
  _req: NextRequest,
  { params }: { params: { projectId: string; chronicleId: string } },
) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { projectId, chronicleId } = params;
  const supabase = createServerClient();

  const { data: chronicle, error: chronicleError } = await supabase
    .from('chronicles')
    .select('id, org_id, project_id')
    .eq('id', chronicleId)
    .eq('project_id', projectId)
    .maybeSingle();

  if (chronicleError || !chronicle) {
    return NextResponse.json({ error: 'Chronicle not found' }, { status: 404 });
  }

  const { data: membership } = await supabase
    .from('team_members')
    .select('role')
    .eq('user_id', user.id)
    .eq('org_id', chronicle.org_id)
    .maybeSingle();

  if (!membership || !['pm', 'admin'].includes(membership.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const service = createServiceRoleClient();

  const { error: rpcError } = await service.rpc('delete_feature_by_chronicle', {
    p_chronicle_id: chronicleId,
  });

  if (rpcError) {
    const msg = rpcError.message ?? '';
    if (msg.includes('active handoff')) {
      return NextResponse.json(
        { error: 'Cannot delete: an active handoff exists. Cancel or archive the handoff first.' },
        { status: 409 },
      );
    }
    return NextResponse.json(
      { error: msg || 'Failed to delete feature' },
      { status: 500 },
    );
  }

  return NextResponse.json({ success: true }, { status: 200 });
}

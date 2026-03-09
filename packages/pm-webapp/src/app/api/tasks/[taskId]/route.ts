import { NextRequest, NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { createServerClient, createServiceRoleClient } from '@/lib/supabase/server';

export async function DELETE(
  _req: NextRequest,
  { params }: { params: { taskId: string } },
) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { taskId } = params;
  const supabase = createServerClient();

  const { data: task, error: taskError } = await supabase
    .from('tasks')
    .select('id, org_id')
    .eq('id', taskId)
    .maybeSingle();

  if (taskError || !task) {
    return NextResponse.json({ error: 'Task not found' }, { status: 404 });
  }

  const { data: membership } = await supabase
    .from('team_members')
    .select('id')
    .eq('user_id', user.id)
    .eq('org_id', task.org_id)
    .maybeSingle();

  if (!membership) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const service = createServiceRoleClient();
  const { error: deleteError } = await service.from('tasks').delete().eq('id', taskId);

  if (deleteError) {
    return NextResponse.json(
      { error: deleteError.message ?? 'Failed to delete task' },
      { status: 500 },
    );
  }

  return NextResponse.json({ success: true }, { status: 200 });
}

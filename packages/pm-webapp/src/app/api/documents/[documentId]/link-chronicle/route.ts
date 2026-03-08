import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase/server';
import { getUser } from '@/lib/auth';

export async function PATCH(
  req: NextRequest,
  { params }: { params: { documentId: string } },
) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { documentId } = params;
  let body: { chronicleId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { chronicleId } = body;
  if (!chronicleId || typeof chronicleId !== 'string') {
    return NextResponse.json({ error: 'chronicleId is required' }, { status: 400 });
  }

  const supabase = createServerClient();

  const { data: prd, error: fetchError } = await supabase
    .from('prds')
    .select('id, org_id, project_id')
    .eq('id', documentId)
    .maybeSingle();

  if (fetchError || !prd) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 });
  }

  const { data: membership } = await supabase
    .from('team_members')
    .select('org_id')
    .eq('user_id', user.id)
    .eq('org_id', prd.org_id)
    .maybeSingle();

  if (!membership) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { data: chronicle, error: chronicleError } = await supabase
    .from('chronicles')
    .select('id')
    .eq('id', chronicleId)
    .eq('project_id', prd.project_id)
    .maybeSingle();

  if (chronicleError || !chronicle) {
    return NextResponse.json({ error: 'Chronicle not found or does not belong to this project' }, { status: 400 });
  }

  const { error: updateError } = await supabase
    .from('prds')
    .update({ chronicle_id: chronicleId })
    .eq('id', documentId);

  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 });
  }

  return NextResponse.json({ chronicle_id: chronicleId });
}

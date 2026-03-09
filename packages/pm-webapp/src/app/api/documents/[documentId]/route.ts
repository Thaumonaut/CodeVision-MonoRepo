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
  const body = await req.json();
  const { documentType, contentJson, expectedRevision, title } = body as {
    documentType: 'chronicle' | 'prd';
    contentJson?: object;
    expectedRevision?: number;
    title?: string;
  };

  const supabase = createServerClient();
  const table = documentType === 'chronicle' ? 'chronicles' : 'prds';

  const { data: doc, error: fetchError } = await supabase
    .from(table)
    .select('id, org_id, revision')
    .eq('id', documentId)
    .maybeSingle();

  if (fetchError || !doc) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 });
  }

  const { data: membership } = await supabase
    .from('team_members')
    .select('org_id')
    .eq('user_id', user.id)
    .eq('org_id', doc.org_id)
    .maybeSingle();

  if (!membership) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const isContentUpdate = contentJson !== undefined;
  const updatePayload: {
    revision?: number;
    updated_at: string;
    content_json?: object;
    title?: string;
  } = {
    updated_at: new Date().toISOString(),
  };
  if (isContentUpdate) {
    updatePayload.content_json = contentJson;
    updatePayload.revision = doc.revision + 1;
  }
  if (title !== undefined && typeof title === 'string') {
    updatePayload.title = title.trim() || undefined;
  }

  const matchRevision = isContentUpdate ? (expectedRevision ?? doc.revision) : doc.revision;

  const { data: updated, error: updateError } = await supabase
    .from(table)
    .update(updatePayload)
    .eq('id', documentId)
    .eq('revision', matchRevision)
    .select('content_json, revision, title')
    .maybeSingle();

  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 });
  }

  if (!updated) {
    return NextResponse.json({ error: 'revision_conflict' }, { status: 409 });
  }

  return NextResponse.json(updated);
}

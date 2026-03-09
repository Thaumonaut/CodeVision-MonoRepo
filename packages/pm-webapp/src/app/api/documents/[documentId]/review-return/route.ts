import { NextRequest, NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { createServiceRoleClient } from '@/lib/supabase/server';

const DOCUMENT_TABLES: Record<string, string> = {
  chronicle: 'chronicles',
  prd: 'prds',
  erd: 'erds',
  spec: 'specs',
};

export async function POST(
  req: NextRequest,
  { params }: { params: { documentId: string } },
) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { documentId } = params;
  const body = await req.json() as {
    reviewRequestId?: string | null;
    comments?: string;
    documentType?: 'chronicle' | 'prd' | 'erd' | 'spec';
  };
  const { reviewRequestId, comments, documentType } = body;

  const serviceSupabase = createServiceRoleClient();

  // Flow 1: Return with a pending review request (reviewer returns)
  if (reviewRequestId && comments?.trim()) {
    const { data: reviewRequest } = await serviceSupabase
      .from('document_review_requests')
      .select('id, reviewer_id, author_id, document_type')
      .eq('id', reviewRequestId)
      .eq('document_id', documentId)
      .eq('status', 'pending')
      .maybeSingle();

    if (!reviewRequest) {
      return NextResponse.json({ error: 'Review request not found' }, { status: 404 });
    }

    if (reviewRequest.reviewer_id !== user.id) {
      return NextResponse.json({ error: 'Forbidden: you are not the reviewer' }, { status: 403 });
    }

    const now = new Date().toISOString();

    await serviceSupabase
      .from('document_review_requests')
      .update({
        status: 'returned',
        comments: comments.trim(),
        resolved_at: now,
      })
      .eq('id', reviewRequestId);

    const table = reviewRequest.document_type === 'chronicle' ? 'chronicles' : 'prds';
    await serviceSupabase
      .from(table)
      .update({ status: 'returned' })
      .eq('id', documentId);

    if (reviewRequest.author_id) {
      await serviceSupabase
        .channel(`review_returned:${reviewRequest.author_id}`)
        .send({
          type: 'broadcast',
          event: 'review_returned',
          payload: {
            document_id: documentId,
            document_type: reviewRequest.document_type,
            comments: comments.trim(),
          },
        });
    }

    return NextResponse.json({ ok: true });
  }

  // Flow 2: Direct document return without review request (erd/spec and self-return flows)
  if (!comments?.trim() || !documentType) {
    return NextResponse.json(
      { error: 'Missing comments, or for direct return provide documentType and comments' },
      { status: 400 },
    );
  }

  const table = DOCUMENT_TABLES[documentType];
  if (!table) {
    return NextResponse.json({ error: 'Invalid documentType' }, { status: 400 });
  }

  const { data: doc } = await serviceSupabase
    .from(table)
    .select('org_id')
    .eq('id', documentId)
    .maybeSingle();

  if (!doc) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 });
  }

  const { data: membership } = await serviceSupabase
    .from('team_members')
    .select('id')
    .eq('user_id', user.id)
    .eq('org_id', doc.org_id)
    .maybeSingle();

  if (!membership) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { error: updateError } = await serviceSupabase
    .from(table)
    .update({ status: 'returned' })
    .eq('id', documentId);

  if (updateError) {
    return NextResponse.json({ error: updateError.message ?? 'Failed to update document' }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

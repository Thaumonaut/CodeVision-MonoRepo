import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase/server';
import { getUser } from '@/lib/auth';
import type { DocumentPatch } from '@/lib/types';

async function getDocOrgId(
  supabase: ReturnType<typeof createServerClient>,
  documentId: string,
  documentType: 'chronicle' | 'prd',
): Promise<{ orgId: string; revision: number } | null> {
  const table = documentType === 'chronicle' ? 'chronicles' : 'prds';
  const { data, error } = await supabase
    .from(table)
    .select('org_id, revision')
    .eq('id', documentId)
    .maybeSingle();
  if (error || !data) return null;
  return { orgId: data.org_id, revision: data.revision };
}

async function verifyMembership(
  supabase: ReturnType<typeof createServerClient>,
  userId: string,
  orgId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from('team_members')
    .select('org_id')
    .eq('user_id', userId)
    .eq('org_id', orgId)
    .maybeSingle();
  return !!data;
}

export async function GET(
  _req: NextRequest,
  { params }: { params: { documentId: string } },
) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { documentId } = params;
  const supabase = createServerClient();

  const { data: conflicts, error } = await supabase
    .from('document_patch_conflicts')
    .select('*')
    .eq('document_id', documentId)
    .eq('status', 'pending')
    .order('created_at', { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(conflicts ?? []);
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { documentId: string } },
) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { documentId } = params;
  const body = await req.json();
  const { patch_id, resolution, documentType } = body as {
    patch_id: string;
    resolution: 'accepted' | 'rejected';
    documentType: 'chronicle' | 'prd';
  };

  const supabase = createServerClient();
  const docInfo = await getDocOrgId(supabase, documentId, documentType);
  if (!docInfo) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 });
  }

  const isMember = await verifyMembership(supabase, user.id, docInfo.orgId);
  if (!isMember) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const now = new Date().toISOString();

  if (resolution === 'accepted') {
    const { data: conflict, error: conflictError } = await supabase
      .from('document_patch_conflicts')
      .select('*')
      .eq('patch_id', patch_id)
      .eq('document_id', documentId)
      .maybeSingle();

    if (conflictError || !conflict) {
      return NextResponse.json({ error: 'Conflict not found' }, { status: 404 });
    }

    const table = documentType === 'chronicle' ? 'chronicles' : 'prds';
    const { data: doc } = await supabase
      .from(table)
      .select('content_json, revision')
      .eq('id', documentId)
      .maybeSingle();

    if (doc) {
      const currentContent = (doc.content_json as Record<string, string>) ?? {};
      const fieldKey = conflict.field;
      const updatedContent = { ...currentContent, [fieldKey]: conflict.value };

      await supabase
        .from(table)
        .update({
          content_json: updatedContent,
          revision: doc.revision + 1,
          updated_at: now,
        })
        .eq('id', documentId);
    }

    await supabase
      .from('document_patch_conflicts')
      .update({
        status: 'accepted',
        resolved_at: now,
        resolved_by: user.id,
      })
      .eq('patch_id', patch_id)
      .eq('document_id', documentId);
  } else {
    await supabase
      .from('document_patch_conflicts')
      .update({
        status: 'rejected',
        resolved_at: now,
        resolved_by: user.id,
      })
      .eq('patch_id', patch_id)
      .eq('document_id', documentId);
  }

  return NextResponse.json({ success: true });
}

export async function POST(
  req: NextRequest,
  { params }: { params: { documentId: string } },
) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { documentId } = params;
  const body = await req.json();
  const { patch, currentRevision, documentType, orgId } = body as {
    patch: DocumentPatch;
    currentRevision: number;
    documentType: 'chronicle' | 'prd';
    orgId: string;
  };

  const supabase = createServerClient();
  const isMember = await verifyMembership(supabase, user.id, orgId);
  if (!isMember) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { data: created, error } = await supabase
    .from('document_patch_conflicts')
    .insert({
      document_id: documentId,
      document_type: documentType,
      org_id: orgId,
      patch_id: patch.patch_id,
      patch_payload_json: patch,
      base_revision: patch.base_revision,
      current_revision: currentRevision,
      section: patch.section,
      field: patch.field,
      value: patch.value,
      status: 'pending',
    })
    .select()
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(created);
}

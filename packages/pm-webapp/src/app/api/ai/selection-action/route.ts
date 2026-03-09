import { NextRequest, NextResponse } from 'next/server';
import { createServerClient, getServiceRoleKey } from '@/lib/supabase/server';
import { getUser } from '@/lib/auth';
import type { SelectionActionRequest } from '@/lib/types';

const VALID_ACTIONS = ['improve', 'expand', 'shorten', 'rewrite'] as const;

function computeFingerprint(selectedText: string, sectionKey: string, expectedRevision: number): string {
  return Buffer.from(selectedText + sectionKey + expectedRevision, 'utf8').toString('base64').slice(0, 32);
}

export async function POST(req: NextRequest) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: SelectionActionRequest;
  try {
    body = (await req.json()) as SelectionActionRequest;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const {
    documentId,
    documentType,
    sectionKey,
    action,
    selectedText,
    expectedRevision,
    selectionFingerprint,
  } = body;

  if (!VALID_ACTIONS.includes(action as (typeof VALID_ACTIONS)[number])) {
    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  }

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

  if (doc.revision !== expectedRevision) {
    return NextResponse.json(
      { code: 'revision_conflict', latestRevision: doc.revision },
      { status: 409 },
    );
  }

  const expectedFingerprint = computeFingerprint(selectedText, sectionKey, expectedRevision);
  if (selectionFingerprint !== expectedFingerprint) {
    return NextResponse.json(
      { code: 'selection_mismatch', latestRevision: doc.revision },
      { status: 409 },
    );
  }

  const serviceRoleKey = getServiceRoleKey();
  if (!serviceRoleKey) {
    return NextResponse.json(
      { error: 'Server misconfiguration: service role key not set' },
      { status: 500 },
    );
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const functionName = documentType === 'chronicle' ? 'chronicle-analyst' : 'prd-analyst';
  const edgeUrl = `${supabaseUrl}/functions/v1/${functionName}`;

  const efBody = {
    selection_edit: true,
    document_id: documentId,
    section_key: sectionKey,
    action,
    selected_text: selectedText,
    current_revision: expectedRevision,
  };

  let efRes: Response;
  try {
    efRes = await fetch(edgeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serviceRoleKey}`,
      },
      body: JSON.stringify(efBody),
    });
  } catch (err) {
    return NextResponse.json(
      { error: 'Edge function request failed' },
      { status: 502 },
    );
  }

  if (!efRes.ok) {
    return NextResponse.json(
      { error: 'Edge function error' },
      { status: 502 },
    );
  }

  let data: { replacement_text?: string };
  try {
    data = (await efRes.json()) as { replacement_text?: string };
  } catch {
    return NextResponse.json(
      { error: 'Invalid response from edge function' },
      { status: 502 },
    );
  }

  const replacementText = data.replacement_text ?? '';

  const { data: docAtApply } = await supabase
    .from(table)
    .select('revision')
    .eq('id', documentId)
    .maybeSingle();

  if (!docAtApply || docAtApply.revision !== expectedRevision) {
    return NextResponse.json(
      { code: 'revision_conflict', latestRevision: docAtApply?.revision ?? null },
      { status: 409 },
    );
  }

  return NextResponse.json({
    replacementText,
    appliedRevision: doc.revision,
  });
}

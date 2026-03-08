import { NextRequest, NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { createServerClient } from '@/lib/supabase/server';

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
    documentType: 'chronicle' | 'prd' | 'erd' | 'spec';
    approvalAttemptId: string;
    requestingUserId?: string;
  };
  const { documentType, approvalAttemptId } = body;

  // Verify org membership
  const supabase = createServerClient();
  const table =
    documentType === 'chronicle'
      ? 'chronicles'
      : documentType === 'prd'
      ? 'prds'
      : documentType === 'erd'
      ? 'erds'
      : 'specs';

  const { data: doc } = await supabase
    .from(table)
    .select('org_id')
    .eq('id', documentId)
    .maybeSingle();

  if (!doc) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 });
  }

  const { data: membership } = await supabase
    .from('team_members')
    .select('id')
    .eq('user_id', user.id)
    .eq('org_id', doc.org_id)
    .maybeSingle();

  if (!membership) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // Forward to the approve-document Edge Function
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const serviceRoleKey =
    process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

  const edgeFnUrl = `${supabaseUrl}/functions/v1/approve-document`;

  const internalFunctionsSecret =
    process.env.INTERNAL_FUNCTIONS_SECRET ?? '';

  try {
    const edgeRes = await fetch(edgeFnUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serviceRoleKey}`,
        'x-internal-secret': internalFunctionsSecret,
      },
      body: JSON.stringify({
        document_id: documentId,
        document_type: documentType,
        requesting_user_id: user.id,
        approval_attempt_id: approvalAttemptId,
      }),
    });

    const data = await edgeRes.json();
    return NextResponse.json(data, { status: edgeRes.ok ? 200 : edgeRes.status });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Edge function call failed' },
      { status: 502 },
    );
  }
}

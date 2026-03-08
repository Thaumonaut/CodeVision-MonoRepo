import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase/server';
import { getUser } from '@/lib/auth';
import type { ChatMessage } from '@/lib/types';

export async function PATCH(req: NextRequest) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json();
  const {
    sessionId,
    documentId,
    documentType,
    orgId,
    messages,
    loopPhase,
    openAssumptions,
  } = body as {
    sessionId?: string;
    documentId: string;
    documentType: 'chronicle' | 'prd';
    orgId: string;
    messages: ChatMessage[];
    loopPhase?: string;
    openAssumptions?: object[];
  };

  if (!documentId || !documentType || !orgId) {
    return NextResponse.json(
      { error: 'Missing required fields: documentId, documentType, orgId' },
      { status: 400 },
    );
  }

  const supabase = createServerClient();

  const upsertPayload: Record<string, unknown> = {
    document_id: documentId,
    document_type: documentType,
    org_id: orgId,
    messages_json: Array.isArray(messages) ? messages : [],
    loop_phase: loopPhase ?? null,
    open_assumptions: Array.isArray(openAssumptions) ? openAssumptions : null,
    updated_at: new Date().toISOString(),
  };

  let data: { id: string } | null = null;
  let error: { message: string } | null = null;

  if (sessionId) {
    const result = await supabase
      .from('chat_sessions')
      .update(upsertPayload)
      .eq('id', sessionId)
      .select('id')
      .maybeSingle();
    data = result.data;
    error = result.error;
  } else {
    const result = await supabase
      .from('chat_sessions')
      .insert(upsertPayload)
      .select('id')
      .maybeSingle();
    data = result.data;
    error = result.error;
  }

  if (error) {
    console.error('[PATCH /api/ai/chat/session] Supabase error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ session_id: data?.id });
}

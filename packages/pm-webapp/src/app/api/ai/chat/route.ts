import { NextRequest, NextResponse } from 'next/server';
import { createServerClient, getServiceRoleKey, getAnonKey } from '@/lib/supabase/server';
import { getUser } from '@/lib/auth';

export async function POST(req: NextRequest) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const serviceRoleKey = getServiceRoleKey();
  if (!serviceRoleKey) {
    return NextResponse.json(
      {
        error:
          'Server misconfiguration: set SUPABASE_SERVICE_ROLE_KEY or SUPABASE_SECRET_KEY in .env.local to the service_role secret from Supabase Dashboard → Project Settings → API.',
      },
      { status: 500 },
    );
  }

  const body = await req.json();
  const {
    sessionId,
    documentId,
    projectId,
    documentType,
    message,
    contentSnapshot,
    currentRevision,
  } = body as {
    sessionId?: string;
    documentId: string;
    projectId?: string;
    documentType: 'chronicle' | 'prd';
    message: string;
    contentSnapshot: object;
    currentRevision: number;
    wizard_mode?: boolean;
  };

  const supabase = createServerClient();
  const table = documentType === 'chronicle' ? 'chronicles' : 'prds';

  const { data: doc, error: docError } = await supabase
    .from(table)
    .select('id, org_id, status')
    .eq('id', documentId)
    .maybeSingle();

  if (docError || !doc) {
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

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const functionName = documentType === 'chronicle' ? 'chronicle-analyst' : 'prd-analyst';
  const edgeFunctionUrl = `${supabaseUrl}/functions/v1/${functionName}`;

  const payload = {
    session_id: sessionId,
    document_id: documentId,
    ...(projectId && { project_id: projectId }),
    user_message: message,
    document_snapshot: contentSnapshot,
    current_revision: currentRevision,
    ...(documentType === 'chronicle' && doc && (doc as { status?: string }).status === 'wizard' && { wizard_mode: true }),
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4000);

  let efResponse: Response;
  let timedOut = false;

  try {
    efResponse = await fetch(edgeFunctionUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serviceRoleKey}`,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
  } catch {
    clearTimeout(timeoutId);
    timedOut = true;

    const warmingEncoder = new TextEncoder();
    const warmingStream = new ReadableStream({
      async start(controller) {
        controller.enqueue(
          warmingEncoder.encode(`data: ${JSON.stringify({ type: 'warming' })}\n\n`),
        );

        try {
          const retryResponse = await fetch(edgeFunctionUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${serviceRoleKey}`,
            },
            body: JSON.stringify(payload),
          });

          if (retryResponse.ok && retryResponse.body) {
            const reader = retryResponse.body.getReader();
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              controller.enqueue(value);
            }
          } else {
            const errBody = await retryResponse.text().catch(() => '');
            controller.enqueue(
              warmingEncoder.encode(
                `data: ${JSON.stringify({ type: 'error', message: errBody || `Retry failed (${retryResponse.status})` })}\n\n`,
              ),
            );
          }
        } catch (err) {
          controller.enqueue(
            warmingEncoder.encode(
              `data: ${JSON.stringify({ type: 'error', message: String(err) })}\n\n`,
            ),
          );
        }

        controller.close();
      },
    });

    return new Response(warmingStream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'X-Accel-Buffering': 'no',
      },
    });
  }

  if (!timedOut && !efResponse.ok) {
    if (efResponse.status === 401) {
      const anonRetry = await fetch(edgeFunctionUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getAnonKey()}`,
        },
        body: JSON.stringify(payload),
      });
      if (anonRetry.ok && anonRetry.body) {
        return new Response(anonRetry.body, {
          headers: {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'X-Accel-Buffering': 'no',
          },
        });
      }
    }

    const rawBody = await efResponse.text();
    let errMsg = rawBody?.slice(0, 300) || `Edge function failed (${efResponse.status})`;
    try {
      const errBody = JSON.parse(rawBody);
      if (errBody?.error && typeof errBody.error === 'string') errMsg = errBody.error;
    } catch {
      if (!rawBody?.trim()) errMsg = `Edge function failed (${efResponse.status}). Check Supabase function logs and env (e.g. LLM_API_KEY).`;
    }
    if (efResponse.status === 401) {
      errMsg =
        'Edge function returned 401 Invalid JWT. Fix: (1) In Supabase Dashboard → Project Settings → API, copy the service_role secret (not the anon key). (2) In .env.local set SUPABASE_SERVICE_ROLE_KEY or SUPABASE_SECRET_KEY to that value (no quotes). (3) Restart the dev server. Or deploy with --no-verify-jwt: supabase functions deploy chronicle-analyst --no-verify-jwt';
    }
    return NextResponse.json({ error: errMsg }, { status: efResponse.status });
  }

  if (!timedOut && efResponse.body) {
    return new Response(efResponse.body, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'X-Accel-Buffering': 'no',
      },
    });
  }

  return NextResponse.json({ error: 'Edge function returned no body' }, { status: 502 });
}

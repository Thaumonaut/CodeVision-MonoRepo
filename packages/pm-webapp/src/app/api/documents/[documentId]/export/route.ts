import { NextRequest, NextResponse } from 'next/server';
import { google } from 'googleapis';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { createServerClient } from '@/lib/supabase/server';
import { getUser } from '@/lib/auth';
import { CHRONICLE_SECTIONS, PRD_SECTIONS } from '@/lib/editor/patches';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function renderDocumentToMarkdown(
  content: Record<string, string>,
  type: 'chronicle' | 'prd',
  title: string,
  version: string,
  timestamp: string,
): string {
  const sections = type === 'chronicle' ? CHRONICLE_SECTIONS : PRD_SECTIONS;
  const lines: string[] = [
    `# CodeVision Export — ${type.toUpperCase()} ${version} — ${timestamp}`,
    `## ${title}`,
    '',
  ];
  for (const { key, label } of sections) {
    const value = (content[key] ?? '').trim();
    if (value) {
      lines.push(`### ${label}`);
      lines.push(value);
      lines.push('');
    }
  }
  return lines.join('\n');
}


function getGoogleClients() {
  const serviceAccountJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!serviceAccountJson) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not configured');
  }

  const credentials = JSON.parse(
    Buffer.from(serviceAccountJson, 'base64').toString('utf-8'),
  );

  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: [
      'https://www.googleapis.com/auth/documents',
      'https://www.googleapis.com/auth/drive',
    ],
  });

  const docs = google.docs({ version: 'v1', auth });
  const drive = google.drive({ version: 'v3', auth });
  return { docs, drive };
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export async function POST(
  req: NextRequest,
  { params }: { params: { documentId: string } },
) {
  const { documentId } = params;

  // Authorization: accept either export secret (from Edge Function) or authenticated user
  const exportSecret = req.headers.get('x-export-secret');
  const configuredSecret = process.env.EXPORT_SECRET ?? '';

  const isInternalCall = configuredSecret && exportSecret === configuredSecret;

  if (!isInternalCall) {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Verify user has access to this document
    const supabase = createServerClient();
    const { data: chronicle } = await supabase
      .from('chronicles')
      .select('org_id')
      .eq('id', documentId)
      .maybeSingle();

    const { data: prd } = !chronicle
      ? await supabase.from('prds').select('org_id').eq('id', documentId).maybeSingle()
      : { data: null };

    const orgId = chronicle?.org_id ?? prd?.org_id;

    if (!orgId) {
      return NextResponse.json({ error: 'Document not found' }, { status: 404 });
    }

    const { data: membership } = await supabase
      .from('team_members')
      .select('id')
      .eq('user_id', user.id)
      .eq('org_id', orgId)
      .maybeSingle();

    if (!membership) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
  }

  const body = await req.json() as {
    documentType: 'chronicle' | 'prd';
    approvalAttemptId: string;
  };
  const { documentType, approvalAttemptId } = body;

  const serviceSupabase = createServiceRoleClient();
  const table = documentType === 'chronicle' ? 'chronicles' : 'prds';

  // Fetch document early for preSyncStatus and optional job upsert
  const { data: document } = await serviceSupabase
    .from(table)
    .select('id, title, content_json, revision, gdoc_id, gdoc_url, version, status, org_id')
    .eq('id', documentId)
    .maybeSingle();

  if (!document) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 });
  }

  // Idempotency: check for already-succeeded export job
  const { data: succeededJob } = await serviceSupabase
    .from('document_export_jobs')
    .select('id, document_id')
    .eq('approval_attempt_id', approvalAttemptId)
    .eq('status', 'succeeded')
    .maybeSingle();

  // Idempotent hit: return document status (not job status) so editor state stays correct.
  if (succeededJob) {
    const documentStatus = (document.status as string) ?? 'draft';
    return NextResponse.json({
      status: documentStatus,
      gdoc_id: document.gdoc_id,
      gdoc_url: document.gdoc_url,
    });
  }

  // Reject concurrent export attempts: if the document is already syncing,
  // a prior export is in-flight. Capturing 'syncing' as preSyncStatus would
  // cause both success and failure paths to persist 'syncing' as the terminal state.
  if (document.status === 'syncing') {
    return NextResponse.json(
      { error: 'Export already in progress for this document' },
      { status: 409 },
    );
  }

  const preSyncStatus = (document.status as string) ?? 'draft';

  // Set document to syncing for the duration of the export
  await serviceSupabase
    .from(table)
    .update({ status: 'syncing' })
    .eq('id', documentId);

  // Fetch export job; for authenticated user path, upsert if missing
  let { data: exportJob } = await serviceSupabase
    .from('document_export_jobs')
    .select('id, retry_count, status')
    .eq('approval_attempt_id', approvalAttemptId)
    .maybeSingle();

  if (!exportJob && !isInternalCall) {
    await serviceSupabase.from('document_export_jobs').insert({
      document_id: documentId,
      document_type: documentType,
      org_id: document.org_id,
      approval_attempt_id: approvalAttemptId,
      status: 'pending',
      retry_count: 0,
    });
    const { data: newJob } = await serviceSupabase
      .from('document_export_jobs')
      .select('id, retry_count, status')
      .eq('approval_attempt_id', approvalAttemptId)
      .maybeSingle();
    exportJob = newJob ?? undefined;
  }

  if (!exportJob) {
    await serviceSupabase.from(table).update({ status: preSyncStatus }).eq('id', documentId);
    return NextResponse.json({ error: 'Export job not found' }, { status: 404 });
  }

  // Mark export job as in_progress
  await serviceSupabase
    .from('document_export_jobs')
    .update({ status: 'in_progress' })
    .eq('id', exportJob.id);

  const content = (document.content_json ?? {}) as Record<string, string>;
  const title = document.title ?? 'Untitled';
  const version = document.version ?? '1';
  const timestamp = new Date().toISOString();
  const markdownText = renderDocumentToMarkdown(content, documentType, title, version, timestamp);

  const maxAttempts = 3;
  let currentRetryCount = exportJob.retry_count ?? 0;
  let gdocId: string | null = document.gdoc_id ?? null;
  let gdocUrl: string | null = document.gdoc_url ?? null;
  let lastError: string | null = null;
  let succeeded = false;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const { docs, drive } = getGoogleClients();
      const driveFolderId = process.env.GOOGLE_DRIVE_FOLDER_ID;

      if (gdocId) {
        // Existing doc: clear and rewrite
        const existingDoc = await docs.documents.get({ documentId: gdocId });
        const endIndex = existingDoc.data.body?.content?.at(-1)?.endIndex ?? 1;

        const requests: object[] = [];
        if (endIndex > 1) {
          requests.push({
            deleteContentRange: {
              range: { startIndex: 1, endIndex: endIndex - 1 },
            },
          });
        }
        requests.push({
          insertText: {
            location: { index: 1 },
            text: markdownText,
          },
        });

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (docs.documents.batchUpdate as any)({
          documentId: gdocId,
          requestBody: { requests },
        });
      } else {
        // Create new doc
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const fileRes = await (drive.files.create as any)({
          requestBody: {
            name: title,
            mimeType: 'application/vnd.google-apps.document',
            ...(driveFolderId ? { parents: [driveFolderId] } : {}),
          },
          fields: 'id,webViewLink',
        });
        gdocId = (fileRes.data as { id: string; webViewLink?: string | null }).id;
        gdocUrl = (fileRes.data as { id: string; webViewLink?: string | null }).webViewLink ?? null;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (docs.documents.batchUpdate as any)({
          documentId: gdocId,
          requestBody: {
            requests: [
              {
                insertText: {
                  location: { index: 1 },
                  text: markdownText,
                },
              },
            ],
          },
        });

        // Save gdoc_id and gdoc_url to the document row
        await serviceSupabase
          .from(table)
          .update({ gdoc_id: gdocId, gdoc_url: gdocUrl })
          .eq('id', documentId);
      }

      succeeded = true;
      break;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      currentRetryCount += 1;
      const isFinal = attempt === maxAttempts - 1;

      // Persist the updated retry count and status after each failed attempt
      await serviceSupabase
        .from('document_export_jobs')
        .update({
          status: isFinal ? 'failed' : 'in_progress',
          retry_count: currentRetryCount,
          last_error: lastError,
        })
        .eq('id', exportJob.id);

      if (!isFinal) {
        await new Promise(resolve => setTimeout(resolve, 1000 * Math.pow(2, attempt)));
      }
    }
  }

  if (succeeded) {
    await serviceSupabase
      .from('document_export_jobs')
      .update({
        status: 'succeeded',
        completed_at: new Date().toISOString(),
      })
      .eq('id', exportJob.id);

    await serviceSupabase
      .from(table)
      .update({ status: preSyncStatus })
      .eq('id', documentId);

    return NextResponse.json({
      status: preSyncStatus,
      gdoc_id: gdocId,
      gdoc_url: gdocUrl,
    });
  }

  await serviceSupabase
    .from(table)
    .update({ status: preSyncStatus })
    .eq('id', documentId);

  return NextResponse.json(
    {
      status: preSyncStatus,
      exportJobStatus: 'failed',
      error: lastError,
      retry_count: currentRetryCount,
    },
    { status: 500 },
  );
}

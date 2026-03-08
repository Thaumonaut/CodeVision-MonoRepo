import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-export-secret',
};

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: CORS_HEADERS });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const webappUrl = Deno.env.get('NEXT_PUBLIC_WEBAPP_URL') ?? '';
  const exportSecret = Deno.env.get('EXPORT_SECRET') ?? '';
  const internalFunctionsSecret = Deno.env.get('INTERNAL_FUNCTIONS_SECRET') ?? '';

  // Reject calls that do not carry the internal server-to-server secret.
  // This prevents direct invocation with a spoofed requesting_user_id.
  const callerSecret = req.headers.get('x-internal-secret') ?? '';
  if (!internalFunctionsSecret || callerSecret !== internalFunctionsSecret) {
    return new Response(JSON.stringify({ error: 'Forbidden' }), {
      status: 403,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let body: {
    document_id: string;
    document_type: 'chronicle' | 'prd' | 'erd' | 'spec';
    requesting_user_id: string;
    approval_attempt_id: string;
  };

  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  const { document_id, document_type, requesting_user_id, approval_attempt_id } = body;

  if (!document_id || !document_type || !requesting_user_id || !approval_attempt_id) {
    return new Response(JSON.stringify({ error: 'Missing required fields' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  // ERD and Spec approvals bypass the review/export workflow — approve directly
  if (document_type === 'erd' || document_type === 'spec') {
    const erdSpecTable = document_type === 'erd' ? 'erds' : 'specs';

    const { data: artifact } = await supabase
      .from(erdSpecTable)
      .select('id, org_id, status')
      .eq('id', document_id)
      .maybeSingle();

    if (!artifact) {
      return new Response(JSON.stringify({ error: 'Document not found' }), {
        status: 404,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    const { data: erdSpecMembership } = await supabase
      .from('team_members')
      .select('role')
      .eq('user_id', requesting_user_id)
      .eq('org_id', artifact.org_id)
      .maybeSingle();

    if (!erdSpecMembership) {
      return new Response(JSON.stringify({ error: 'User is not an org member' }), {
        status: 403,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    const { error: approveError } = await supabase
      .from(erdSpecTable)
      .update({ status: 'approved' })
      .eq('id', document_id);

    if (approveError) {
      return new Response(JSON.stringify({ error: 'Failed to approve document' }), {
        status: 500,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ status: 'approved' }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  // Fetch the document to get project_id and current status
  const table = document_type === 'chronicle' ? 'chronicles' : 'prds';
  const { data: document, error: docError } = await supabase
    .from(table)
    .select('id, project_id, org_id, status, title, version, content_json')
    .eq('id', document_id)
    .maybeSingle();

  if (docError || !document) {
    return new Response(JSON.stringify({ error: 'Document not found' }), {
      status: 404,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  // Fetch requesting user's role
  const { data: membership } = await supabase
    .from('team_members')
    .select('role')
    .eq('user_id', requesting_user_id)
    .eq('org_id', document.org_id)
    .maybeSingle();

  if (!membership) {
    return new Response(JSON.stringify({ error: 'User is not an org member' }), {
      status: 403,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  const userRole: string = membership.role;

  // Fetch approval config for the project
  const { data: approvalConfig } = await supabase
    .from('project_approval_config')
    .select('*')
    .eq('project_id', document.project_id)
    .maybeSingle();

  // Check if the document is currently in 'review' status — reviewer approving
  if (document.status === 'review') {
    // Validate that this user is a reviewer for an open review request on this document
    const { data: reviewRequest } = await supabase
      .from('document_review_requests')
      .select('id, reviewer_id, requester_id, author_id')
      .eq('document_id', document_id)
      .eq('status', 'pending')
      .maybeSingle();

    if (!reviewRequest || reviewRequest.reviewer_id !== requesting_user_id) {
      return new Response(JSON.stringify({ error: 'Not authorized to approve this document' }), {
        status: 403,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    // Mark review request as approved
    const { error: reviewUpdateError } = await supabase
      .from('document_review_requests')
      .update({ status: 'approved', resolved_at: new Date().toISOString() })
      .eq('id', reviewRequest.id);

    if (reviewUpdateError) {
      return new Response(JSON.stringify({ error: 'Failed to update review request' }), {
        status: 500,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    // Proceed to export path
    return await triggerExport({
      supabase,
      document,
      table,
      document_type,
      document_id,
      approval_attempt_id,
      webappUrl,
      exportSecret,
      corsHeaders: CORS_HEADERS,
    });
  }

  // Determine if self-approve is allowed
  const selfApproveRoles: string[] =
    document_type === 'chronicle'
      ? (approvalConfig?.chronicle_self_approve_roles ?? [])
      : (approvalConfig?.prd_self_approve_roles ?? []);

  const peerReviewRequired: boolean =
    document_type === 'chronicle'
      ? (approvalConfig?.chronicle_peer_review_required ?? false)
      : (approvalConfig?.prd_peer_review_required ?? false);

  const canSelfApprove = selfApproveRoles.includes(userRole) && !peerReviewRequired;

  if (canSelfApprove) {
    return await triggerExport({
      supabase,
      document,
      table,
      document_type,
      document_id,
      approval_attempt_id,
      webappUrl,
      exportSecret,
      corsHeaders: CORS_HEADERS,
    });
  }

  // Peer review required — insert review request
  const reviewerUserIds: string[] = approvalConfig?.reviewer_user_ids ?? [];
  const reviewerId = reviewerUserIds.find(id => id !== requesting_user_id) ?? reviewerUserIds[0];

  if (!reviewerId) {
    return new Response(
      JSON.stringify({ error: 'No reviewer configured for this project' }),
      {
        status: 422,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      },
    );
  }

  // Insert review request
  const { error: insertReviewError } = await supabase.from('document_review_requests').insert({
    document_id,
    document_type,
    org_id: document.org_id,
    requester_id: requesting_user_id,
    reviewer_id: reviewerId,
    author_id: requesting_user_id,
    status: 'pending',
  });

  if (insertReviewError) {
    return new Response(JSON.stringify({ error: 'Failed to create review request' }), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  // Update document status to 'review'
  const { error: reviewStatusError } = await supabase
    .from(table)
    .update({ status: 'review' })
    .eq('id', document_id);

  if (reviewStatusError) {
    return new Response(JSON.stringify({ error: 'Failed to update document status' }), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  // Broadcast realtime notification to reviewer (fire-and-forget; non-fatal)
  await supabase
    .channel(`review_requests:${reviewerId}`)
    .send({
      type: 'broadcast',
      event: 'new_review_request',
      payload: { document_id, document_type, document_title: document.title },
    });

  return new Response(JSON.stringify({ status: 'review' }), {
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
});

async function triggerExport(opts: {
  supabase: ReturnType<typeof createClient>;
  document: Record<string, unknown>;
  table: string;
  document_type: string;
  document_id: string;
  approval_attempt_id: string;
  webappUrl: string;
  exportSecret: string;
  corsHeaders: Record<string, string>;
}): Promise<Response> {
  const {
    supabase,
    document,
    table,
    document_type,
    document_id,
    approval_attempt_id,
    webappUrl,
    exportSecret,
    corsHeaders,
  } = opts;

  // Update document status to 'approving_pending_export'
  const { error: exportStatusError } = await supabase
    .from(table)
    .update({ status: 'approving_pending_export' })
    .eq('id', document_id);

  if (exportStatusError) {
    return new Response(JSON.stringify({ error: 'Failed to update document status' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // Insert export job
  const { error: insertExportError } = await supabase.from('document_export_jobs').insert({
    document_id,
    document_type,
    org_id: document.org_id,
    approval_attempt_id,
    status: 'pending',
    retry_count: 0,
  });

  if (insertExportError) {
    return new Response(JSON.stringify({ error: 'Failed to create export job' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // Trigger the export API route
  if (webappUrl) {
    try {
      await fetch(`${webappUrl}/api/documents/${document_id}/export`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-export-secret': exportSecret,
        },
        body: JSON.stringify({
          documentType: document_type,
          approvalAttemptId: approval_attempt_id,
        }),
      });
    } catch {
      // Export triggered fire-and-forget; failure handled by retry UI
    }
  }

  return new Response(JSON.stringify({ status: 'approving_pending_export' }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

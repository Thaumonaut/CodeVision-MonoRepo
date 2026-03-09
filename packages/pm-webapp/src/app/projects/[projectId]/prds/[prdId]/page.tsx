import { redirect } from 'next/navigation';
import { createServerClient, createServiceRoleClient } from '@/lib/supabase/server';
import { getUserOrgs, getUser } from '@/lib/auth';
import { SplitPaneEditor } from '@/components/editor/SplitPaneEditor';
import { NextStepBanner } from '@/components/editor/NextStepBanner';
import type { ReviewRequest, ExportJob } from '@/lib/types';

interface PrdEditorPageProps {
  params: {
    projectId: string;
    prdId: string;
  };
  searchParams: {
    mode?: string;
  };
}

export default async function PrdEditorPage({ params, searchParams }: PrdEditorPageProps) {
  const { projectId, prdId } = params;
  const { mode } = searchParams;
  const supabase = createServerClient();
  const serviceSupabase = createServiceRoleClient();

  const { data: prd, error } = await supabase
    .from('prds')
    .select('id, title, status, content_json, revision, org_id, chronicle_id, project_id')
    .eq('id', prdId)
    .eq('project_id', projectId)
    .is('archived_at', null)
    .maybeSingle();

  if (error || !prd) {
    redirect('/');
  }

  const orgs = await getUserOrgs();
  const orgMembership = orgs.find(o => o.org_id === prd.org_id);
  if (!orgMembership) {
    redirect('/');
  }

  const currentUser = await getUser();
  const currentUserId = currentUser?.id ?? '';
  const userRole = orgMembership.role;

  const { data: conflicts } = await supabase
    .from('document_patch_conflicts')
    .select('*')
    .eq('document_id', prdId)
    .eq('status', 'pending')
    .order('created_at', { ascending: true });

  // Fetch pending review request for this document
  const { data: reviewRequest } = await serviceSupabase
    .from('document_review_requests')
    .select('id, reviewer_id, requester_id, author_id, status, comments')
    .eq('document_id', prdId)
    .eq('status', 'pending')
    .maybeSingle();

  // Fetch latest export job for this document
  const { data: exportJob } = await serviceSupabase
    .from('document_export_jobs')
    .select('id, approval_attempt_id, status, retry_count, last_error, created_at')
    .eq('document_id', prdId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  // Fetch approval config for the project
  const { data: approvalConfig } = await serviceSupabase
    .from('project_approval_config')
    .select('prd_self_approve_roles, prd_peer_review_required')
    .eq('project_id', prd.project_id)
    .maybeSingle();

  const canSelfApprove =
    !!(approvalConfig?.prd_self_approve_roles as string[] | null)?.includes(userRole) &&
    !(approvalConfig?.prd_peer_review_required ?? false);

  // Fetch returned review request for reviewer comments (when current user is the author)
  const { data: returnedReview } = await serviceSupabase
    .from('document_review_requests')
    .select('comments')
    .eq('document_id', prdId)
    .eq('author_id', currentUserId)
    .eq('status', 'returned')
    .order('resolved_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const reviewerComments = returnedReview?.comments ?? undefined;

  // Check if an active handoff exists for the linked chronicle
  let activeHandoffExists = false;
  if (prd.chronicle_id) {
    const { count: activeHandoffCount } = await serviceSupabase
      .from('handoff_packages')
      .select('id', { count: 'exact', head: true })
      .eq('chronicle_id', prd.chronicle_id)
      .in('status', ['queued', 'active', 'activating', 'reconciling']);
    activeHandoffExists = (activeHandoffCount ?? 0) > 0;
  }

  let erdExistsForChronicle = false;
  if (prd.chronicle_id && prd.status === 'approved') {
    const { count } = await serviceSupabase
      .from('erds')
      .select('id', { count: 'exact', head: true })
      .eq('chronicle_id', prd.chronicle_id);
    erdExistsForChronicle = (count ?? 0) > 0;
  }

  const showNextStepBanner = prd.status === 'approved' && !erdExistsForChronicle && !!prd.chronicle_id;

  const { data: projectChronicles } = await supabase
    .from('chronicles')
    .select('id, title')
    .eq('project_id', projectId)
    .is('archived_at', null)
    .order('created_at', { ascending: false });
  const availableChronicles = (projectChronicles ?? []).map(c => ({ id: c.id, title: c.title }));

  return (
    <SplitPaneEditor
      documentId={prdId}
      documentType="prd"
      projectId={projectId}
      initialContent={(prd.content_json as Record<string, string>) ?? {}}
      initialRevision={prd.revision ?? 0}
      initialConflicts={conflicts ?? []}
      initialTitle={prd.title}
      initialStatus={prd.status}
      {...(prd.chronicle_id ? { linkedChronicleId: prd.chronicle_id } : {})}
      availableChronicles={availableChronicles}
      {...(mode !== undefined ? { mode } : {})}
      orgId={prd.org_id}
      currentUserId={currentUserId}
      userRole={userRole}
      canSelfApprove={canSelfApprove}
      activeHandoffExists={activeHandoffExists}
      topBanner={showNextStepBanner ? <NextStepBanner erdHref={`/projects/${projectId}/features/${prd.chronicle_id}/erd`} /> : undefined}
      reviewRequest={
        reviewRequest
          ? {
              id: reviewRequest.id,
              reviewer_id: reviewRequest.reviewer_id,
              status: reviewRequest.status as ReviewRequest['status'],
              comments: reviewRequest.comments ?? null,
            }
          : null
      }
      exportJob={
        exportJob
          ? {
              approval_attempt_id: exportJob.approval_attempt_id,
              status: exportJob.status as ExportJob['status'],
              last_error: exportJob.last_error ?? null,
              retry_count: exportJob.retry_count ?? 0,
            }
          : null
      }
      reviewerComments={reviewerComments}
    />
  );
}

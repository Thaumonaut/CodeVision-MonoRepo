import { redirect } from 'next/navigation';
import { createServerClient, createServiceRoleClient } from '@/lib/supabase/server';
import { getUserOrgs, getUser } from '@/lib/auth';
import { SplitPaneEditor } from '@/components/editor/SplitPaneEditor';
import Link from 'next/link';
import type { ReviewRequest, ExportJob } from '@/lib/types';

interface ChronicleEditorPageProps {
  params: {
    projectId: string;
    chronicleId: string;
  };
}

export default async function ChronicleEditorPage({ params }: ChronicleEditorPageProps) {
  const { projectId, chronicleId } = params;
  const supabase = createServerClient();
  const serviceSupabase = createServiceRoleClient();

  const { data: chronicle, error } = await supabase
    .from('chronicles')
    .select('id, title, status, content_json, revision, org_id, author_id, project_id')
    .eq('id', chronicleId)
    .eq('project_id', projectId)
    .is('archived_at', null)
    .maybeSingle();

  if (error || !chronicle) {
    redirect('/');
  }

  if (chronicle.status === 'wizard') {
    redirect(`/projects/${projectId}`);
  }

  const orgs = await getUserOrgs();
  const orgMembership = orgs.find(o => o.org_id === chronicle.org_id);
  if (!orgMembership) {
    redirect('/');
  }

  const currentUser = await getUser();
  const currentUserId = currentUser?.id ?? '';
  const userRole = orgMembership.role;

  const { data: conflicts } = await supabase
    .from('document_patch_conflicts')
    .select('*')
    .eq('document_id', chronicleId)
    .eq('status', 'pending')
    .order('created_at', { ascending: true });

  // Fetch pending review request for this document
  const { data: reviewRequest } = await serviceSupabase
    .from('document_review_requests')
    .select('id, reviewer_id, requester_id, author_id, status, comments')
    .eq('document_id', chronicleId)
    .eq('status', 'pending')
    .maybeSingle();

  // Fetch latest export job for this document
  const { data: exportJob } = await serviceSupabase
    .from('document_export_jobs')
    .select('id, approval_attempt_id, status, retry_count, last_error, created_at')
    .eq('document_id', chronicleId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  // Fetch approval config for the project
  const { data: approvalConfig } = await serviceSupabase
    .from('project_approval_config')
    .select('chronicle_self_approve_roles, chronicle_peer_review_required')
    .eq('project_id', chronicle.project_id)
    .maybeSingle();

  const canSelfApprove =
    !!(approvalConfig?.chronicle_self_approve_roles as string[] | null)?.includes(userRole) &&
    !(approvalConfig?.chronicle_peer_review_required ?? false);

  // Fetch returned review request for reviewer comments (when current user is the author)
  const { data: returnedReview } = await serviceSupabase
    .from('document_review_requests')
    .select('comments')
    .eq('document_id', chronicleId)
    .eq('author_id', currentUserId)
    .eq('status', 'returned')
    .order('resolved_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const reviewerComments = returnedReview?.comments ?? undefined;

  // Check if an active handoff exists for this chronicle
  const { count: activeHandoffCount } = await serviceSupabase
    .from('handoff_packages')
    .select('id', { count: 'exact', head: true })
    .eq('chronicle_id', chronicleId)
    .in('status', ['queued', 'active', 'activating', 'reconciling']);

  const activeHandoffExists = (activeHandoffCount ?? 0) > 0;

  return (
    <div className="flex flex-col h-screen">
      <div className="flex items-center justify-between px-6 py-3 border-b border-white/10 bg-[#121212]">
        <div className="flex items-center gap-3">
          <Link
            href={`/projects/${projectId}`}
            className="text-xs text-white/50 hover:text-white/80"
          >
            ← Back to Project
          </Link>
          <span className="text-xs text-white/40">Chronicle</span>
          <span className="text-sm text-white/80 font-medium truncate max-w-xs">
            {chronicle.title}
          </span>
        </div>
      </div>
      <div className="flex-1 min-h-0">
        <SplitPaneEditor
          documentId={chronicleId}
          documentType="chronicle"
          projectId={projectId}
          initialContent={(chronicle.content_json as Record<string, string>) ?? {}}
          initialRevision={chronicle.revision ?? 0}
          initialConflicts={conflicts ?? []}
          initialTitle={chronicle.title}
          initialStatus={chronicle.status}
          orgId={chronicle.org_id}
          currentUserId={currentUserId}
          userRole={userRole}
          canSelfApprove={canSelfApprove}
          activeHandoffExists={activeHandoffExists}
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
      </div>
    </div>
  );
}

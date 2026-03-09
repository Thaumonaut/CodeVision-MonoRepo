'use client';

import { useState } from 'react';
import { applyPatch } from '@/lib/editor/patches';
import type { ChecklistItem, ConflictPatch, DocumentPatch, ExportJob, ReviewRequest } from '@/lib/types';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { ChatPane } from './ChatPane';
import { DocumentPane } from './DocumentPane';

interface SplitPaneEditorProps {
  documentId: string;
  documentType: 'chronicle' | 'prd';
  projectId: string;
  initialContent: Record<string, string>;
  initialRevision: number;
  initialConflicts: ConflictPatch[];
  initialTitle?: string;
  initialStatus?: string;
  linkedChronicleId?: string;
  availableChronicles?: { id: string; title: string }[];
  mode?: string;
  orgId?: string;
  // Approval props
  currentUserId?: string;
  userRole?: string;
  canSelfApprove?: boolean;
  reviewRequest?: Pick<ReviewRequest, 'id' | 'reviewer_id' | 'status' | 'comments'> | null;
  exportJob?: Pick<ExportJob, 'approval_attempt_id' | 'status' | 'last_error' | 'retry_count'> | null;
  reviewerComments?: string;
  activeHandoffExists?: boolean;
  topBanner?: React.ReactNode;
}

/** Document lifecycle statuses only; export job statuses like 'succeeded' or 'failed' must not overwrite document state. */
const DOCUMENT_STATUSES = new Set<string>([
  'draft',
  'review',
  'returned',
  'syncing',
  'approved',
  'approving_pending_export',
]);

function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function SplitPaneEditor({
  documentId,
  documentType,
  projectId,
  initialContent,
  initialRevision,
  initialConflicts,
  initialTitle = 'Untitled',
  initialStatus = 'draft',
  linkedChronicleId: initialLinkedChronicleId,
  availableChronicles,
  mode,
  orgId = '',
  currentUserId,
  userRole,
  canSelfApprove = false,
  reviewRequest,
  exportJob,
  reviewerComments,
  activeHandoffExists = false,
  topBanner,
}: SplitPaneEditorProps) {
  const [contentJson, setContentJson] = useState<Record<string, string>>(initialContent);
  const [revision, setRevision] = useState(initialRevision);
  const [conflictPatches, setConflictPatches] = useState<ConflictPatch[]>(initialConflicts);
  const [checklistItems, setChecklistItems] = useState<ChecklistItem[]>([]);
  const [title, setTitle] = useState(initialTitle);
  const [status, setStatus] = useState(initialStatus);
  const [isSavingTitle, setIsSavingTitle] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showReturnComments, setShowReturnComments] = useState(false);
  const [returnComments, setReturnComments] = useState('');
  const [isReturning, setIsReturning] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [currentExportJob, setCurrentExportJob] = useState(exportJob ?? null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [showHandoffWarning, setShowHandoffWarning] = useState(false);
  const [linkedChronicleId, setLinkedChronicleId] = useState<string | undefined>(initialLinkedChronicleId);
  const [showChangeChronicleModal, setShowChangeChronicleModal] = useState(false);
  const [isLinkingChronicle, setIsLinkingChronicle] = useState(false);

  const isChecklistComplete = checklistItems.length > 0 && checklistItems.every(c => c.complete);

  const isReviewer =
    reviewRequest != null &&
    reviewRequest.reviewer_id === currentUserId &&
    reviewRequest.status === 'pending';

  const showApproveButton =
    !isReviewer &&
    isChecklistComplete &&
    (status === 'draft' || (status === 'review' && canSelfApprove));

  const showRetryBanner = currentExportJob?.status === 'failed';

  async function handleApprove() {
    if (activeHandoffExists && !showHandoffWarning) {
      setShowHandoffWarning(true);
      return;
    }
    setShowHandoffWarning(false);
    setIsSubmitting(true);
    setSubmitError(null);
    const approvalAttemptId = generateUUID();

    try {
      const res = await fetch(`/api/documents/${documentId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType,
          approvalAttemptId,
          requestingUserId: currentUserId,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setSubmitError(data.error ?? 'Failed to submit approval');
        return;
      }

      const data = await res.json();
      setStatus(data.status ?? 'review');
    } catch {
      setSubmitError('Network error. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleReviewerApprove() {
    if (!reviewRequest) return;
    setIsSubmitting(true);
    setSubmitError(null);
    const approvalAttemptId = generateUUID();

    try {
      const res = await fetch(`/api/documents/${documentId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType,
          approvalAttemptId,
          requestingUserId: currentUserId,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setSubmitError(data.error ?? 'Failed to approve');
        return;
      }

      const data = await res.json();
      setStatus(data.status ?? 'approved');
    } catch {
      setSubmitError('Network error. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleReturnWithComments() {
    if (!reviewRequest || !returnComments.trim()) return;
    setIsReturning(true);

    try {
      const res = await fetch(`/api/documents/${documentId}/review-return`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reviewRequestId: reviewRequest.id,
          comments: returnComments.trim(),
        }),
      });

      if (res.ok) {
        setStatus('returned');
        setShowReturnComments(false);
        setReturnComments('');
      }
    } catch {
      // ignore
    } finally {
      setIsReturning(false);
    }
  }

  async function handleSyncToGoogleDocs() {
    const approvalAttemptId = generateUUID();
    setIsSyncing(true);
    try {
      const res = await fetch(`/api/documents/${documentId}/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType,
          approvalAttemptId,
        }),
      });
      const data = await res.json();
      if (res.ok && data.status !== 'failed') {
        const rawStatus = data.status;
        const isDocumentStatus = rawStatus != null && DOCUMENT_STATUSES.has(rawStatus);
        const isJobStatus = rawStatus === 'succeeded' || rawStatus === 'failed';
        if (isDocumentStatus && !isJobStatus) {
          setStatus(rawStatus);
        }
        setCurrentExportJob(prev =>
          prev
            ? { ...prev, approval_attempt_id: approvalAttemptId, status: 'succeeded' }
            : { approval_attempt_id: approvalAttemptId, status: 'succeeded', last_error: null, retry_count: 0 },
        );
      } else {
        setCurrentExportJob({
          approval_attempt_id: approvalAttemptId,
          status: 'failed',
          last_error: data.error ?? 'Export failed',
          retry_count: data.retry_count ?? 0,
        });
      }
    } catch {
      setCurrentExportJob({
        approval_attempt_id: approvalAttemptId,
        status: 'failed',
        last_error: 'Network error',
        retry_count: 0,
      });
    } finally {
      setIsSyncing(false);
    }
  }

  async function handleRetry() {
    if (!currentExportJob) return;
    setIsRetrying(true);

    try {
      const res = await fetch(`/api/documents/${documentId}/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType,
          approvalAttemptId: currentExportJob.approval_attempt_id,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const rawStatus = data.status;
        const isDocumentStatus = rawStatus != null && DOCUMENT_STATUSES.has(rawStatus);
        const isJobStatus = rawStatus === 'succeeded' || rawStatus === 'failed';
        if (isDocumentStatus && !isJobStatus) {
          setStatus(rawStatus);
        }
        setCurrentExportJob(prev =>
          prev ? { ...prev, status: data.status === 'failed' ? 'failed' : 'succeeded' } : prev,
        );
      }
    } catch {
      // ignore
    } finally {
      setIsRetrying(false);
    }
  }

  async function handlePatchesReceived(patches: DocumentPatch[]) {
    if (isReviewer) return;
    for (const patch of patches) {
      const result = applyPatch(patch, revision, contentJson);

      if (result.applied) {
        try {
          const res = await fetch(`/api/documents/${documentId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              documentType,
              contentJson: result.newContent,
              expectedRevision: revision,
            }),
          });

          if (res.ok) {
            const data = await res.json();
            setContentJson(data.content_json);
            setRevision(data.revision);
          }
        } catch {
          // ignore persistence error
        }
      } else {
        try {
          const res = await fetch(`/api/documents/${documentId}/conflicts`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              patch,
              currentRevision: revision,
              documentType,
              orgId,
            }),
          });

          if (res.ok) {
            const conflict = await res.json();
            setConflictPatches(prev => [...prev, conflict]);
          }
        } catch {
          // ignore conflict creation error
        }
      }
    }
  }

  function handleChecklistUpdates(updates: ChecklistItem[]) {
    setChecklistItems(prev => {
      const map = new Map(prev.map(c => [c.item, c]));
      for (const u of updates) {
        map.set(u.item, u);
      }
      return Array.from(map.values());
    });
  }

  function handleContentChange(newContent: Record<string, string>, newRevision: number) {
    setContentJson(newContent);
    setRevision(newRevision);
  }

  function handleConflictResolved(id: string) {
    setConflictPatches(prev => prev.filter(c => c.id !== id));
  }

  async function handleLinkChronicle(newChronicleId: string) {
    setIsLinkingChronicle(true);
    try {
      const res = await fetch(`/api/documents/${documentId}/link-chronicle`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chronicleId: newChronicleId }),
      });
      if (res.ok) {
        setLinkedChronicleId(newChronicleId);
        setShowChangeChronicleModal(false);
      }
    } finally {
      setIsLinkingChronicle(false);
    }
  }

  async function handleTitleBlur() {
    if (title === initialTitle) return;
    setIsSavingTitle(true);
    try {
      await fetch(`/api/documents/${documentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType,
          contentJson: { ...contentJson, title },
          expectedRevision: revision,
        }),
      });
    } catch {
      // ignore
    } finally {
      setIsSavingTitle(false);
    }
  }

  return (
    <div className="flex flex-col h-screen bg-[#1e1e1e]">
      {topBanner}
      {/* Top bar */}
      <div className="bg-[#161616] border-b border-white/10 px-6 h-12 flex items-center justify-between flex-shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <a
            href={`/projects/${projectId}`}
            className="text-xs text-white/40 hover:text-white/70 transition-colors mr-1 shrink-0"
          >
            ← Back
          </a>
          <input
            value={title}
            onChange={e => setTitle(e.target.value)}
            onBlur={handleTitleBlur}
            className="bg-transparent text-white text-sm font-medium focus:outline-none focus:border-b focus:border-white/30 min-w-0 truncate"
          />
          <StatusBadge status={status} />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-white/30">rev {revision}</span>

          <button
            type="button"
            onClick={handleSyncToGoogleDocs}
            disabled={isSyncing}
            className="px-3 py-1 bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white text-xs font-medium rounded transition-colors"
          >
            {isSyncing ? 'Syncing…' : 'Sync to Google Docs'}
          </button>

          {documentType === 'prd' && availableChronicles && availableChronicles.length > 0 && (
            <button
              type="button"
              onClick={() => setShowChangeChronicleModal(true)}
              className="text-xs text-white/40 hover:text-white/70 transition-colors px-2 py-1 rounded hover:bg-white/5"
            >
              Change Chronicle
            </button>
          )}

          {/* Reviewer banner + actions */}
          {isReviewer && (
            <>
              <span className="text-xs text-yellow-400 bg-yellow-900/30 border border-yellow-700/40 px-2 py-0.5 rounded">
                You are reviewing this document
              </span>
              <button
                onClick={handleReviewerApprove}
                disabled={isSubmitting}
                className="px-3 py-1 bg-green-700/80 hover:bg-green-600 disabled:opacity-40 text-white text-xs font-medium rounded transition-colors"
              >
                {isSubmitting ? 'Approving…' : 'Approve'}
              </button>
              <button
                onClick={() => setShowReturnComments(v => !v)}
                disabled={isSubmitting}
                className="px-3 py-1 bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white text-xs font-medium rounded transition-colors"
              >
                Return with Comments
              </button>
            </>
          )}

          {/* Author approve / submit for review button */}
          {showApproveButton && (
            <button
              onClick={handleApprove}
              disabled={isSubmitting}
              className="px-3 py-1 bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white text-xs font-medium rounded transition-colors"
            >
              {isSubmitting
                ? 'Submitting…'
                : canSelfApprove
                ? 'Approve'
                : 'Submit for Review'}
            </button>
          )}
        </div>
      </div>

      {/* Return with comments inline form */}
      {showReturnComments && (
        <div className="bg-[#1a1a1a] border-b border-white/10 px-6 py-3 flex gap-3 items-end">
          <textarea
            value={returnComments}
            onChange={e => setReturnComments(e.target.value)}
            placeholder="Describe what needs to be revised…"
            rows={2}
            className="flex-1 bg-[#252525] border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder-white/30 resize-none focus:outline-none focus:border-white/30"
          />
          <button
            onClick={handleReturnWithComments}
            disabled={isReturning || !returnComments.trim()}
            className="px-3 py-2 bg-yellow-700/80 hover:bg-yellow-600 disabled:opacity-40 text-white text-xs font-medium rounded transition-colors"
          >
            {isReturning ? 'Sending…' : 'Send Return'}
          </button>
          <button
            onClick={() => setShowReturnComments(false)}
            className="px-3 py-2 bg-white/10 hover:bg-white/20 text-white text-xs rounded transition-colors"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Active handoff warning banner */}
      {showHandoffWarning && (
        <div className="bg-yellow-900/20 border-b border-yellow-700/40 px-6 py-3 flex items-start gap-3">
          <div className="flex-1">
            <p className="text-xs text-yellow-300 font-medium mb-0.5">New handoff version will be created</p>
            <p className="text-xs text-yellow-400/80">
              A new handoff version will be created. Engineers working on the current version will be notified and affected tasks will be pending reconciliation.
            </p>
          </div>
          <div className="flex gap-2 flex-shrink-0">
            <button
              onClick={handleApprove}
              disabled={isSubmitting}
              className="px-3 py-1 bg-yellow-700/80 hover:bg-yellow-600 disabled:opacity-40 text-white text-xs font-medium rounded transition-colors"
            >
              {isSubmitting ? 'Approving…' : 'Confirm & Approve'}
            </button>
            <button
              onClick={() => setShowHandoffWarning(false)}
              className="px-3 py-1 bg-white/10 hover:bg-white/20 text-white text-xs rounded transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Export failed retry banner */}
      {showRetryBanner && (
        <div className="bg-red-900/20 border-b border-red-800/40 px-6 py-2 flex items-center justify-between gap-3">
          <span className="text-xs text-red-400">
            Export failed: {currentExportJob?.last_error ?? 'Unknown error'}
          </span>
          <button
            onClick={handleRetry}
            disabled={isRetrying}
            className="px-3 py-1 bg-red-700/60 hover:bg-red-700 disabled:opacity-40 text-white text-xs font-medium rounded transition-colors"
          >
            {isRetrying ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}

      {/* Change Chronicle modal */}
      {showChangeChronicleModal && availableChronicles && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => setShowChangeChronicleModal(false)}>
          <div
            className="bg-[#252525] border border-white/15 rounded-xl p-4 w-full max-w-md shadow-xl"
            onClick={e => e.stopPropagation()}
          >
            <p className="text-sm font-medium text-white mb-3">Change linked Chronicle</p>
            <ul className="flex flex-col gap-1 max-h-64 overflow-auto">
              {availableChronicles.map(c => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => handleLinkChronicle(c.id)}
                    disabled={isLinkingChronicle || linkedChronicleId === c.id}
                    className="w-full text-left px-3 py-2 rounded-lg text-sm text-white hover:bg-white/10 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    {c.title || 'Untitled Chronicle'}
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setShowChangeChronicleModal(false)}
              className="mt-3 w-full px-3 py-2 bg-white/10 hover:bg-white/20 text-white text-xs rounded-lg transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Submit error banner */}
      {submitError && (
        <div className="bg-red-900/20 border-b border-red-800/40 px-6 py-2 text-xs text-red-400">
          {submitError}
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        <div className="w-[40%] flex-shrink-0 flex flex-col border-r border-white/10 bg-[#1e1e1e] min-h-0">
          {status === 'returned' && (reviewRequest?.comments ?? reviewerComments) && (
            <div className="flex-shrink-0 p-3 border-b border-white/10 bg-amber-900/20">
              <p className="text-xs font-medium text-amber-300 mb-1">Reviewer comments</p>
              <p className="text-sm text-white/90 whitespace-pre-wrap mb-3">
                {reviewRequest?.comments ?? reviewerComments}
              </p>
              <button
                type="button"
                onClick={handleApprove}
                disabled={isSubmitting}
                className="px-3 py-1.5 bg-amber-700/80 hover:bg-amber-600 disabled:opacity-40 text-white text-xs font-medium rounded transition-colors"
              >
                {isSubmitting ? 'Submitting…' : 'Re-submit for Review'}
              </button>
            </div>
          )}
          <ChatPane
            documentId={documentId}
            documentType={documentType}
            projectId={projectId}
            orgId={orgId}
            contentSnapshot={contentJson}
            currentRevision={revision}
            checklistItems={checklistItems}
            {...(linkedChronicleId !== undefined ? { linkedChronicleId } : {})}
            {...(mode !== undefined ? { mode } : {})}
            {...(reviewerComments !== undefined ? { reviewerComments } : {})}
            readOnly={isReviewer}
            onPatchesReceived={handlePatchesReceived}
            onChecklistUpdates={handleChecklistUpdates}
          />
        </div>

        <div className="flex-1 flex flex-col bg-[#1e1e1e] overflow-hidden min-h-0">
          <DocumentPane
            documentType={documentType}
            contentJson={contentJson}
            revision={revision}
            documentId={documentId}
            conflictPatches={conflictPatches}
            checklistItems={checklistItems}
            readOnly={isReviewer}
            onContentChange={handleContentChange}
            onConflictResolved={handleConflictResolved}
          />
        </div>
      </div>
    </div>
  );
}

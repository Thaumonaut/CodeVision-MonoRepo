'use client';

import { useState, useTransition } from 'react';
import type { FeatureHandoffStatus } from '@/lib/types';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { sendToEngineering } from '@/app/projects/[projectId]/actions';
import { EngineeringStatusPanel } from './EngineeringStatusPanel';
import { NewFeatureModal } from '@/components/editor/NewFeatureModal';
import { DeleteFeatureDialog } from '@/components/editor/DeleteFeatureDialog';

interface FeatureListProps {
  features: FeatureHandoffStatus[];
  projectId: string;
  orgId: string;
}

interface ArtifactTreeData {
  chronicle: { id: string; title: string; status: string };
  prd: { id: string; title: string; status: string; version: string | null } | null;
  erd: { id: string; title: string; status: string } | null;
  specs: Array<{ id: string; title: string; status: string }>;
  tasks: { total: number; done: number };
  softClaims: Array<{ id: string; feature_id: string; engineer_id: string; engineer_name: string; status: string; created_at: string }>;
}

const ACTIVE_HANDOFF_STATUSES = new Set(['queued', 'activating', 'active', 'reconciling']);

function getInitials(name: string): string {
  return name
    .split(' ')
    .map(w => w[0] ?? '')
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

export function FeatureList({ features, projectId, orgId }: FeatureListProps) {
  const [featureStates, setFeatureStates] = useState<FeatureHandoffStatus[]>(features);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [showWizard, setShowWizard] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [artifactTrees, setArtifactTrees] = useState<Record<string, ArtifactTreeData>>({});
  const [loadingTreeIds, setLoadingTreeIds] = useState<Set<string>>(new Set());
  const [treeErrors, setTreeErrors] = useState<Record<string, string>>({});
  const [deletingChronicleId, setDeletingChronicleId] = useState<string | null>(null);

  function getDisabledReason(f: FeatureHandoffStatus): string | null {
    const noChronicle = f.chronicleStatus !== 'approved';
    const noPrd = !f.prdId || f.prdStatus !== 'approved';
    if (noChronicle && noPrd) return 'Both Chronicle and PRD must be approved';
    if (noChronicle) return 'Chronicle must be approved first';
    if (noPrd) return 'PRD must be approved first';
    return null;
  }

  function handleConfirm(chronicleId: string) {
    startTransition(async () => {
      try {
        await sendToEngineering(projectId, chronicleId);
        setConfirmingId(null);
        setFeatureStates(prev =>
          prev.map(f => {
            if (f.chronicleId !== chronicleId) return f;
            return {
              ...f,
              latestHandoff: {
                id: 'optimistic',
                chronicle_id: chronicleId,
                prd_id: f.prdId,
                project_id: projectId,
                org_id: orgId,
                status: 'queued',
                version: f.prdVersion ? `handoff-${f.prdVersion}` : 'handoff-v1',
                sequence: null,
                created_at: new Date().toISOString(),
              },
              erdApproved: false,
              implementationStarted: false,
              tasksTotal: 0,
              tasksDone: 0,
              featureComplete: false,
            };
          }),
        );
      } catch (err) {
        setErrors(prev => ({ ...prev, [chronicleId]: String(err) }));
        setConfirmingId(null);
      }
    });
  }

  async function toggleExpand(chronicleId: string) {
    const next = new Set(expandedIds);
    if (next.has(chronicleId)) {
      next.delete(chronicleId);
      setExpandedIds(next);
      return;
    }
    next.add(chronicleId);
    setExpandedIds(next);

    if (artifactTrees[chronicleId]) return;

    setLoadingTreeIds(prev => new Set([...prev, chronicleId]));
    try {
      const res = await fetch(
        `/api/projects/${projectId}/features/${chronicleId}/artifact-tree`,
      );
      if (!res.ok) throw new Error('Failed to load artifact tree');
      const data: ArtifactTreeData = await res.json();
      setArtifactTrees(prev => ({ ...prev, [chronicleId]: data }));
    } catch (err) {
      setTreeErrors(prev => ({ ...prev, [chronicleId]: String(err) }));
    } finally {
      setLoadingTreeIds(prev => {
        const s = new Set(prev);
        s.delete(chronicleId);
        return s;
      });
    }
  }

  async function handleQuickApprove(documentId: string, documentType: 'chronicle' | 'prd' | 'erd' | 'spec', chronicleId: string) {
    const approvalAttemptId = crypto.randomUUID();
    try {
      const res = await fetch(`/api/documents/${documentId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentType, approvalAttemptId }),
      });
      if (res.ok) {
        // Refresh the artifact tree
        setArtifactTrees(prev => {
          const updated = { ...prev };
          delete updated[chronicleId];
          return updated;
        });
        void toggleExpandRefresh(chronicleId);
      }
    } catch {
      // ignore
    }
  }

  async function handleQuickReturn(documentId: string, documentType: 'chronicle' | 'prd' | 'erd' | 'spec', chronicleId: string) {
    try {
      const res = await fetch(`/api/documents/${documentId}/review-return`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType,
          comments: 'Returned to planning from feature list.',
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setTreeErrors(prev => ({ ...prev, [chronicleId]: (data as { error?: string }).error ?? 'Return to planning failed' }));
        return;
      }
      setArtifactTrees(prev => {
        const updated = { ...prev };
        delete updated[chronicleId];
        return updated;
      });
      void toggleExpandRefresh(chronicleId);
    } catch {
      setTreeErrors(prev => ({ ...prev, [chronicleId]: 'Return to planning failed' }));
    }
  }

  async function toggleExpandRefresh(chronicleId: string) {
    setLoadingTreeIds(prev => new Set([...prev, chronicleId]));
    try {
      const res = await fetch(`/api/projects/${projectId}/features/${chronicleId}/artifact-tree`);
      if (!res.ok) throw new Error('Failed to load artifact tree');
      const data: ArtifactTreeData = await res.json();
      setArtifactTrees(prev => ({ ...prev, [chronicleId]: data }));
    } catch (err) {
      setTreeErrors(prev => ({ ...prev, [chronicleId]: String(err) }));
    } finally {
      setLoadingTreeIds(prev => {
        const s = new Set(prev);
        s.delete(chronicleId);
        return s;
      });
    }
  }

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-sm font-semibold text-white/60 uppercase tracking-widest">Features</h2>
        <button
          type="button"
          onClick={() => setShowWizard(true)}
          className="px-3 py-1.5 text-xs font-medium rounded-lg bg-purple-900/40 border border-purple-600 text-purple-300 hover:bg-purple-800/50 transition-colors"
        >
          + New Feature
        </button>
      </div>
      {featureStates.length === 0 && (
        <div className="text-center py-16 space-y-4">
          <p className="text-white/30 text-sm">No features yet.</p>
          <p className="text-white/20 text-xs">Create a feature to get started.</p>
          <button
            type="button"
            onClick={() => setShowWizard(true)}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-purple-900/40 border border-purple-600 text-purple-300 hover:bg-purple-800/50 transition-colors"
          >
            + New Feature
          </button>
        </div>
      )}
      {featureStates.map(f => {
        const disabledReason = getDisabledReason(f);
        const isEnabled = !disabledReason;
        const isConfirming = confirmingId === f.chronicleId;
        const handoffActive = f.latestHandoff && ACTIVE_HANDOFF_STATUSES.has(f.latestHandoff.status);
        const isExpanded = expandedIds.has(f.chronicleId);
        const treeData = artifactTrees[f.chronicleId];
        const isLoadingTree = loadingTreeIds.has(f.chronicleId);
        const treeError = treeErrors[f.chronicleId];
        const activeSoftClaims = (treeData?.softClaims ?? []).filter(c => c.status === 'active');

        return (
          <div
            key={f.chronicleId}
            className="bg-[#1e1e1e] border border-white/10 rounded-xl p-5 space-y-3"
          >
            {/* Chronicle row */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  onClick={() => void toggleExpand(f.chronicleId)}
                  className="text-white/30 hover:text-white/60 transition-colors flex-shrink-0 w-4 text-xs"
                  title={isExpanded ? 'Collapse' : 'Expand artifact tree'}
                >
                  {isExpanded ? '▼' : '▶'}
                </button>
                <a
                  href={`/projects/${projectId}/chronicles/${f.chronicleId}`}
                  className="text-sm font-semibold text-white hover:text-white/80 truncate"
                >
                  {f.chronicleTitle}
                </a>
                <StatusBadge status={f.chronicleStatus} />
                {/* Soft-claim avatar chips */}
                {activeSoftClaims.length > 0 && (
                  <div className="flex gap-1 ml-1">
                    {activeSoftClaims.map(claim => (
                      <span
                        key={claim.engineer_id}
                        title={claim.engineer_name}
                        className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-purple-900/60 text-purple-300 text-[9px] font-bold"
                      >
                        {getInitials(claim.engineer_name)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
                {handoffActive && <StatusBadge status="in_engineering" />}
                <button
                  type="button"
                  onClick={() => setDeletingChronicleId(f.chronicleId)}
                  className="ml-2 text-xs text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded px-2 py-1 transition-colors"
                >
                  Delete
                </button>
            </div>

            {/* Artifact tree (expanded) */}
            {isExpanded && (
              <div className="ml-6 border-l border-white/5 pl-4 space-y-2">
                {isLoadingTree && (
                  <p className="text-xs text-white/30">Loading…</p>
                )}
                {treeError && (
                  <p className="text-xs text-red-400">{treeError}</p>
                )}
                {treeData && !isLoadingTree && (
                  <>
                    {/* PRD node */}
                    {treeData.prd ? (
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs text-white/30 flex-shrink-0">PRD</span>
                        <a
                          href={`/projects/${projectId}/prds/${treeData.prd.id}`}
                          className="text-xs text-white/70 hover:text-white/90 truncate"
                        >
                          {treeData.prd.title}
                        </a>
                        <StatusBadge status={treeData.prd.status} />
                        {treeData.prd.version && (
                          <span className="text-xs text-white/30">v{treeData.prd.version}</span>
                        )}
                        {(treeData.prd.status === 'draft' || treeData.prd.status === 'review') && (
                          <button
                            onClick={() => void handleQuickApprove(treeData.prd!.id, 'prd', f.chronicleId)}
                            className="text-[10px] px-2 py-0.5 rounded bg-green-900/40 border border-green-700/40 text-green-400 hover:bg-green-800/50 transition-colors"
                          >
                            Approve
                          </button>
                        )}
                        {treeData.prd.status === 'review' && (
                          <button
                            onClick={() => void handleQuickReturn(treeData.prd!.id, 'prd', f.chronicleId)}
                            className="text-[10px] px-2 py-0.5 rounded bg-white/5 border border-white/10 text-white/50 hover:bg-white/10 transition-colors"
                          >
                            Return to Planning
                          </button>
                        )}
                        {/* Generate ERD button — shown when PRD is approved and no ERD exists */}
                        {treeData.prd.status === 'approved' && !treeData.erd && (
                          <a
                            href={`/projects/${projectId}/features/${f.chronicleId}/erd`}
                            className="text-[10px] px-2 py-0.5 rounded bg-purple-900/40 border border-purple-700/40 text-purple-300 hover:bg-purple-800/50 transition-colors"
                          >
                            Generate ERD
                          </a>
                        )}
                        {/* Generate Spec link — when ERD exists */}
                        {treeData.prd.status === 'approved' && treeData.erd && (
                          <a
                            href={`/projects/${projectId}/features/${f.chronicleId}/spec`}
                            className="text-[10px] px-2 py-0.5 rounded bg-amber-900/40 border border-amber-700/40 text-amber-300 hover:bg-amber-800/50 transition-colors"
                          >
                            Generate Spec
                          </a>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-white/30">No PRD linked.</p>
                    )}

                    {/* ERD node */}
                    {treeData.erd && (
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs text-white/30 flex-shrink-0">ERD</span>
                        <a
                          href={`/projects/${projectId}/features/${f.chronicleId}/erd`}
                          className="text-xs text-white/70 hover:text-white/90 truncate"
                        >
                          {treeData.erd.title}
                        </a>
                        <StatusBadge status={treeData.erd.status} />
                        {(treeData.erd.status === 'draft' || treeData.erd.status === 'review') && (
                          <button
                            onClick={() => void handleQuickApprove(treeData.erd!.id, 'erd', f.chronicleId)}
                            className="text-[10px] px-2 py-0.5 rounded bg-green-900/40 border border-green-700/40 text-green-400 hover:bg-green-800/50 transition-colors"
                          >
                            Approve
                          </button>
                        )}
                        {treeData.erd.status === 'review' && (
                          <button
                            onClick={() => void handleQuickReturn(treeData.erd!.id, 'erd', f.chronicleId)}
                            className="text-[10px] px-2 py-0.5 rounded bg-white/5 border border-white/10 text-white/50 hover:bg-white/10 transition-colors"
                          >
                            Return to Planning
                          </button>
                        )}
                      </div>
                    )}

                    {/* Spec nodes */}
                    {treeData.specs.map(spec => (
                      <div key={spec.id} className="flex items-center gap-2 flex-wrap ml-4">
                        <span className="text-xs text-white/20 flex-shrink-0">Spec</span>
                        <a
                          href={`/projects/${projectId}/features/${f.chronicleId}/spec/${spec.id}`}
                          className="text-xs text-white/60 hover:text-white/90 truncate"
                        >
                          {spec.title}
                        </a>
                        <StatusBadge status={spec.status} />
                        <a
                          href={`/projects/${projectId}/features/${f.chronicleId}/spec/${spec.id}`}
                          className="text-[10px] px-2 py-0.5 rounded bg-white/5 border border-white/10 text-white/50 hover:bg-white/10 transition-colors"
                        >
                          View
                        </a>
                        {(spec.status === 'draft' || spec.status === 'review') && (
                          <button
                            onClick={() => void handleQuickApprove(spec.id, 'spec', f.chronicleId)}
                            className="text-[10px] px-2 py-0.5 rounded bg-green-900/40 border border-green-700/40 text-green-400 hover:bg-green-800/50 transition-colors"
                          >
                            Approve
                          </button>
                        )}
                        {spec.status === 'review' && (
                          <button
                            onClick={() => void handleQuickReturn(spec.id, 'spec', f.chronicleId)}
                            className="text-[10px] px-2 py-0.5 rounded bg-white/5 border border-white/10 text-white/50 hover:bg-white/10 transition-colors"
                          >
                            Return to Planning
                          </button>
                        )}
                      </div>
                    ))}

                    {/* Task progress bar */}
                    {treeData.tasks.total > 0 && (
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-xs text-white/30 flex-shrink-0">
                          {treeData.tasks.done} of {treeData.tasks.total} tasks done
                        </span>
                        <div className="flex-1 h-1 bg-white/10 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-purple-500 rounded-full transition-all"
                            style={{
                              width: `${Math.round((treeData.tasks.done / treeData.tasks.total) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* PRD row (collapsed view) */}
            {!isExpanded && f.prdId && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-white/40">PRD:</span>
                <a
                  href={`/projects/${projectId}/prds/${f.prdId}`}
                  className="text-xs text-white/70 hover:text-white/90 truncate"
                >
                  {f.prdTitle ?? 'Untitled PRD'}
                </a>
                <StatusBadge status={f.prdStatus} />
                {f.prdVersion && (
                  <span className="text-xs text-white/30">v{f.prdVersion}</span>
                )}
              </div>
            )}
            {!isExpanded && !f.prdId && (
              <p className="text-xs text-white/30">No PRD linked to this Chronicle.</p>
            )}

            {/* Error */}
            {errors[f.chronicleId] && (
              <p className="text-xs text-red-400">{errors[f.chronicleId]}</p>
            )}

            {/* Send to Engineering button */}
            {!handoffActive && !isConfirming && (
              <div>
                <span title={disabledReason ?? undefined}>
                  <button
                    disabled={!isEnabled || isPending}
                    onClick={() => setConfirmingId(f.chronicleId)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                      isEnabled
                        ? 'bg-purple-900/40 border-purple-600 text-purple-300 hover:bg-purple-800/50 cursor-pointer'
                        : 'bg-white/5 border-white/10 text-white/30 cursor-not-allowed'
                    }`}
                  >
                    Send to Engineering
                  </button>
                </span>
              </div>
            )}

            {/* Confirmation dialog */}
            {isConfirming && (
              <div className="bg-[#161616] border border-white/10 rounded-lg p-4 space-y-3">
                <h3 className="text-sm font-semibold text-white">Send to Engineering</h3>
                <div className="space-y-1">
                  <p className="text-xs text-white/60">
                    <span className="text-white/40">PRD Version:</span>{' '}
                    {f.latestHandoff?.version ?? f.prdVersion ?? '—'}
                  </p>
                  <p className="text-xs text-white/60">
                    <span className="text-white/40">Chronicle:</span> {f.chronicleTitle}
                  </p>
                </div>
                <p className="text-xs text-yellow-400/80 bg-yellow-900/20 border border-yellow-700/30 rounded px-3 py-2">
                  ⚠ After handoff, edits to the Chronicle or PRD will create a new handoff version. Engineering tasks may be blocked until reconciliation is complete.
                </p>
                <div className="flex gap-2">
                  <button
                    disabled={isPending}
                    onClick={() => handleConfirm(f.chronicleId)}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg bg-purple-700/80 hover:bg-purple-600 text-white border border-purple-500 transition-colors disabled:opacity-40"
                  >
                    {isPending ? 'Sending…' : 'Confirm — Send to Engineering'}
                  </button>
                  <button
                    disabled={isPending}
                    onClick={() => setConfirmingId(null)}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white/5 hover:bg-white/10 text-white/60 border border-white/10 transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Engineering Status Panel */}
            {handoffActive && f.latestHandoff && f.latestHandoff.id !== 'optimistic' && (
              <EngineeringStatusPanel
                handoffId={f.latestHandoff.id}
                chronicleId={f.chronicleId}
                orgId={orgId}
                projectId={projectId}
                initialHandoffStatus={f.latestHandoff.status}
                initialErdApproved={f.erdApproved}
                initialImplementationStarted={f.implementationStarted}
                initialTasksTotal={f.tasksTotal}
                initialTasksDone={f.tasksDone}
                initialFeatureComplete={f.featureComplete}
              />
            )}
            {handoffActive && f.latestHandoff && f.latestHandoff.id === 'optimistic' && (
              <div className="text-xs text-purple-400/70 mt-1">
                Handoff queued — waiting for engineering to activate…
              </div>
            )}
          </div>
        );
      })}
      {showWizard && (
        <NewFeatureModal
          projectId={projectId}
          orgId={orgId}
          onClose={() => setShowWizard(false)}
        />
      )}
      {deletingChronicleId && (
        <DeleteFeatureDialog
          projectId={projectId}
          chronicleId={deletingChronicleId}
          hasActiveHandoff={
            !!featureStates.find(
              f =>
                f.chronicleId === deletingChronicleId &&
                f.latestHandoff &&
                ACTIVE_HANDOFF_STATUSES.has(f.latestHandoff.status),
            )
          }
          artifactSummary={{
            chronicleTitle:
              featureStates.find(f => f.chronicleId === deletingChronicleId)?.chronicleTitle ??
              'Feature',
            hasPrd:
              !!featureStates.find(f => f.chronicleId === deletingChronicleId)?.prdId,
            hasErd: false,
            specCount: 0,
            taskCount: 0,
            handoffCount:
              featureStates.find(f => f.chronicleId === deletingChronicleId && f.latestHandoff)
                ? 1
                : 0,
          }}
          onClose={() => {
            setDeletingChronicleId(null);
            // Optimistically remove the feature if it no longer exists after delete
            setFeatureStates(prev =>
              prev.filter(f => f.chronicleId !== deletingChronicleId),
            );
          }}
        />
      )}
    </div>
  );
}

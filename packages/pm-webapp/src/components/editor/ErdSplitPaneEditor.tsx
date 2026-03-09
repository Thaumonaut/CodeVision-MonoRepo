'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { createBrowserClient } from '@/lib/supabase/browser';
import { StatusBadge } from '@/components/ui/StatusBadge';
import type { AiGenerationJob } from '@/lib/types';

interface InitialErd {
  id: string;
  title: string;
  status: string;
  content: string;
}

interface InitialJob {
  id: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed';
  resultJson: Record<string, unknown> | null;
  errorMessage: string | null;
}

interface ErdSplitPaneEditorProps {
  projectId: string;
  chronicleId: string;
  chronicleTitle: string;
  prdId: string;
  prdTitle: string;
  orgId: string;
  currentUserId?: string;
  userRole?: string;
  initialErd: InitialErd | null;
  initialJob: InitialJob | null;
}

type JobState = Pick<AiGenerationJob, 'id' | 'status' | 'result_json' | 'error_message'>;

function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function ErdSplitPaneEditor({
  projectId,
  chronicleId,
  chronicleTitle,
  prdId,
  prdTitle,
  orgId,
  currentUserId,
  userRole,
  initialErd,
  initialJob,
}: ErdSplitPaneEditorProps) {
  const [erd, setErd] = useState(initialErd);
  const [erdCreated, setErdCreated] = useState(initialErd !== null);
  const [erdContent, setErdContent] = useState(initialErd?.content ?? '');
  const [erdStatus, setErdStatus] = useState(initialErd?.status ?? 'draft');
  const [job, setJob] = useState<JobState | null>(
    initialJob
      ? {
          id: initialJob.id,
          status: initialJob.status,
          result_json: initialJob.resultJson,
          error_message: initialJob.errorMessage,
        }
      : null,
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [isApproving, setIsApproving] = useState(false);
  const [approveError, setApproveError] = useState<string | null>(null);
  const [isReturning, setIsReturning] = useState(false);
  const [returnError, setReturnError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isJobActive = job && (job.status === 'queued' || job.status === 'running');
  const showGuidedIntro = !erdCreated && !isJobActive && !isGenerating;

  const supabase = createBrowserClient();

  // Subscribe to job status changes via Supabase Realtime
  const subscribeToJob = useCallback(
    (jobId: string) => {
      const channel = supabase
        .channel(`ai_generation_jobs:${jobId}`)
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'ai_generation_jobs',
            filter: `id=eq.${jobId}`,
          },
          (payload) => {
            const updated = payload.new as AiGenerationJob;
            setJob({
              id: updated.id,
              status: updated.status,
              result_json: updated.result_json,
              error_message: updated.error_message,
            });

            if (updated.status === 'succeeded' && updated.result_json) {
              const erdContent = (updated.result_json as Record<string, unknown>).erd_content;
              if (typeof erdContent === 'string') {
                setErdContent(erdContent);
                setErdCreated(true);
              }
            }
          },
        )
        .subscribe();

      return () => {
        void supabase.removeChannel(channel);
      };
    },
    [supabase],
  );

  useEffect(() => {
    if (job?.id && (job.status === 'queued' || job.status === 'running')) {
      return subscribeToJob(job.id);
    }
  }, [job?.id, job?.status, subscribeToJob]);

  // On succeeded job, load ERD content if not already set
  useEffect(() => {
    if (job?.status === 'succeeded' && job.result_json) {
      const content = (job.result_json as Record<string, unknown>).erd_content;
      if (typeof content === 'string' && !erdContent) {
        setErdContent(content);
        setErdCreated(true);
      }
    }
  }, [job?.status, job?.result_json, erdContent]);

  function handleErdContentChange(value: string) {
    setErdContent(value);
    if (!erd || isJobActive) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setSaveStatus('saving');
    saveTimerRef.current = setTimeout(async () => {
      try {
        await fetch(`/api/documents/${erd.id}/save-content`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ artifactType: 'erd', content: value }),
        });
        setSaveStatus('saved');
        setTimeout(() => setSaveStatus('idle'), 2000);
      } catch {
        setSaveStatus('idle');
      }
    }, 800);
  }

  async function handleGenerate() {
    setIsGenerating(true);
    setGenerateError(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/features/${chronicleId}/erd/generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orgId, prdId }),
        },
      );

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setGenerateError(data.error ?? 'Failed to start generation');
        return;
      }

      const data = await res.json();
      const newJob: JobState = {
        id: data.job_id,
        status: data.status,
        result_json: null,
        error_message: null,
      };
      setJob(newJob);
    } catch {
      setGenerateError('Network error. Please try again.');
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleApprove() {
    if (!erd) return;
    setIsApproving(true);
    setApproveError(null);
    const approvalAttemptId = generateUUID();
    try {
      const res = await fetch(`/api/documents/${erd.id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType: 'erd',
          approvalAttemptId,
          requestingUserId: currentUserId,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setApproveError(data.error ?? 'Failed to approve ERD');
        return;
      }

      const data = await res.json();
      setErdStatus(data.status ?? 'approved');
    } catch {
      setApproveError('Network error. Please try again.');
    } finally {
      setIsApproving(false);
    }
  }

  async function handleReturnToPlanning() {
    if (!erd) return;
    setIsReturning(true);
    setReturnError(null);
    try {
      const res = await fetch(`/api/documents/${erd.id}/review-return`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType: 'erd',
          comments: 'Returned to planning.',
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setReturnError((data as { error?: string }).error ?? 'Return to planning failed');
        return;
      }
      setErdStatus('draft');
    } catch {
      setReturnError('Return to planning failed');
    } finally {
      setIsReturning(false);
    }
  }

  return (
    <div className="flex flex-col h-screen bg-[#1e1e1e]">
      {/* Top bar */}
      <div className="bg-[#161616] border-b border-white/10 px-6 h-12 flex items-center justify-between flex-shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-white/40 text-xs">
            <a href={`/projects/${projectId}`} className="hover:text-white/60">
              {chronicleTitle}
            </a>
            {' / ERD'}
          </span>
          {erd && <StatusBadge status={erdStatus} />}
        </div>
        <div className="flex items-center gap-2">
          {erd && erdStatus === 'draft' && (
            <>
              <button
                onClick={() => void handleApprove()}
                disabled={isApproving}
                className="px-3 py-1 bg-green-700/80 hover:bg-green-600 disabled:opacity-40 text-white text-xs font-medium rounded transition-colors"
              >
                {isApproving ? 'Approving…' : 'Approve'}
              </button>
              <button
                onClick={() => void handleReturnToPlanning()}
                disabled={isReturning}
                className="px-3 py-1 bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white/70 text-xs rounded transition-colors"
              >
                {isReturning ? 'Returning…' : 'Return to Planning'}
              </button>
            </>
          )}
        </div>
      </div>

      {(approveError || returnError) && (
        <div className="bg-red-900/20 border-b border-red-800/40 px-6 py-2 text-xs text-red-400">
          {approveError ?? returnError}
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        {/* Left pane — Engineering Analyst chat / controls */}
        <div className="w-[40%] flex-shrink-0 flex flex-col border-r border-white/10 bg-[#1e1e1e] min-h-0 overflow-auto">
          <div className="p-4 border-b border-white/10 flex-shrink-0">
            <p className="text-xs font-semibold text-white/50 uppercase tracking-widest mb-1">Engineering Analyst</p>
            <p className="text-xs text-white/30">
              Generates ERDs from approved Chronicles and PRDs.
            </p>
          </div>

          <div className="p-4 space-y-3 flex-shrink-0">
            <div className="bg-[#161616] rounded-lg p-3 text-xs text-white/50 space-y-1 border border-white/5">
              <p><span className="text-white/30">Chronicle:</span> {chronicleTitle}</p>
              <p><span className="text-white/30">PRD:</span> {prdTitle}</p>
            </div>

            {generateError && (
              <p className="text-xs text-red-400">{generateError}</p>
            )}

            <button
              onClick={() => void handleGenerate()}
              disabled={isGenerating || !!isJobActive}
              className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-purple-700/80 hover:bg-purple-600 disabled:opacity-40 text-white border border-purple-500 transition-colors"
            >
              {isGenerating ? 'Starting generation…' : isJobActive ? 'Generation in progress…' : erd ? 'Regenerate ERD' : 'Generate ERD'}
            </button>

            {job?.status === 'failed' && (
              <div className="bg-red-900/20 border border-red-800/40 rounded-lg p-3">
                <p className="text-xs text-red-400 mb-2">
                  Generation failed: {job.error_message ?? 'Unknown error'}
                </p>
                <button
                  onClick={() => void handleGenerate()}
                  disabled={isGenerating}
                  className="px-3 py-1 text-xs bg-red-700/60 hover:bg-red-700 text-white rounded transition-colors disabled:opacity-40"
                >
                  Retry
                </button>
              </div>
            )}
          </div>

          {/* Job status indicator */}
          {job && (
            <div className="px-4 pb-4">
              <div className="bg-[#161616] border border-white/5 rounded-lg p-3">
                <p className="text-xs text-white/30 mb-1">Job status</p>
                <div className="flex items-center gap-2">
                  {(job.status === 'queued' || job.status === 'running') && (
                    <span className="inline-block w-2 h-2 rounded-full bg-yellow-500 animate-pulse" />
                  )}
                  {job.status === 'succeeded' && (
                    <span className="inline-block w-2 h-2 rounded-full bg-green-500" />
                  )}
                  {job.status === 'failed' && (
                    <span className="inline-block w-2 h-2 rounded-full bg-red-500" />
                  )}
                  <span className="text-xs text-white/60 capitalize">{job.status}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right pane — ERD document */}
        <div className="flex-1 flex flex-col bg-[#1e1e1e] overflow-hidden min-h-0 relative">
          {isJobActive && (
            <div className="absolute inset-0 bg-[#1e1e1e]/80 z-10 flex items-center justify-center">
              <div className="text-center space-y-2">
                <div className="inline-block w-8 h-8 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
                <p className="text-sm text-white/60">
                  {job?.status === 'queued' ? 'Queued…' : 'Generating ERD…'}
                </p>
              </div>
            </div>
          )}

          {showGuidedIntro ? (
            <div className="flex-1 flex items-center justify-center p-6">
              <div className="bg-[#1e1e1e] border border-white/10 rounded-2xl p-10 max-w-md text-center space-y-6">
                <div>
                  <p className="text-lg font-semibold text-white/90 mb-1">🗂 Entity Relationship Diagram</p>
                  <div className="h-px bg-white/10 my-4" />
                  <p className="text-sm text-white/70 text-left">
                    An ERD defines the data model your feature needs — the tables, fields, and
                    relationships the engineering team will build. The AI will generate a first
                    draft from your approved PRD.
                  </p>
                </div>
                <div className="bg-[#252525] border border-white/10 rounded-lg p-4 text-left">
                  <p className="text-xs text-white/40 uppercase tracking-wider mb-2">Generating from</p>
                  <p className="text-sm text-white/90">{prdTitle}</p>
                </div>
                <div className="flex flex-col gap-3">
                  <button
                    onClick={() => void handleGenerate()}
                    disabled={isGenerating}
                    className="w-full px-4 py-2.5 text-sm font-semibold rounded-lg bg-purple-700/80 hover:bg-purple-600 disabled:opacity-40 text-white border border-purple-500 transition-colors"
                  >
                    Generate ERD
                  </button>
                  <a
                    href={`/projects/${projectId}/features/${chronicleId}`}
                    className="text-sm text-white/60 hover:text-white/90 transition-colors"
                  >
                    ← Back to Feature
                  </a>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="border-b border-white/10 px-4 py-2 flex items-center gap-2 flex-shrink-0">
                <p className="text-xs font-semibold text-white/40 uppercase tracking-widest">ERD</p>
                {erd && <StatusBadge status={erdStatus} />}
                {saveStatus === 'saving' && (
                  <span className="text-xs text-white/30 ml-auto">Saving…</span>
                )}
                {saveStatus === 'saved' && (
                  <span className="text-xs text-green-500/60 ml-auto">Saved</span>
                )}
              </div>

              <textarea
                value={erdContent}
                onChange={e => handleErdContentChange(e.target.value)}
                readOnly={!!isJobActive}
                placeholder="ERD content will appear here after generation…"
                className="flex-1 bg-transparent text-xs text-white/80 font-mono p-4 resize-none focus:outline-none placeholder-white/20"
                spellCheck={false}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

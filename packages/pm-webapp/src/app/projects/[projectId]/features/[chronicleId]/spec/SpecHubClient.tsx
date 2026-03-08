'use client';

import { useState, useEffect, useCallback } from 'react';
import { createBrowserClient } from '@/lib/supabase/browser';
import { StatusBadge } from '@/components/ui/StatusBadge';
import type { AiGenerationJob } from '@/lib/types';

interface SpecHubClientProps {
  projectId: string;
  chronicleId: string;
  chronicleTitle: string;
  prdId: string;
  erdId: string;
  prdTitle: string;
  orgId: string;
  specs: Array<{ id: string; title: string; status: string }>;
  latestJob: {
    id: string;
    status: 'queued' | 'running' | 'succeeded' | 'failed';
    errorMessage: string | null;
  } | null;
}

type JobState = Pick<AiGenerationJob, 'id' | 'status' | 'error_message'>;

export function SpecHubClient({
  projectId,
  chronicleId,
  chronicleTitle,
  prdId,
  erdId,
  prdTitle,
  orgId,
  specs: initialSpecs,
  latestJob: initialJob,
}: SpecHubClientProps) {
  const [specs, setSpecs] = useState(initialSpecs);
  const [job, setJob] = useState<JobState | null>(
    initialJob ? { id: initialJob.id, status: initialJob.status, error_message: initialJob.errorMessage } : null,
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);

  const supabase = createBrowserClient();
  const isJobActive = job && (job.status === 'queued' || job.status === 'running');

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
              error_message: updated.error_message,
            });
            if (updated.status === 'succeeded') {
              setSpecs(prev => [...prev]);
              window.location.reload();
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

  async function handleGenerate() {
    setIsGenerating(true);
    setGenerateError(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/features/${chronicleId}/spec/generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orgId, prdId, erdId }),
        },
      );

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setGenerateError((data as { error?: string }).error ?? 'Failed to start generation');
        return;
      }

      setJob({
        id: data.job_id,
        status: data.status ?? 'queued',
        error_message: null,
      });
    } catch {
      setGenerateError('Network error. Please try again.');
    } finally {
      setIsGenerating(false);
    }
  }

  return (
    <div className="flex flex-col h-screen bg-[#1e1e1e]">
      <div className="bg-[#161616] border-b border-white/10 px-6 h-12 flex items-center gap-3 flex-shrink-0">
        <span className="text-white/40 text-xs">
          <a href={`/projects/${projectId}`} className="hover:text-white/60">
            {chronicleTitle}
          </a>
          {' / Specs'}
        </span>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-6">
        <div className="bg-[#161616] border border-white/10 rounded-xl p-5 space-y-3">
          <p className="text-xs font-semibold text-white/50 uppercase tracking-widest mb-1">Generate Spec</p>
          <p className="text-xs text-white/30">
            Generate an engineering spec from the approved PRD and ERD. Chronicle: {chronicleTitle}. PRD: {prdTitle}.
          </p>
          {generateError && <p className="text-xs text-red-400">{generateError}</p>}
          <button
            onClick={() => void handleGenerate()}
            disabled={isGenerating || !!isJobActive}
            className="px-3 py-2 text-xs font-semibold rounded-lg bg-purple-700/80 hover:bg-purple-600 disabled:opacity-40 text-white border border-purple-500 transition-colors"
          >
            {isGenerating ? 'Starting…' : isJobActive ? 'Generation in progress…' : 'Generate Spec'}
          </button>
          {job && (
            <div className="flex items-center gap-2 text-xs text-white/50">
              {(job.status === 'queued' || job.status === 'running') && (
                <span className="inline-block w-2 h-2 rounded-full bg-yellow-500 animate-pulse" />
              )}
              {job.status === 'succeeded' && (
                <span className="inline-block w-2 h-2 rounded-full bg-green-500" />
              )}
              {job.status === 'failed' && (
                <span className="inline-block w-2 h-2 rounded-full bg-red-500" />
              )}
              <span className="capitalize">{job.status}</span>
              {job.status === 'failed' && job.error_message && (
                <span className="text-red-400">{job.error_message}</span>
              )}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-white/50 uppercase tracking-widest">Specs</p>
          {specs.length === 0 && !isJobActive && (
            <p className="text-xs text-white/30">No specs yet. Generate a spec above.</p>
          )}
          <ul className="space-y-2">
            {specs.map(spec => (
              <li key={spec.id} className="flex items-center gap-2 flex-wrap">
                <a
                  href={`/projects/${projectId}/features/${chronicleId}/spec/${spec.id}`}
                  className="text-sm text-white/70 hover:text-white/90 truncate"
                >
                  {spec.title}
                </a>
                <StatusBadge status={spec.status} />
                <a
                  href={`/projects/${projectId}/features/${chronicleId}/spec/${spec.id}`}
                  className="text-[10px] px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-white/70"
                >
                  View
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

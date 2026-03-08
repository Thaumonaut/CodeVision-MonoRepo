'use client';

import { useState, useRef } from 'react';
import { StatusBadge } from '@/components/ui/StatusBadge';

interface InitialSpec {
  id: string;
  title: string;
  status: string;
  content: string;
}

interface SpecSplitPaneEditorProps {
  projectId: string;
  chronicleId: string;
  chronicleTitle: string;
  specTitle: string;
  orgId: string;
  currentUserId?: string;
  initialSpec: InitialSpec;
}

function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function SpecSplitPaneEditor({
  projectId,
  chronicleId,
  chronicleTitle,
  specTitle,
  orgId,
  currentUserId,
  initialSpec,
}: SpecSplitPaneEditorProps) {
  const [specContent, setSpecContent] = useState(initialSpec.content);
  const [specStatus, setSpecStatus] = useState(initialSpec.status);
  const [isApproving, setIsApproving] = useState(false);
  const [approveError, setApproveError] = useState<string | null>(null);
  const [isReturning, setIsReturning] = useState(false);
  const [returnError, setReturnError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function handleContentChange(value: string) {
    setSpecContent(value);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setSaveStatus('saving');
    saveTimerRef.current = setTimeout(async () => {
      try {
        await fetch(`/api/documents/${initialSpec.id}/save-content`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ artifactType: 'spec', content: value }),
        });
        setSaveStatus('saved');
        setTimeout(() => setSaveStatus('idle'), 2000);
      } catch {
        setSaveStatus('idle');
      }
    }, 800);
  }

  async function handleApprove() {
    setIsApproving(true);
    setApproveError(null);
    const approvalAttemptId = generateUUID();
    try {
      const res = await fetch(`/api/documents/${initialSpec.id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType: 'spec',
          approvalAttemptId,
          requestingUserId: currentUserId,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setApproveError((data as { error?: string }).error ?? 'Failed to approve spec');
        return;
      }

      const data = await res.json();
      setSpecStatus((data as { status?: string }).status ?? 'approved');
    } catch {
      setApproveError('Network error. Please try again.');
    } finally {
      setIsApproving(false);
    }
  }

  async function handleReturnToPlanning() {
    setIsReturning(true);
    setReturnError(null);
    try {
      const res = await fetch(`/api/documents/${initialSpec.id}/review-return`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType: 'spec',
          comments: 'Returned to planning.',
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setReturnError((data as { error?: string }).error ?? 'Return to planning failed');
        return;
      }
      setSpecStatus('draft');
    } catch {
      setReturnError('Return to planning failed');
    } finally {
      setIsReturning(false);
    }
  }

  return (
    <div className="flex flex-col h-screen bg-[#1e1e1e]">
      <div className="bg-[#161616] border-b border-white/10 px-6 h-12 flex items-center justify-between flex-shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-white/40 text-xs">
            <a href={`/projects/${projectId}`} className="hover:text-white/60">
              {chronicleTitle}
            </a>
            {' / Spec'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {(specStatus === 'draft' || specStatus === 'review') && (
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

      <div className="flex-1 flex flex-col bg-[#1e1e1e] overflow-hidden min-h-0">
        <div className="border-b border-white/10 px-4 py-2 flex items-center gap-2 flex-shrink-0">
          <p className="text-xs font-semibold text-white/40 uppercase tracking-widest">Spec</p>
          <span className="text-xs text-white/60 truncate">{specTitle}</span>
          <StatusBadge status={specStatus} />
          {saveStatus === 'saving' && (
            <span className="text-xs text-white/30 ml-auto">Saving…</span>
          )}
          {saveStatus === 'saved' && (
            <span className="text-xs text-green-500/60 ml-auto">Saved</span>
          )}
        </div>

        <textarea
          value={specContent}
          onChange={e => handleContentChange(e.target.value)}
          placeholder="Spec content…"
          className="flex-1 bg-transparent text-xs text-white/80 font-mono p-4 resize-none focus:outline-none placeholder-white/20"
          spellCheck={false}
        />
      </div>
    </div>
  );
}

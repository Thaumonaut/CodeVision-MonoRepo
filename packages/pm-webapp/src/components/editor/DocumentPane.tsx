'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CHRONICLE_SECTIONS, PRD_SECTIONS } from '@/lib/editor/patches';
import type { ChecklistItem, ConflictPatch } from '@/lib/types';
import { MarkdownSectionEditorDynamic, type MarkdownSectionEditorRef } from './MarkdownSectionEditorDynamic';
import { SelectionToolbar } from './SelectionToolbar';

interface DocumentPaneProps {
  documentType: 'chronicle' | 'prd';
  contentJson: Record<string, string>;
  revision: number;
  documentId: string;
  conflictPatches: ConflictPatch[];
  checklistItems: ChecklistItem[];
  readOnly?: boolean;
  onContentChange: (newContent: Record<string, string>, newRevision: number) => void;
  onConflictResolved: (patchId: string) => void;
}

export function DocumentPane({
  documentType,
  contentJson,
  revision,
  documentId,
  conflictPatches,
  checklistItems,
  readOnly = false,
  onContentChange,
  onConflictResolved,
}: DocumentPaneProps) {
  const [localContent, setLocalContent] = useState<Record<string, string>>(contentJson);
  const [patchHighlights, setPatchHighlights] = useState<Set<string>>(new Set());
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [activeSectionKey, setActiveSectionKey] = useState<string | null>(null);
  const debounceTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const currentRevisionRef = useRef(revision);
  const conflictsOpenRef = useRef(false);
  const localContentRef = useRef(localContent);

  const sectionRefsMap = useRef(new Map<string, React.RefObject<MarkdownSectionEditorRef | null>>());
  function getSectionRef(key: string): React.RefObject<MarkdownSectionEditorRef | null> {
    if (!sectionRefsMap.current.has(key)) {
      sectionRefsMap.current.set(key, { current: null });
    }
    return sectionRefsMap.current.get(key)!;
  }
  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => setToastMessage(null), 4000);
    return () => clearTimeout(t);
  }, [toastMessage]);

  useEffect(() => {
    currentRevisionRef.current = revision;
  }, [revision]);

  useEffect(() => {
    localContentRef.current = localContent;
  }, [localContent]);

  useEffect(() => {
    const prevKeys = Object.keys(localContent);
    const newHighlights = new Set<string>();

    for (const key of Object.keys(contentJson)) {
      if (contentJson[key] !== localContent[key]) {
        newHighlights.add(key);
      }
    }

    if (newHighlights.size > 0) {
      setLocalContent(contentJson);
      setPatchHighlights(prev => {
        const next = new Set([...prev, ...newHighlights]);
        return next;
      });

      newHighlights.forEach(key => {
        setTimeout(() => {
          setPatchHighlights(prev => {
            const next = new Set(prev);
            next.delete(key);
            return next;
          });
        }, 3000);
      });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentJson]);

  const saveField = useCallback(
    async (fieldKey: string, value: string) => {
      const newContent = { ...localContentRef.current, [fieldKey]: value };
      try {
        const res = await fetch(`/api/documents/${documentId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            documentType,
            contentJson: newContent,
            expectedRevision: currentRevisionRef.current,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          onContentChange(data.content_json, data.revision);
        }
      } catch {
        // ignore save errors
      }
    },
    [documentId, documentType, onContentChange],
  );

  function handleFieldChange(key: string, value: string) {
    setLocalContent(prev => ({ ...prev, [key]: value }));

    if (debounceTimers.current[key]) {
      clearTimeout(debounceTimers.current[key]);
    }
    debounceTimers.current[key] = setTimeout(() => {
      saveField(key, value);
    }, 800);
  }

  async function handleConflictResolve(
    patch: ConflictPatch,
    resolution: 'accepted' | 'rejected',
  ) {
    try {
      const res = await fetch(`/api/documents/${documentId}/conflicts`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patch_id: patch.patch_id,
          resolution,
          documentType,
        }),
      });
      if (res.ok) {
        onConflictResolved(patch.id);
        if (resolution === 'accepted') {
          const refetchRes = await fetch(`/api/documents/${documentId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              documentType,
              contentJson: { ...localContent, [patch.field]: patch.value },
              expectedRevision: currentRevisionRef.current,
            }),
          });
          if (refetchRes.ok) {
            const data = await refetchRes.json();
            onContentChange(data.content_json, data.revision);
          }
        }
      }
    } catch {
      // ignore resolution errors
    }
  }

  const sections = documentType === 'chronicle' ? CHRONICLE_SECTIONS : PRD_SECTIONS;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {toastMessage && (
        <div className="flex items-center justify-between gap-2 px-4 py-2 bg-yellow-900/30 border-b border-yellow-700/40 text-sm text-yellow-200">
          <span>{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-yellow-400 hover:text-yellow-300"
            aria-label="Dismiss"
          >
            ✕
          </button>
        </div>
      )}
      {conflictPatches.length > 0 && (
        <details className="border-b border-white/10 bg-yellow-900/20">
          <summary className="px-4 py-2 text-xs font-medium text-yellow-400 cursor-pointer select-none hover:bg-yellow-900/30">
            ⚠ {conflictPatches.length} patch conflict{conflictPatches.length > 1 ? 's' : ''}
          </summary>
          <div className="px-4 pb-3 space-y-2">
            {conflictPatches.map(conflict => (
              <div
                key={conflict.id}
                className="bg-[#252525] border border-yellow-900/40 rounded-lg p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-white/60 font-mono">
                    {conflict.section}.{conflict.field}
                  </span>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleConflictResolve(conflict, 'accepted')}
                      className="text-xs px-2 py-1 bg-green-900/40 hover:bg-green-900/60 text-green-400 rounded"
                    >
                      Accept
                    </button>
                    <button
                      onClick={() => handleConflictResolve(conflict, 'rejected')}
                      className="text-xs px-2 py-1 bg-red-900/40 hover:bg-red-900/60 text-red-400 rounded"
                    >
                      Reject
                    </button>
                  </div>
                </div>
                <pre className="text-xs text-white/50 font-mono truncate overflow-hidden bg-black/20 rounded px-2 py-1">
                  {conflict.value}
                </pre>
              </div>
            ))}
          </div>
        </details>
      )}

      <div className="flex-1 overflow-y-auto p-4 space-y-4 min-h-0">
        {sections.map(({ key, label }) => {
          const isHighlighted = patchHighlights.has(key);
          return (
            <div key={key} className="doc-section space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-white/40">
                {label}
              </label>
              <MarkdownSectionEditorDynamic
                ref={getSectionRef(key)}
                sectionKey={key}
                value={localContent[key] ?? ''}
                readOnly={readOnly}
                onChange={handleFieldChange}
                isHighlighted={isHighlighted}
                onSectionFocus={setActiveSectionKey}
              />
            </div>
          );
        })}
      </div>

      {activeSectionKey && !readOnly && (
        <SelectionToolbar
          documentId={documentId}
          documentType={documentType}
          sectionKey={activeSectionKey}
          expectedRevision={revision}
          editorRef={getSectionRef(activeSectionKey)}
          onRevisionConflict={() => setToastMessage('Content changed — please retry your action.')}
        />
      )}

      {checklistItems.length > 0 && (
        <div className="sticky bottom-0 bg-[#1e1e1e] border-t border-white/10 px-4 py-3 space-y-1.5">
          <p className="text-xs font-bold uppercase tracking-wider text-white/40 mb-2">
            Readiness Checklist
          </p>
          {checklistItems.map(item => (
            <div key={item.item} className="flex items-center gap-2 text-xs">
              {item.complete ? (
                <span className="text-green-400">✓</span>
              ) : (
                <span className="text-white/30">○</span>
              )}
              <span className={item.complete ? 'text-white/70' : 'text-white/30'}>
                {item.label ?? item.item}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

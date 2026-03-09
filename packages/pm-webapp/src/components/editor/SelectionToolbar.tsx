'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import type { MarkdownSectionEditorRef } from './MarkdownSectionEditorDynamic';
import type { SelectionAction } from '@/lib/types';

const ACTIONS: SelectionAction[] = ['improve', 'expand', 'shorten', 'rewrite'];

interface SelectionToolbarProps {
  documentId: string;
  documentType: 'chronicle' | 'prd';
  sectionKey: string;
  expectedRevision: number;
  editorRef: React.RefObject<MarkdownSectionEditorRef | null>;
  onRevisionConflict: () => void;
}

function selectionFingerprint(selectedText: string, sectionKey: string, expectedRevision: number): string {
  return btoa(unescape(encodeURIComponent(selectedText + sectionKey + expectedRevision))).slice(0, 32);
}

export function SelectionToolbar({
  documentId,
  documentType,
  sectionKey,
  expectedRevision,
  editorRef,
  onRevisionConflict,
}: SelectionToolbarProps) {
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [activeAction, setActiveAction] = useState<SelectionAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    const sel = editorRef.current?.getSelection();
    if (!sel || sel.text.length === 0) {
      setPosition(null);
      setError(null);
      return;
    }
    const { rect } = sel;
    const padding = 8;
    const toolbarHeight = 40;
    let top = rect.top - toolbarHeight - padding;
    let left = rect.left;
    const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 800;
    const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 600;
    const toolbarWidth = 320;
    if (top < 0) top = padding;
    if (left + toolbarWidth > viewportWidth - padding) left = viewportWidth - toolbarWidth - padding;
    if (left < padding) left = padding;
    if (top + toolbarHeight > viewportHeight - padding) top = rect.bottom + padding;
    setPosition({ top, left });
  }, [editorRef]);

  useEffect(() => {
    const handleSelectionChange = () => {
      updatePosition();
    };
    document.addEventListener('selectionchange', handleSelectionChange);
    return () => document.removeEventListener('selectionchange', handleSelectionChange);
  }, [updatePosition]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPosition(null);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (position && toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setPosition(null);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [position]);

  const handleAction = useCallback(
    async (action: SelectionAction) => {
      const sel = editorRef.current?.getSelection();
      if (!sel) return;
      const fingerprint = selectionFingerprint(sel.text, sectionKey, expectedRevision);
      setIsLoading(true);
      setActiveAction(action);
      setError(null);
      try {
        const res = await fetch('/api/ai/selection-action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            documentId,
            documentType,
            sectionKey,
            action,
            selectedText: sel.text,
            expectedRevision,
            selectionFingerprint: fingerprint,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          editorRef.current?.replaceSelection(data.replacementText ?? data.replacement_text ?? '');
          setPosition(null);
        } else if (res.status === 409) {
          onRevisionConflict();
        } else {
          setError(data.error ?? data.message ?? 'Request failed');
        }
      } catch {
        setError('Request failed');
      } finally {
        setIsLoading(false);
        setActiveAction(null);
      }
    },
    [
      documentId,
      documentType,
      sectionKey,
      expectedRevision,
      editorRef,
      onRevisionConflict,
    ],
  );

  if (position === null && !error) return null;

  const toolbar = (
    <div
      ref={toolbarRef}
      className="fixed z-50 flex flex-col gap-1 rounded-lg border border-white/20 bg-[#252525] px-2 py-2 shadow-lg"
      style={{
        top: position?.top ?? 0,
        left: position?.left ?? 0,
        minWidth: '200px',
      }}
    >
      <div className="flex flex-wrap gap-1">
        {ACTIONS.map(action => (
          <button
            key={action}
            type="button"
            disabled={isLoading}
            onClick={() => handleAction(action)}
            className="text-xs px-2 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded capitalize disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {action}
          </button>
        ))}
      </div>
      {error && (
        <p className="text-xs text-red-400 mt-1">{error}</p>
      )}
    </div>
  );

  return createPortal(toolbar, document.body);
}

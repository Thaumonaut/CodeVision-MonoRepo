'use client';

import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { applyPatch, CHRONICLE_CHECKLIST_ITEMS } from '@/lib/editor/patches';
import type { ChecklistItem, DocumentPatch } from '@/lib/types';
import { createDocument, deleteFeature, transitionWizardToDraft } from '@/app/projects/[projectId]/actions';
import { ChatPane } from './ChatPane';
import { DocumentPane } from './DocumentPane';

interface NewFeatureModalProps {
  projectId: string;
  orgId: string;
  onClose: () => void;
}

export function NewFeatureModal({ projectId, orgId, onClose }: NewFeatureModalProps) {
  const [chronicleId, setChronicleId] = useState<string | null>(null);
  const [contentJson, setContentJson] = useState<Record<string, string>>({});
  const [revision, setRevision] = useState(0);
  const [checklistItems, setChecklistItems] = useState<ChecklistItem[]>(
    CHRONICLE_CHECKLIST_ITEMS.map(({ item, label }) => ({ item, complete: false, label })),
  );
  const [isWizardComplete, setIsWizardComplete] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [featureName, setFeatureName] = useState('Untitled Chronicle');
  const [isPending, startTransition] = useTransition();
  const cancelledRef = useRef(false);
  const contentRef = useRef(contentJson);
  const revisionRef = useRef(revision);
  useEffect(() => {
    contentRef.current = contentJson;
    revisionRef.current = revision;
  }, [contentJson, revision]);

  useEffect(() => {
    startTransition(async () => {
      try {
        const id = await createDocument(projectId, 'chronicle', undefined, 'wizard');
        if (typeof id === 'string') {
          if (cancelledRef.current) {
            void deleteFeature(projectId, id);
            return;
          }
          setChronicleId(id);
        }
      } catch {
        onClose();
      }
    });
  }, [projectId, onClose]);

  const handlePatchesReceived = useCallback(async (patches: DocumentPatch[]) => {
    if (!chronicleId) return;
    let nextContent = { ...contentRef.current };
    let nextRevision = revisionRef.current;
    for (const patch of patches) {
      const result = applyPatch(patch, nextRevision, nextContent);
      if (!result.applied) continue;
      nextContent = result.newContent;
      try {
        const res = await fetch(`/api/documents/${chronicleId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            documentType: 'chronicle',
            contentJson: nextContent,
            expectedRevision: nextRevision,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          nextContent = (data.content_json as Record<string, string>) ?? nextContent;
          nextRevision = data.revision ?? nextRevision + 1;
          contentRef.current = nextContent;
          revisionRef.current = nextRevision;
          setContentJson(nextContent);
          setRevision(nextRevision);
        }
      } catch {
        // ignore
      }
    }
  }, [chronicleId]);

  const handleChecklistUpdates = useCallback((updates: ChecklistItem[]) => {
    setChecklistItems(prev => {
      const map = new Map(prev.map(c => [c.item, c]));
      for (const u of updates) {
        map.set(u.item, u);
      }
      return Array.from(map.values());
    });
  }, []);

  async function handleTitleBlur() {
    if (!chronicleId || featureName === 'Untitled Chronicle') return;
    try {
      await fetch(`/api/documents/${chronicleId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType: 'chronicle',
          title: featureName,
        }),
      });
    } catch {
      // ignore
    }
  }

  function handleCreateFeature() {
    if (!chronicleId || !isWizardComplete) return;
    setIsCreating(true);
    startTransition(async () => {
      try {
        await transitionWizardToDraft(projectId, chronicleId);
      } finally {
        setIsCreating(false);
      }
    });
  }

  function handleCancel() {
    if (!chronicleId) {
      cancelledRef.current = true;
      onClose();
      return;
    }
    setIsDeleting(true);
    startTransition(async () => {
      try {
        await deleteFeature(projectId, chronicleId);
      } catch {
        onClose();
      } finally {
        setIsDeleting(false);
      }
    });
  }

  const showBody = chronicleId != null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center">
      <div className="w-[90vw] max-w-5xl h-[85vh] flex flex-col rounded-xl bg-[#1a1a1a] border border-white/10">
        <div className="h-12 flex items-center justify-between px-5 flex-shrink-0 border-b border-white/10">
          <input
            value={featureName}
            onChange={e => setFeatureName(e.target.value)}
            onBlur={handleTitleBlur}
            className="bg-transparent text-white text-sm font-medium focus:outline-none focus:border-b focus:border-white/30 min-w-0 flex-1 mr-4"
            placeholder="Feature name"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!isWizardComplete || isCreating || isPending}
              onClick={handleCreateFeature}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-purple-600 text-white hover:bg-purple-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {isCreating || isPending ? 'Creating…' : 'Create Feature →'}
            </button>
            <button
              type="button"
              disabled={isDeleting || isPending}
              onClick={handleCancel}
              className="p-1.5 text-white/60 hover:text-white hover:bg-white/10 rounded transition-colors"
              aria-label="Cancel"
            >
              ✕
            </button>
          </div>
        </div>

        {showBody ? (
          <div className="flex flex-1 overflow-hidden min-h-0">
            <div className="w-[42%] flex-shrink-0 flex flex-col border-r border-white/10 min-h-0">
              <ChatPane
                documentId={chronicleId}
                documentType="chronicle"
                projectId={projectId}
                orgId={orgId}
                contentSnapshot={contentJson}
                currentRevision={revision}
                checklistItems={checklistItems}
                wizardMode
                onWizardComplete={() => setIsWizardComplete(true)}
                onPatchesReceived={handlePatchesReceived}
                onChecklistUpdates={handleChecklistUpdates}
              />
            </div>
            <div className="flex-1 bg-[#161616] min-h-0 overflow-hidden flex flex-col">
              <DocumentPane
                documentType="chronicle"
                contentJson={contentJson}
                revision={revision}
                documentId={chronicleId}
                conflictPatches={[]}
                checklistItems={checklistItems}
                readOnly
                onContentChange={() => {}}
                onConflictResolved={() => {}}
              />
            </div>
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center text-white/40 text-sm">
            {isPending ? 'Creating feature…' : 'Loading…'}
          </div>
        )}
      </div>
    </div>
  );
}

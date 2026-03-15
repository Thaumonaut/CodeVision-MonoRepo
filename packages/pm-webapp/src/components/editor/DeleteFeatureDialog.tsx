"use client";

import { useState, useTransition } from "react";
import { deleteFeature } from "@/app/projects/[projectId]/actions";

export interface DeleteFeatureDialogProps {
  projectId: string;
  chronicleId: string;
  hasActiveHandoff: boolean;
  artifactSummary: {
    chronicleTitle: string;
    hasPrd: boolean;
    hasErd: boolean;
    specCount: number;
    taskCount: number;
    handoffCount: number;
  };
  onClose: () => void;
  onDeleted?: () => void;
}

export function DeleteFeatureDialog({
  projectId,
  chronicleId,
  hasActiveHandoff,
  artifactSummary,
  onClose,
  onDeleted,
}: DeleteFeatureDialogProps) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleDelete() {
    setError(null);
    startTransition(async () => {
      try {
        await deleteFeature(projectId, chronicleId);
        (onDeleted ?? onClose)();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to delete feature");
      }
    });
  }

  return (
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-feature-title"
    >
      <div className="bg-[#1e1e1e] border border-white/10 rounded-xl p-6 max-w-md w-full">
        <h2
          id="delete-feature-title"
          className="text-lg font-semibold text-red-400 mb-2"
        >
          Delete Feature
        </h2>
        <p className="text-sm text-white/70 mb-4">
          This action is permanent and cannot be undone.
        </p>
        <ul className="list-disc list-inside text-sm text-white/80 mb-4 space-y-1">
          <li>Chronicle: {artifactSummary.chronicleTitle}</li>
          {artifactSummary.hasPrd && <li>PRD</li>}
          {artifactSummary.hasErd && <li>ERD</li>}
          {artifactSummary.specCount > 0 && (
            <li>{artifactSummary.specCount} Spec(s)</li>
          )}
          {artifactSummary.taskCount > 0 && (
            <li>{artifactSummary.taskCount} Task(s)</li>
          )}
          {artifactSummary.handoffCount > 0 && (
            <li>{artifactSummary.handoffCount} Handoff Package(s)</li>
          )}
        </ul>
        {hasActiveHandoff && (
          <div className="mb-4 p-3 rounded-lg bg-amber-500/20 border border-amber-500/30 text-amber-200 text-sm">
            An active handoff exists. Cancel or archive the handoff before
            deleting this feature.
          </div>
        )}
        {error && (
          <p className="text-xs text-red-400 mb-4">{error}</p>
        )}
        <div className="flex gap-2 justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            className="px-4 py-2 text-sm text-white/50 hover:text-white/70 transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={isPending || hasActiveHandoff}
            className="px-4 py-2 bg-red-500/20 border border-red-500/30 text-red-400 text-sm rounded-lg hover:bg-red-500/30 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isPending ? "Deleting…" : "Delete Feature"}
          </button>
        </div>
      </div>
    </div>
  );
}

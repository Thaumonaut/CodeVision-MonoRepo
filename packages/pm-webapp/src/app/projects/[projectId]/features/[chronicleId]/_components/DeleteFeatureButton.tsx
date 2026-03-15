'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { DeleteFeatureDialog } from '@/components/editor/DeleteFeatureDialog';

interface DeleteFeatureButtonProps {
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
}

export function DeleteFeatureButton({
  projectId,
  chronicleId,
  hasActiveHandoff,
  artifactSummary,
}: DeleteFeatureButtonProps) {
  const [showDialog, setShowDialog] = useState(false);
  const router = useRouter();

  return (
    <>
      <button
        type="button"
        onClick={() => setShowDialog(true)}
        className="text-sm text-red-400 hover:text-red-300 transition-colors"
      >
        Delete feature
      </button>
      {showDialog && (
        <DeleteFeatureDialog
          projectId={projectId}
          chronicleId={chronicleId}
          hasActiveHandoff={hasActiveHandoff}
          artifactSummary={artifactSummary}
          onClose={() => setShowDialog(false)}
          onDeleted={() => router.push(`/projects/${projectId}`)}
        />
      )}
    </>
  );
}

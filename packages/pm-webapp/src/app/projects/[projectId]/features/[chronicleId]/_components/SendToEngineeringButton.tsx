'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { sendToEngineering } from '@/app/projects/[projectId]/actions';

interface SendToEngineeringButtonProps {
  projectId: string;
  chronicleId: string;
}

export function SendToEngineeringButton({ projectId, chronicleId }: SendToEngineeringButtonProps) {
  const [isPending, startTransition] = useTransition();
  const [submitted, setSubmitted] = useState(false);
  const router = useRouter();

  function handleClick() {
    startTransition(async () => {
      await sendToEngineering(projectId, chronicleId);
      setSubmitted(true);
      router.refresh();
    });
  }

  return (
    <button
      type="button"
      disabled={isPending || submitted}
      onClick={handleClick}
      className="px-4 py-2 text-sm font-medium rounded-lg bg-purple-900/40 border border-purple-600 text-purple-300 hover:bg-purple-800/50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
    >
      {isPending ? 'Sending…' : submitted ? 'Sent' : 'Send to Engineering'}
    </button>
  );
}

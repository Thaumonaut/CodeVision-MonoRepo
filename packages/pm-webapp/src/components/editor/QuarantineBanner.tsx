'use client';

interface QuarantineBannerProps {
  reason: string;
  onResume: () => void;
  onRegenerate: () => void;
}

export function QuarantineBanner({ reason, onResume, onRegenerate }: QuarantineBannerProps) {
  return (
    <div className="rounded-lg border border-amber-900/30 bg-amber-900/20 px-4 py-3 text-amber-400">
      <p className="mb-2 text-sm">{reason}</p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onResume}
          className="rounded-lg border border-amber-700/50 px-3 py-1.5 text-sm hover:bg-amber-800/20"
        >
          Resume Structured Updates
        </button>
        <button
          type="button"
          onClick={onRegenerate}
          className="rounded-lg border border-amber-700/50 px-3 py-1.5 text-sm hover:bg-amber-800/20"
        >
          Regenerate
        </button>
      </div>
    </div>
  );
}

interface NextStepBannerProps {
  erdHref: string;
}

export function NextStepBanner({ erdHref }: NextStepBannerProps) {
  return (
    <div className="bg-[#1a2a1a] border-b border-[#2a4a2a] px-6 py-2.5 flex items-center justify-between flex-shrink-0">
      <span className="text-sm text-white/90">
        ✓ PRD approved. Ready to define the data model?
      </span>
      <a
        href={erdHref}
        className="text-sm font-medium text-green-400 hover:text-green-300 transition-colors"
      >
        Generate ERD →
      </a>
    </div>
  );
}

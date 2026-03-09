interface StatusConfig {
  label: string;
  dotColor: string;
  textColor: string;
  borderColor: string;
  bgColor: string;
  spinner?: boolean;
}

const STATUS_MAP: Record<string, StatusConfig> = {
  draft: {
    label: "Draft",
    dotColor: "text-gray-400",
    textColor: "text-gray-400",
    borderColor: "border-gray-600",
    bgColor: "bg-gray-800/50",
  },
  review: {
    label: "Review",
    dotColor: "text-yellow-400",
    textColor: "text-yellow-400",
    borderColor: "border-yellow-600",
    bgColor: "bg-yellow-900/30",
  },
  returned: {
    label: "Returned",
    dotColor: "text-amber-400",
    textColor: "text-amber-400",
    borderColor: "border-amber-600",
    bgColor: "bg-amber-900/30",
  },
  syncing: {
    label: "Syncing",
    dotColor: "text-blue-400",
    textColor: "text-blue-400",
    borderColor: "border-blue-600",
    bgColor: "bg-blue-900/30",
    spinner: true,
  },
  approving_pending_export: {
    label: "Approving / Syncing",
    dotColor: "text-blue-400",
    textColor: "text-blue-400",
    borderColor: "border-blue-600",
    bgColor: "bg-blue-900/30",
    spinner: true,
  },
  approved: {
    label: "Approved",
    dotColor: "text-green-400",
    textColor: "text-green-400",
    borderColor: "border-green-600",
    bgColor: "bg-green-900/30",
  },
  in_engineering: {
    label: "In Engineering",
    dotColor: "text-purple-400",
    textColor: "text-purple-400",
    borderColor: "border-purple-600",
    bgColor: "bg-purple-900/30",
  },
  done: {
    label: "Done",
    dotColor: "text-teal-400",
    textColor: "text-teal-400",
    borderColor: "border-teal-600",
    bgColor: "bg-teal-900/30",
  },
};

interface StatusBadgeProps {
  status: string;
}

export function StatusBadge({ status }: StatusBadgeProps) {
  const config = STATUS_MAP[status] ?? {
    label: status,
    dotColor: "text-gray-400",
    textColor: "text-gray-400",
    borderColor: "border-gray-600",
    bgColor: "bg-gray-800/50",
  };

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-medium ${config.bgColor} ${config.borderColor} ${config.textColor}`}
    >
      {config.spinner ? (
        <svg
          className={`w-2.5 h-2.5 animate-spin ${config.dotColor}`}
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
          />
        </svg>
      ) : (
        <span className={`text-[8px] ${config.dotColor}`}>●</span>
      )}
      {config.label}
    </span>
  );
}

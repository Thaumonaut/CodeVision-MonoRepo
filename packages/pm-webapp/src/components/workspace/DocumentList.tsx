import Link from "next/link";
import type { DocumentRow } from "@/lib/types";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { PrdCreateButton } from "./PrdCreateButton";

function formatRelativeTime(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHr = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHr / 24);
  const diffWeek = Math.floor(diffDay / 7);
  const diffMonth = Math.floor(diffDay / 30);
  const diffYear = Math.floor(diffDay / 365);

  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

  if (diffSec < 60) return rtf.format(-diffSec, "second");
  if (diffMin < 60) return rtf.format(-diffMin, "minute");
  if (diffHr < 24) return rtf.format(-diffHr, "hour");
  if (diffDay < 7) return rtf.format(-diffDay, "day");
  if (diffWeek < 5) return rtf.format(-diffWeek, "week");
  if (diffMonth < 12) return rtf.format(-diffMonth, "month");
  return rtf.format(-diffYear, "year");
}

interface DocumentListProps {
  documents: DocumentRow[];
  type: "chronicle" | "prd";
  projectId: string;
  onCreateDocument: (formData: FormData) => Promise<void>;
  chronicles?: { id: string; title: string }[];
}

export function DocumentList({
  documents,
  type,
  projectId,
  onCreateDocument,
  chronicles,
}: DocumentListProps) {
  const label = type === "chronicle" ? "Chronicles" : "PRDs";
  const segment = type === "chronicle" ? "chronicles" : "prds";
  const emptyMessage =
    type === "chronicle"
      ? "No Chronicles yet. Create your first Chronicle."
      : "No PRDs yet. Create your first PRD.";
  const newLabel = type === "chronicle" ? "New Chronicle" : "New PRD";

  return (
    <div className="px-8 py-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-lg font-semibold text-white">{label}</h2>
        {type === "chronicle" ? (
          <form action={onCreateDocument}>
            <input type="hidden" name="type" value={type} />
            <button
              type="submit"
              className="px-4 py-2 bg-white text-black text-sm font-medium rounded-lg hover:bg-white/90 transition-colors"
            >
              {newLabel}
            </button>
          </form>
        ) : type === "prd" && chronicles && chronicles.length > 0 ? (
          <PrdCreateButton chronicles={chronicles} onCreateDocument={onCreateDocument} />
        ) : (
          <div className="flex flex-col items-end gap-1">
            <button
              type="button"
              disabled
              className="px-4 py-2 bg-white/20 text-white/50 text-sm font-medium rounded-lg cursor-not-allowed"
            >
              {newLabel}
            </button>
            <p className="text-white/40 text-xs text-right">
              Create a Chronicle first to add PRDs.{" "}
              <Link
                href={`/projects/${projectId}`}
                className="text-white/70 underline hover:text-white"
              >
                Go to Chronicles
              </Link>
            </p>
          </div>
        )}
      </div>

      {/* Document rows */}
      {documents.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <p className="text-white/40 text-sm">{emptyMessage}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          {/* Table header */}
          <div className="grid grid-cols-[1fr_auto_auto_auto] gap-4 px-4 py-2 text-xs text-white/30 uppercase tracking-wider">
            <span>Title</span>
            <span>Status</span>
            <span>Updated</span>
            <span>Author</span>
          </div>
          {/* Rows */}
          {documents.map((doc) => (
            <Link
              key={doc.id}
              href={`/projects/${projectId}/${segment}/${doc.id}`}
              className="grid grid-cols-[1fr_auto_auto_auto] gap-4 items-center px-4 py-3 rounded-xl bg-[#252525] border border-white/5 hover:border-white/15 transition-colors"
            >
              <span className="text-white text-sm font-medium truncate">
                {doc.title || "Untitled"}
              </span>
              <StatusBadge status={doc.status} />
              <span className="text-white/40 text-xs whitespace-nowrap">
                {formatRelativeTime(doc.updated_at)}
              </span>
              <span className="text-white/30 text-xs font-mono">
                {doc.author_id ? doc.author_id.slice(0, 8) : "—"}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

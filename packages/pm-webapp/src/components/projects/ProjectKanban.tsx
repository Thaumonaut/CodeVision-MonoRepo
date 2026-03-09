import Link from "next/link";
import type { ProjectWithStats } from "@/lib/types";

const KANBAN_COLUMNS: { status: string; label: string }[] = [
  { status: "draft", label: "Draft" },
  { status: "review", label: "Review" },
  { status: "returned", label: "Returned" },
  { status: "syncing", label: "Syncing to Google Docs" },
  { status: "approved", label: "Approved" },
  { status: "in_engineering", label: "In Engineering" },
  { status: "done", label: "Done" },
];

interface ProjectKanbanProps {
  projects: ProjectWithStats[];
}

export function ProjectKanban({ projects }: ProjectKanbanProps) {
  const byStatus = new Map<string, ProjectWithStats[]>(
    KANBAN_COLUMNS.map((col) => [col.status, []]),
  );

  for (const project of projects) {
    const col = byStatus.get(project.aggregateStatus);
    if (col) {
      col.push(project);
    } else {
      // Fall back to draft column for unknown statuses
      byStatus.get("draft")!.push(project);
    }
  }

  return (
    <div className="flex gap-3 overflow-x-auto pb-4 min-h-[400px]">
      {KANBAN_COLUMNS.map((col) => {
        const colProjects = byStatus.get(col.status) ?? [];
        return (
          <div
            key={col.status}
            className="flex-shrink-0 w-56 flex flex-col gap-2"
          >
            <div className="flex items-center justify-between px-2 py-1.5">
              <span className="text-xs font-semibold text-white/50 uppercase tracking-wider">
                {col.label}
              </span>
              <span className="text-xs text-white/30">{colProjects.length}</span>
            </div>
            <div className="flex flex-col gap-2 flex-1 overflow-y-auto">
              {colProjects.map((project) => (
                <Link
                  key={project.id}
                  href={`/projects/${project.id}`}
                  className={`block bg-[#252525] border border-white/10 hover:border-white/25 rounded-lg px-3 py-2.5 cursor-pointer transition-colors ${col.status === "returned" ? "border-l-2 border-l-amber-500" : ""}`}
                >
                  <span className="text-white text-sm font-medium line-clamp-2">
                    {project.name}
                  </span>
                </Link>
              ))}
              {colProjects.length === 0 && (
                <div className="border border-dashed border-white/10 rounded-lg px-3 py-4 text-center">
                  <span className="text-white/20 text-xs">No projects</span>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

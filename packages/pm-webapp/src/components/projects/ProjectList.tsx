import Link from "next/link";
import type { ProjectWithStats } from "@/lib/types";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface ProjectListProps {
  projects: ProjectWithStats[];
  orgId: string;
}

export function ProjectList({ projects, orgId }: ProjectListProps) {
  if (projects.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <p className="text-white/50 text-sm mb-4">
          No projects yet. Create your first project.
        </p>
        <Link
          href={`/?modal=new-project&orgId=${orgId}`}
          className="px-4 py-2 bg-white text-black text-sm font-medium rounded-lg hover:bg-white/90 transition-colors"
        >
          New Project
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {projects.map((project) => (
        <Link
          key={project.id}
          href={`/projects/${project.id}`}
          className="block bg-[#252525] border border-white/10 hover:border-white/25 rounded-xl px-5 py-4 cursor-pointer transition-colors"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-2 min-w-0">
              <span className="text-white font-medium text-sm truncate">
                {project.name}
              </span>
              {project.statuses.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {project.statuses.map((status) => (
                    <StatusBadge key={status} status={status} />
                  ))}
                </div>
              )}
            </div>
            <div className="flex items-center gap-6 shrink-0 text-right">
              <Stat label="Chronicles" value={project.chronicleCount} />
              <Stat label="PRDs" value={project.prdCount} />
              <Stat label="In Eng." value={project.activeHandoffCount} />
            </div>
          </div>
        </Link>
      ))}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col items-end gap-0.5">
      <span className="text-white font-semibold text-sm">{value}</span>
      <span className="text-white/40 text-xs">{label}</span>
    </div>
  );
}

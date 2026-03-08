import Link from "next/link";
import type { ProjectWithStats } from "@/lib/types";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface ProjectListProps {
  projects: ProjectWithStats[];
  orgId: string;
  canCreateProjects?: boolean;
  onCreateProject: (formData: FormData) => Promise<void>;
}

export function ProjectList({
  projects,
  orgId,
  canCreateProjects = false,
  onCreateProject,
}: ProjectListProps) {
  if (projects.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <p className="text-white/50 text-sm mb-4">
          {canCreateProjects
            ? "No projects yet. Create your first project."
            : "No projects yet."}
        </p>
        {canCreateProjects && (
          <details className="relative">
            <summary className="list-none cursor-pointer px-4 py-2 bg-white text-black text-sm font-medium rounded-lg hover:bg-white/90 transition-colors select-none inline-block">
              New Project
            </summary>
            <div className="absolute left-1/2 -translate-x-1/2 top-full mt-2 w-72 bg-[#252525] border border-white/15 rounded-xl p-4 z-50 shadow-xl">
              <p className="text-sm font-medium text-white mb-3">New Project</p>
              <form action={onCreateProject} className="flex flex-col gap-3">
                <input type="hidden" name="orgId" value={orgId} />
                <input
                  name="name"
                  placeholder="Project name"
                  required
                  className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/30"
                />
                <button
                  type="submit"
                  className="w-full bg-white text-black text-sm font-medium py-2 rounded-lg hover:bg-white/90 transition-colors"
                >
                  Create
                </button>
              </form>
            </div>
          </details>
        )}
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

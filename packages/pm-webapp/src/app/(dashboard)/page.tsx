import { redirect } from "next/navigation";
import { getUserOrgs } from "@/lib/auth/index";
import { createServerClient } from "@/lib/supabase/server";
import type { ProjectWithStats } from "@/lib/types";
import { ProjectList } from "@/components/projects/ProjectList";
import { ProjectKanban } from "@/components/projects/ProjectKanban";
import { ViewToggle } from "@/components/projects/ViewToggle";
import { createProject } from "./actions";

// Priority order for aggregate status derivation (higher index = higher priority)
const STATUS_PRIORITY: string[] = [
  "done",
  "draft",
  "approved",
  "in_engineering",
  "review",
  "approving_pending_export",
];

function deriveAggregateStatus(statuses: string[]): string {
  if (statuses.length === 0) return "draft";
  let best = "draft";
  let bestPriority = -1;
  for (const s of statuses) {
    const priority = STATUS_PRIORITY.indexOf(s);
    if (priority > bestPriority) {
      bestPriority = priority;
      best = s;
    }
  }
  return best;
}

interface PageProps {
  searchParams: { view?: string };
}

export default async function DashboardPage({ searchParams }: PageProps) {
  const orgs = await getUserOrgs();
  const pmOrAdminOrgs = orgs.filter((o) => o.role === "pm" || o.role === "admin");

  if (pmOrAdminOrgs.length === 0) {
    redirect("/engineer-redirect");
  }

  const orgId = pmOrAdminOrgs[0].org_id;
  const isAdmin = pmOrAdminOrgs[0].role === "admin";
  const supabase = createServerClient();

  const { data: rawProjects } = await supabase
    .from("projects")
    .select("id, org_id, name, created_at")
    .eq("org_id", orgId)
    .order("created_at", { ascending: false });

  const projects = rawProjects ?? [];

  // Parallel queries for each project
  const projectsWithStats: ProjectWithStats[] = await Promise.all(
    projects.map(async (project) => {
      const [chronicleResult, prdResult, handoffResult, chronicleStatuses, prdStatuses] =
        await Promise.all([
          supabase
            .from("chronicles")
            .select("id", { count: "exact", head: true })
            .eq("project_id", project.id),
          supabase
            .from("prds")
            .select("id", { count: "exact", head: true })
            .eq("project_id", project.id),
          supabase
            .from("handoff_packages")
            .select("id", { count: "exact", head: true })
            .eq("project_id", project.id)
            .eq("status", "active"),
          supabase
            .from("chronicles")
            .select("status")
            .eq("project_id", project.id),
          supabase
            .from("prds")
            .select("status")
            .eq("project_id", project.id),
        ]);

      const allStatuses = [
        ...(chronicleStatuses.data?.map((r) => r.status as string) ?? []),
        ...(prdStatuses.data?.map((r) => r.status as string) ?? []),
      ];
      const distinctStatuses = [...new Set(allStatuses)];
      const aggregateStatus = deriveAggregateStatus(distinctStatuses);

      return {
        ...project,
        chronicleCount: chronicleResult.count ?? 0,
        prdCount: prdResult.count ?? 0,
        activeHandoffCount: handoffResult.count ?? 0,
        statuses: distinctStatuses,
        aggregateStatus,
      };
    }),
  );

  const view = searchParams.view === "kanban" ? "kanban" : "list";

  async function handleCreateProject(formData: FormData) {
    "use server";
    const name = formData.get("name") as string;
    if (!name?.trim()) return;
    await createProject(orgId, name.trim());
  }

  return (
    <div className="max-w-5xl mx-auto px-6 py-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-xl font-semibold text-white">Projects</h1>
        <div className="flex items-center gap-3">
          <ViewToggle currentView={view} />
          {isAdmin && <NewProjectButton orgId={orgId} onSubmit={handleCreateProject} />}
        </div>
      </div>

      {view === "list" ? (
        <ProjectList projects={projectsWithStats} orgId={orgId} />
      ) : (
        <ProjectKanban projects={projectsWithStats} />
      )}
    </div>
  );
}

function NewProjectButton({
  orgId,
  onSubmit,
}: {
  orgId: string;
  onSubmit: (formData: FormData) => Promise<void>;
}) {
  return (
    <details className="relative">
      <summary className="list-none cursor-pointer px-4 py-2 bg-white text-black text-sm font-medium rounded-lg hover:bg-white/90 transition-colors select-none">
        + New Project
      </summary>
      <div className="absolute right-0 top-full mt-2 w-72 bg-[#252525] border border-white/15 rounded-xl p-4 z-50 shadow-xl">
        <p className="text-sm font-medium text-white mb-3">New Project</p>
        <form action={onSubmit} className="flex flex-col gap-3">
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
  );
}

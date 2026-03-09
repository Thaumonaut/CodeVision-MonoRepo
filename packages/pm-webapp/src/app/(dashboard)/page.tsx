import { redirect } from "next/navigation";
import { getUserOrgs } from "@/lib/auth/index";

export const dynamic = "force-dynamic";
import { createServerClient } from "@/lib/supabase/server";
import type { ProjectWithStats } from "@/lib/types";
import { ProjectList } from "@/components/projects/ProjectList";
import { ProjectKanban } from "@/components/projects/ProjectKanban";
import { ViewToggle } from "@/components/projects/ViewToggle";
import { createProject } from "./actions";
import { NewProjectButton } from "./NewProjectButton";

// Priority order for aggregate status derivation (higher index = higher priority)
const STATUS_PRIORITY: string[] = [
  "done",
  "draft",
  "approved",
  "in_engineering",
  "review",
  "returned",
  "syncing",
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

  if (orgs.length === 0) {
    redirect("/onboarding");
  }

  const orgId = orgs[0].org_id;
  const isAdmin = orgs[0].role === "admin";
  const supabase = createServerClient();

  const { data: rawProjects } = await supabase
    .from("projects")
    .select("id, org_id, name, created_at")
    .eq("org_id", orgId)
    .is("archived_at", null)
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
            .eq("project_id", project.id)
            .is("archived_at", null),
          supabase
            .from("prds")
            .select("id", { count: "exact", head: true })
            .eq("project_id", project.id)
            .is("archived_at", null),
          supabase
            .from("handoff_packages")
            .select("id", { count: "exact", head: true })
            .eq("project_id", project.id)
            .eq("status", "active"),
          supabase
            .from("chronicles")
            .select("status")
            .eq("project_id", project.id)
            .is("archived_at", null),
          supabase
            .from("prds")
            .select("status")
            .eq("project_id", project.id)
            .is("archived_at", null),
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
    const description = (formData.get("description") as string) ?? undefined;
    const setupRaw = formData.get("setup");
    const setup = setupRaw === "true";
    await createProject(orgId, name.trim(), description, setup);
  }

  return (
    <div className="max-w-5xl mx-auto px-6 py-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-xl font-semibold text-white">Projects</h1>
        <div className="flex items-center gap-3">
          <ViewToggle currentView={view} />
          {isAdmin && (
            <NewProjectButton orgId={orgId} onSubmit={handleCreateProject} />
          )}
        </div>
      </div>

      {view === "list" ? (
        <ProjectList
          projects={projectsWithStats}
          orgId={orgId}
          canCreateProjects={isAdmin}
          onCreateProject={handleCreateProject}
        />
      ) : (
        <ProjectKanban projects={projectsWithStats} />
      )}
    </div>
  );
}

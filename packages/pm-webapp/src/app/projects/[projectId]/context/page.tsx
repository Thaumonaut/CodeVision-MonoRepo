import { redirect } from "next/navigation";
import { getUserOrgs } from "@/lib/auth/index";
import { createServerClient } from "@/lib/supabase/server";
import type { ConstitutionSchema } from "@/lib/types";
import { WorkspaceSidebar } from "@/components/workspace/WorkspaceSidebar";
import { ContextClient } from "./ContextClient";

interface PageProps {
  params: Promise<{ projectId: string }>;
}

export default async function ProjectContextPage({ params }: PageProps) {
  const { projectId } = await params;
  const supabase = createServerClient();

  const { data: project, error } = await supabase
    .from("projects")
    .select("id, org_id, name")
    .eq("id", projectId)
    .maybeSingle();

  if (error || !project) redirect("/");

  const orgs = await getUserOrgs();
  const hasAccess = orgs.some((o) => o.org_id === project.org_id);
  if (!hasAccess) redirect("/");

  const [contextResult, chroniclesResult, prdsResult] = await Promise.all([
    supabase
      .from("project_context")
      .select("brief, constitution, tech_stack")
      .eq("project_id", projectId)
      .maybeSingle(),
    supabase
      .from("chronicles")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId),
    supabase
      .from("prds")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId),
  ]);

  const projectContext = contextResult.data;
  const brief = projectContext?.brief ?? "";
  const constitution = (projectContext?.constitution ?? {}) as Partial<ConstitutionSchema>;
  const techStack = Array.isArray(projectContext?.tech_stack)
    ? projectContext.tech_stack
    : [];
  const chronicleCount = chroniclesResult.count ?? 0;
  const prdCount = prdsResult.count ?? 0;

  return (
    <div className="flex h-screen bg-[#1e1e1e]">
      <WorkspaceSidebar
        projectName={project.name}
        projectId={projectId}
        chronicleCount={chronicleCount}
        prdCount={prdCount}
        activeSection="context"
      />
      <div className="flex-1 overflow-auto">
        <ContextClient
          projectId={projectId}
          orgId={project.org_id}
          brief={brief}
          constitution={constitution}
          techStack={techStack}
        />
      </div>
    </div>
  );
}

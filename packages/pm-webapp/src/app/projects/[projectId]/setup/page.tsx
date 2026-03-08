import { redirect } from "next/navigation";
import { getUserOrgs } from "@/lib/auth/index";
import { createServerClient } from "@/lib/supabase/server";
import { SetupClient } from "./SetupClient";

interface PageProps {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ description?: string }>;
}

export default async function ProjectSetupPage({
  params,
  searchParams,
}: PageProps) {
  const { projectId } = await params;
  const { description: queryDescription } = await searchParams;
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

  const { data: projectContext } = await supabase
    .from("project_context")
    .select("brief, constitution, tech_stack")
    .eq("project_id", projectId)
    .maybeSingle();

  const initialDescription =
    typeof queryDescription === "string" ? queryDescription : undefined;

  return (
    <SetupClient
      projectId={projectId}
      orgId={project.org_id}
      {...(initialDescription !== undefined ? { initialDescription } : {})}
      {...(projectContext?.brief != null ? { initialBrief: projectContext.brief as string } : {})}
      {...(projectContext?.constitution != null ? { initialConstitution: projectContext.constitution as Record<string, string> } : {})}
      initialTechStack={
        Array.isArray(projectContext?.tech_stack) ? projectContext.tech_stack as string[] : []
      }
    />
  );
}

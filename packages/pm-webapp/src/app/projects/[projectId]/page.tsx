import { redirect } from "next/navigation";
import { getUserOrgs } from "@/lib/auth/index";
import { createServerClient } from "@/lib/supabase/server";
import type { DocumentRow } from "@/lib/types";
import { WorkspaceSidebar } from "@/components/workspace/WorkspaceSidebar";
import { DocumentList } from "@/components/workspace/DocumentList";
import { createDocument } from "./actions";

interface PageProps {
  params: { projectId: string };
  searchParams: { section?: string };
}

export default async function ProjectWorkspacePage({
  params,
  searchParams,
}: PageProps) {
  const { projectId } = params;
  const supabase = createServerClient();

  // Verify the project exists
  const { data: project } = await supabase
    .from("projects")
    .select("id, org_id, name")
    .eq("id", projectId)
    .single();

  if (!project) redirect("/");

  // Verify user has access to this org
  const orgs = await getUserOrgs();
  const hasAccess = orgs.some((o) => o.org_id === project.org_id);
  if (!hasAccess) redirect("/");

  // Fetch chronicles and PRDs
  const [chroniclesResult, prdsResult] = await Promise.all([
    supabase
      .from("chronicles")
      .select("id, title, status, author_id, updated_at")
      .eq("project_id", projectId)
      .order("updated_at", { ascending: false }),
    supabase
      .from("prds")
      .select("id, title, status, author_id, updated_at")
      .eq("project_id", projectId)
      .order("updated_at", { ascending: false }),
  ]);

  const chronicles = (chroniclesResult.data ?? []) as DocumentRow[];
  const prds = (prdsResult.data ?? []) as DocumentRow[];

  const activeSection =
    searchParams.section === "prds" ? "prds" : "chronicles";

  async function handleCreateDocument(formData: FormData) {
    "use server";
    const type = formData.get("type") as "chronicle" | "prd";
    await createDocument(projectId, type);
  }

  return (
    <div className="flex h-screen bg-[#1e1e1e]">
      <WorkspaceSidebar
        projectName={project.name}
        projectId={projectId}
        chronicleCount={chronicles.length}
        prdCount={prds.length}
        activeSection={activeSection}
      />
      <div className="flex-1 overflow-auto">
        <DocumentList
          documents={activeSection === "chronicles" ? chronicles : prds}
          type={activeSection === "chronicles" ? "chronicle" : "prd"}
          projectId={projectId}
          onCreateDocument={handleCreateDocument}
        />
      </div>
    </div>
  );
}

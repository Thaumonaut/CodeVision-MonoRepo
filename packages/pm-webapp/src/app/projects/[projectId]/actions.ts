"use server";

import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth/index";

export async function createDocument(
  projectId: string,
  type: "chronicle" | "prd",
) {
  const user = await getUser();
  if (!user) redirect("/login");

  const supabase = createServerClient();

  // Fetch the project to get org_id (required by both tables)
  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id, org_id")
    .eq("id", projectId)
    .single();

  if (projectError || !project) {
    throw new Error("Project not found");
  }

  const { org_id } = project;

  if (type === "chronicle") {
    const { data, error } = await supabase
      .from("chronicles")
      .insert({
        project_id: projectId,
        org_id,
        author_id: user.id,
        status: "draft",
        title: "Untitled Chronicle",
      })
      .select("id")
      .single();

    if (error || !data) {
      throw new Error(error?.message ?? "Failed to create chronicle");
    }

    redirect(`/projects/${projectId}/chronicles/${data.id}`);
  } else {
    // PRDs require an existing chronicle; fetch the most recent one
    const { data: chronicle, error: chronicleError } = await supabase
      .from("chronicles")
      .select("id")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (chronicleError || !chronicle) {
      throw new Error(
        "A Chronicle must exist before creating a PRD. Create a Chronicle first.",
      );
    }

    const { data, error } = await supabase
      .from("prds")
      .insert({
        project_id: projectId,
        org_id,
        chronicle_id: chronicle.id,
        author_id: user.id,
        status: "draft",
        title: "Untitled PRD",
      })
      .select("id")
      .single();

    if (error || !data) {
      throw new Error(error?.message ?? "Failed to create PRD");
    }

    redirect(`/projects/${projectId}/prds/${data.id}`);
  }
}

"use server";

import { redirect } from "next/navigation";
import { createServerClient, createServiceRoleClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth/index";

export async function createDocument(
  projectId: string,
  type: "chronicle" | "prd",
  chronicleId?: string,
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
    // PRDs require an existing chronicle; use caller-supplied chronicleId or throw
    let resolvedChronicleId: string;
    if (chronicleId?.trim()) {
      const { data: chronicle, error: chronicleError } = await supabase
        .from("chronicles")
        .select("id")
        .eq("id", chronicleId.trim())
        .eq("project_id", projectId)
        .maybeSingle();
      if (chronicleError || !chronicle) {
        throw new Error("Selected Chronicle not found or does not belong to this project.");
      }
      resolvedChronicleId = chronicle.id;
    } else {
      throw new Error(
        "A Chronicle must exist before creating a PRD. Create a Chronicle first and select it.",
      );
    }

    const { data, error } = await supabase
      .from("prds")
      .insert({
        project_id: projectId,
        org_id,
        chronicle_id: resolvedChronicleId,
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

export async function sendToEngineering(
  projectId: string,
  chronicleId: string,
): Promise<{ success: true }> {
  const user = await getUser();
  if (!user) redirect("/login");

  const supabase = createServiceRoleClient();

  const { data: chronicle, error: chronicleError } = await supabase
    .from("chronicles")
    .select("id, org_id, status")
    .eq("id", chronicleId)
    .eq("project_id", projectId)
    .single();

  if (chronicleError || !chronicle) {
    throw new Error("Chronicle not found or does not belong to this project");
  }
  if (chronicle.status !== "approved") {
    throw new Error("Chronicle must be approved before sending to engineering");
  }

  const { data: prd, error: prdError } = await supabase
    .from("prds")
    .select("id, status, version")
    .eq("chronicle_id", chronicleId)
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (prdError || !prd) {
    throw new Error("No PRD found linked to this Chronicle");
  }
  if (prd.status !== "approved") {
    throw new Error("PRD must be approved before sending to engineering");
  }

  const { count } = await supabase
    .from("handoff_packages")
    .select("id", { count: "exact", head: true })
    .eq("chronicle_id", chronicleId);

  const sequenceNum = (count ?? 0) + 1;
  const version = `handoff-${(prd.version as string | null) ?? "v1"}`;
  const sequence = `H${sequenceNum}`;

  const { error: insertError } = await supabase.from("handoff_packages").insert({
    org_id: chronicle.org_id,
    project_id: projectId,
    chronicle_id: chronicleId,
    prd_id: prd.id,
    status: "queued",
    version,
    sequence,
    normalized_chr_markdown: null,
    normalized_prd_markdown: null,
  });

  if (insertError) {
    throw new Error(insertError.message ?? "Failed to create handoff package");
  }

  return { success: true };
}

"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createServerClient, createServiceRoleClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth/index";

export async function createDocument(
  projectId: string,
  type: "chronicle" | "prd",
  chronicleId?: string,
  initialStatus?: "draft" | "wizard",
  initialContent?: Record<string, string>,
): Promise<string | void> {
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
  const status = initialStatus ?? "draft";

  if (type === "chronicle") {
    const insertPayload: {
      project_id: string;
      org_id: string;
      author_id: string;
      status: string;
      title: string;
      content_json?: Record<string, string> | null;
    } = {
      project_id: projectId,
      org_id,
      author_id: user.id,
      status,
      title: "Untitled Chronicle",
    };
    if (initialContent !== undefined) {
      insertPayload.content_json = initialContent;
    }

    const { data, error } = await supabase
      .from("chronicles")
      .insert(insertPayload)
      .select("id")
      .single();

    if (error || !data) {
      throw new Error(error?.message ?? "Failed to create chronicle");
    }

    if (status === "wizard") {
      return data.id;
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

  // Guard: reject if a queued/activating/active/reconciling handoff already exists
  const { count: activeCount, error: activeCheckError } = await supabase
    .from("handoff_packages")
    .select("id", { count: "exact", head: true })
    .eq("chronicle_id", chronicleId)
    .in("status", ["queued", "activating", "active", "reconciling"]);

  if (activeCheckError) {
    throw new Error(activeCheckError.message ?? "Failed to check existing handoffs");
  }
  if ((activeCount ?? 0) > 0) {
    throw new Error("A handoff is already queued or active for this chronicle");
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

export async function deleteFeature(projectId: string, chronicleId: string): Promise<void> {
  const user = await getUser();
  if (!user) redirect("/login");

  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null);
  if (!baseUrl) {
    throw new Error("Missing NEXT_PUBLIC_APP_URL or VERCEL_URL for server request");
  }

  const cookieStore = await cookies();
  const res = await fetch(
    `${baseUrl}/api/projects/${projectId}/features/${chronicleId}`,
    {
      method: "DELETE",
      headers: { Cookie: cookieStore.toString() },
      cache: "no-store",
    },
  );

  if (res.status === 409) {
    const body = await res.json().catch(() => ({}));
    throw new Error(
      (body as { error?: string })?.error ??
        "Cannot delete: an active handoff exists. Cancel or archive the handoff first.",
    );
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(
      (body as { error?: string })?.error ?? "Failed to delete feature",
    );
  }

  redirect(`/projects/${projectId}`);
}

export async function transitionWizardToDraft(
  projectId: string,
  chronicleId: string,
): Promise<void> {
  const user = await getUser();
  if (!user) redirect("/login");

  const supabase = createServerClient();

  const { data: chronicle, error: fetchError } = await supabase
    .from("chronicles")
    .select("id, org_id, status")
    .eq("id", chronicleId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (fetchError) {
    throw new Error(fetchError.message ?? "Failed to load chronicle");
  }
  if (!chronicle) {
    throw new Error("Chronicle not found or does not belong to this project");
  }

  const { data: membership } = await supabase
    .from("team_members")
    .select("role")
    .eq("user_id", user.id)
    .eq("org_id", chronicle.org_id)
    .maybeSingle();

  if (!membership || !["pm", "admin"].includes(membership.role)) {
    throw new Error("Forbidden");
  }

  if (chronicle.status !== "wizard") {
    throw new Error("Only wizard chronicles can be transitioned to draft");
  }

  const service = createServiceRoleClient();
  const { data: updated, error: updateError } = await service
    .from("chronicles")
    .update({ status: "draft", updated_at: new Date().toISOString() })
    .eq("id", chronicleId)
    .eq("project_id", projectId)
    .eq("status", "wizard")
    .select("id")
    .maybeSingle();

  if (updateError) {
    throw new Error(updateError.message ?? "Failed to update chronicle");
  }
  if (!updated) {
    throw new Error("Chronicle could not be updated (concurrent change or no longer in wizard status)");
  }

  redirect(`/projects/${projectId}/chronicles/${chronicleId}`);
}

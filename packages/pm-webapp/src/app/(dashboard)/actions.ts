"use server";

import { redirect } from "next/navigation";
import { createServerClient, createServiceRoleClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth/index";

export async function createProject(
  orgId: string,
  name: string,
  description?: string,
  setup?: boolean,
) {
  const user = await getUser();
  if (!user) redirect("/login");

  const supabase = createServerClient();
  const { data, error } = await supabase
    .from("projects")
    .insert({ org_id: orgId, name })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "Failed to create project");
  }

  const serviceSupabase = createServiceRoleClient();
  const { error: contextError } = await serviceSupabase
    .from("project_context")
    .insert({
      project_id: data.id,
      org_id: orgId,
    });

  if (contextError) {
    await serviceSupabase.from("projects").delete().eq("id", data.id);
    throw new Error(
      contextError.message ?? "Failed to create project context. Project creation was rolled back.",
    );
  }

  if (setup === true) {
    const qs = description?.trim()
      ? `?description=${encodeURIComponent(description.trim())}`
      : "";
    redirect(`/projects/${data.id}/setup${qs}`);
  }
  redirect(`/projects/${data.id}`);
}

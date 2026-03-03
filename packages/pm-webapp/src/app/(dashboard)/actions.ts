"use server";

import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth/index";

export async function createProject(orgId: string, name: string) {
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

  redirect(`/projects/${data.id}`);
}

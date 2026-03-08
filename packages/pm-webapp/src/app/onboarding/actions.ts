"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getUser } from "@/lib/auth/index";
import { createServiceRoleClient } from "@/lib/supabase/server";

export async function createWorkspace(
  prevState: { error: string } | null,
  formData: FormData,
): Promise<{ error: string } | null> {
  const workspaceName = (formData.get("workspaceName") as string | null)?.trim();
  if (!workspaceName) {
    return { error: "Workspace name is required." };
  }

  const user = await getUser();
  if (!user) {
    return { error: "You must be logged in to create a workspace." };
  }

  const userId = formData.get("userId") as string | null;
  if (!userId || userId !== user.id) {
    return { error: "Invalid session. Please refresh and try again." };
  }

  try {
    const serviceClient = createServiceRoleClient();

    const { data: org, error: orgError } = await serviceClient
      .from("organizations")
      .insert({ name: workspaceName })
      .select("id")
      .single();

    if (orgError || !org) {
      return { error: orgError?.message ?? "Failed to create organization." };
    }

    const { error: memberError } = await serviceClient
      .from("team_members")
      .insert({ user_id: userId, org_id: org.id, role: "admin" });

    if (memberError) {
      await serviceClient.from("organizations").delete().eq("id", org.id);
      return { error: memberError.message };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "An unexpected error occurred.";
    return { error: message };
  }

  revalidatePath("/", "layout");
  revalidatePath("/", "page");
  redirect("/");
}

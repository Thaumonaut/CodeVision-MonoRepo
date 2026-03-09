import { NextRequest, NextResponse } from "next/server";
import { createServerClient, createServiceRoleClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth";

export async function POST(
  _req: NextRequest,
  { params }: { params: { projectId: string } },
) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createServerClient();
  const service = createServiceRoleClient();
  const { projectId } = params;

  const { data: project, error } = await supabase
    .from("projects")
    .select("id, org_id, archived_at")
    .eq("id", projectId)
    .maybeSingle();

  if (error || !project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const { data: membership } = await supabase
    .from("team_members")
    .select("role")
    .eq("user_id", user.id)
    .eq("org_id", project.org_id)
    .maybeSingle();

  if (!membership || membership.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (project.archived_at) {
    return NextResponse.json({ success: true }, { status: 200 });
  }

  const now = new Date().toISOString();

  const { error: updateError } = await service
    .from("projects")
    .update({ archived_at: now, status: "archived" })
    .eq("id", projectId);

  if (updateError) {
    return NextResponse.json(
      { error: updateError.message ?? "Failed to archive project" },
      { status: 500 },
    );
  }

  // Optionally cascade archive chronicles/PRDs in this project
  await Promise.allSettled([
    service
      .from("chronicles")
      .update({ archived_at: now })
      .eq("project_id", projectId)
      .is("archived_at", null),
    service
      .from("prds")
      .update({ archived_at: now })
      .eq("project_id", projectId)
      .is("archived_at", null),
  ]);

  return NextResponse.json({ success: true }, { status: 200 });
}


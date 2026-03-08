import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { getUserRole } from "@/lib/auth/index";
import { createServerClient, createServiceRoleClient } from "@/lib/supabase/server";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { projectId } = await params;
  const supabase = createServerClient();

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id, org_id")
    .eq("id", projectId)
    .maybeSingle();

  if (projectError || !project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const { data: membership } = await supabase
    .from("team_members")
    .select("id")
    .eq("user_id", user.id)
    .eq("org_id", project.org_id)
    .maybeSingle();

  if (!membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data, error } = await supabase
    .from("project_context")
    .select("*")
    .eq("project_id", projectId)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(data ?? null);
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { projectId } = await params;
  let body: { brief?: string; constitution?: Record<string, string>; tech_stack?: string[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { brief, constitution, tech_stack } = body;
  const supabase = createServerClient();
  const serviceSupabase = createServiceRoleClient();

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id, org_id")
    .eq("id", projectId)
    .maybeSingle();

  if (projectError || !project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const role = await getUserRole(project.org_id);
  if (role !== "pm" && role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: existing } = await serviceSupabase
    .from("project_context")
    .select("version")
    .eq("project_id", projectId)
    .maybeSingle();

  const nextVersion = (existing?.version ?? 0) + 1;
  const { error: upsertError } = await serviceSupabase
    .from("project_context")
    .upsert(
      {
        project_id: projectId,
        org_id: project.org_id,
        ...(brief !== undefined && { brief }),
        ...(constitution !== undefined && { constitution }),
        ...(tech_stack !== undefined && { tech_stack }),
        updated_by: user.id,
        updated_at: new Date().toISOString(),
        version: nextVersion,
      },
      { onConflict: "project_id" },
    );

  if (upsertError) {
    return NextResponse.json({ error: upsertError.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}

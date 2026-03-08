import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth/index";
import { createServiceRoleClient } from "@/lib/supabase/server";

interface RouteParams {
  params: {
    projectId: string;
    chronicleId: string;
  };
}

export async function GET(_request: Request, { params }: RouteParams) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { projectId, chronicleId } = params;
  const supabase = createServiceRoleClient();

  // Fetch latest active handoff for this chronicle
  const { data: handoff } = await supabase
    .from("handoff_packages")
    .select("id")
    .eq("chronicle_id", chronicleId)
    .eq("project_id", projectId)
    .in("status", ["queued", "activating", "active", "reconciling"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!handoff) {
    return NextResponse.json({ total: 0, done: 0, inProgress: 0, featureComplete: false });
  }

  // Chain: handoff → erds → specs → tasks
  const { data: erds } = await supabase
    .from("erds")
    .select("id")
    .eq("handoff_id", handoff.id);

  const erdIds = (erds ?? []).map(e => e.id as string);
  if (erdIds.length === 0) {
    return NextResponse.json({ total: 0, done: 0, inProgress: 0, featureComplete: false });
  }

  const { data: specs } = await supabase
    .from("specs")
    .select("id")
    .in("erd_id", erdIds);

  const specIds = (specs ?? []).map(s => s.id as string);
  if (specIds.length === 0) {
    return NextResponse.json({ total: 0, done: 0, inProgress: 0, featureComplete: false });
  }

  const { data: tasks } = await supabase
    .from("tasks")
    .select("id, status")
    .in("spec_id", specIds);

  const allTasks = tasks ?? [];
  const total = allTasks.length;
  const done = allTasks.filter(t => (t as { status: string }).status === "done").length;
  const inProgress = allTasks.filter(t => (t as { status: string }).status === "in_progress").length;
  const featureComplete = total > 0 && done === total;

  return NextResponse.json({ total, done, inProgress, featureComplete });
}

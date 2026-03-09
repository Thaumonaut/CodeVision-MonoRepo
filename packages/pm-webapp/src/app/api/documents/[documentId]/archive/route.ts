import { NextRequest, NextResponse } from "next/server";
import { createServerClient, createServiceRoleClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth";

export async function POST(
  req: NextRequest,
  { params }: { params: { documentId: string } },
) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as
    | { documentType?: "chronicle" | "prd" }
    | null;

  const documentType = body?.documentType;
  if (documentType !== "chronicle" && documentType !== "prd") {
    return NextResponse.json(
      { error: "Invalid or missing documentType" },
      { status: 400 },
    );
  }

  const supabase = createServerClient();
  const service = createServiceRoleClient();
  const { documentId } = params;

  if (documentType === "chronicle") {
    const { data: chronicle, error } = await supabase
      .from("chronicles")
      .select("id, org_id, project_id, archived_at")
      .eq("id", documentId)
      .maybeSingle();

    if (error || !chronicle) {
      return NextResponse.json({ error: "Chronicle not found" }, { status: 404 });
    }

    const { data: membership } = await supabase
      .from("team_members")
      .select("role")
      .eq("user_id", user.id)
      .eq("org_id", chronicle.org_id)
      .maybeSingle();

    if (!membership || !["pm", "admin"].includes(membership.role)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (chronicle.archived_at) {
      return NextResponse.json({ success: true }, { status: 200 });
    }

    const { error: updateError } = await service
      .from("chronicles")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", documentId);

    if (updateError) {
      return NextResponse.json(
        { error: updateError.message ?? "Failed to archive chronicle" },
        { status: 500 },
      );
    }

    return NextResponse.json({ success: true }, { status: 200 });
  }

  // PRD archive
  const { data: prd, error } = await supabase
    .from("prds")
    .select("id, org_id, project_id, archived_at")
    .eq("id", documentId)
    .maybeSingle();

  if (error || !prd) {
    return NextResponse.json({ error: "PRD not found" }, { status: 404 });
  }

  const { data: membership } = await supabase
    .from("team_members")
    .select("role")
    .eq("user_id", user.id)
    .eq("org_id", prd.org_id)
    .maybeSingle();

  if (!membership || !["pm", "admin"].includes(membership.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (prd.archived_at) {
    return NextResponse.json({ success: true }, { status: 200 });
  }

  const { error: updateError } = await service
    .from("prds")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", documentId);

  if (updateError) {
    return NextResponse.json(
      { error: updateError.message ?? "Failed to archive PRD" },
      { status: 500 },
    );
  }

  return NextResponse.json({ success: true }, { status: 200 });
}


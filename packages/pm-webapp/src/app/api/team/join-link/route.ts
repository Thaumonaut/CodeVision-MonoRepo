import { NextResponse } from "next/server";
import { createServerClient, createServiceRoleClient } from "@/lib/supabase/server";
import { isValidTeamRole, getUserRole } from "@/lib/auth/index";

async function getAuthenticatedUser() {
  const supabase = createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { orgId, defaultRole } =
    (body as { orgId?: unknown; defaultRole?: unknown }) ?? {};

  if (typeof orgId !== "string" || !orgId.trim()) {
    return NextResponse.json({ error: "orgId is required" }, { status: 400 });
  }
  if (!isValidTeamRole(defaultRole)) {
    return NextResponse.json({ error: "Invalid defaultRole" }, { status: 400 });
  }

  const requesterRole = await getUserRole(orgId);
  if (requesterRole !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const serviceClient = createServiceRoleClient();

  // Deactivate all existing join links for this org
  await serviceClient
    .from("join_links")
    .update({ is_active: false })
    .eq("org_id", orgId)
    .eq("is_active", true);

  const { data: newLink, error: insertError } = await serviceClient
    .from("join_links")
    .insert({
      org_id: orgId,
      default_role: defaultRole,
      created_by: user.id,
    })
    .select("token")
    .single();

  if (insertError || !newLink) {
    return NextResponse.json(
      { error: insertError?.message ?? "Failed to create join link" },
      { status: 500 },
    );
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
  return NextResponse.json({ url: `${appUrl}/join?token=${newLink.token}` });
}

export async function DELETE(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { orgId } = (body as { orgId?: unknown }) ?? {};

  if (typeof orgId !== "string" || !orgId.trim()) {
    return NextResponse.json({ error: "orgId is required" }, { status: 400 });
  }

  const requesterRole = await getUserRole(orgId);
  if (requesterRole !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const serviceClient = createServiceRoleClient();

  const { error } = await serviceClient
    .from("join_links")
    .update({ is_active: false })
    .eq("org_id", orgId)
    .eq("is_active", true);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}

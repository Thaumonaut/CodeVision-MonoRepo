import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { isValidTeamRole, getUserRole } from "@/lib/auth/index";
import { createInvitation } from "@/lib/team/invitation";

export async function POST(request: Request) {
  const supabase = createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { email, role, orgId } =
    (body as { email?: unknown; role?: unknown; orgId?: unknown }) ?? {};

  if (typeof email !== "string" || !email.trim()) {
    return NextResponse.json({ error: "email is required" }, { status: 400 });
  }
  if (!isValidTeamRole(role)) {
    return NextResponse.json({ error: "Invalid role" }, { status: 400 });
  }
  if (typeof orgId !== "string" || !orgId.trim()) {
    return NextResponse.json({ error: "orgId is required" }, { status: 400 });
  }

  const requesterRole = await getUserRole(orgId);
  if (requesterRole !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    await createInvitation(email.trim(), role, orgId);
    return NextResponse.json({ success: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to send invitation";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

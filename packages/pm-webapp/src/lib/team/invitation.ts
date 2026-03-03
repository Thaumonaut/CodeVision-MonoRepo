import { createServerClient, createServiceRoleClient } from "@/lib/supabase/server";
import { type TeamRole, isValidTeamRole } from "@/lib/auth/index";
import { inviteUser } from "./index";

/**
 * Sends an invitation to `email` to join `orgId` with the given `role`.
 * Thin delegation to `inviteUser` — add pre/post hooks here as needed.
 */
export async function createInvitation(
  email: string,
  role: TeamRole,
  orgId: string,
): Promise<void> {
  return inviteUser(email, role, orgId);
}

/**
 * Accepts an invitation by verifying the OTP token from the invitation email.
 * On success, creates a `team_members` row using `org_id` and `role` stored
 * in the user's `user_metadata` at invite time.
 */
export async function acceptInvitation(token: string): Promise<void> {
  const supabase = createServerClient();

  const { data, error: verifyError } = await supabase.auth.verifyOtp({
    token_hash: token,
    type: "invite",
  });

  if (verifyError || !data.user) {
    throw new Error(verifyError?.message ?? "Invalid or expired invitation token");
  }

  const user = data.user;
  const orgId = user.user_metadata?.["org_id"] as string | undefined;
  const rawRole = user.user_metadata?.["role"];

  if (!orgId || !rawRole) {
    throw new Error("Invitation is missing org_id or role in user metadata");
  }

  if (!isValidTeamRole(rawRole)) {
    throw new Error(`Invitation contains an unrecognised role: "${String(rawRole)}"`);
  }

  const role: TeamRole = rawRole;

  // Use the service-role client to bypass the `team_members_insert_admin` RLS
  // policy: the invitee is not yet an org member, so they cannot pass the admin
  // check. The service-role insert is safe here because we already validated the
  // token above. Upsert makes the operation idempotent for repeated link opens.
  const adminSupabase = createServiceRoleClient();
  const { error: insertError } = await adminSupabase.from("team_members").upsert(
    {
      user_id: user.id,
      org_id: orgId,
      role,
    },
    { onConflict: "org_id,user_id" },
  );

  if (insertError) {
    throw new Error(`Failed to create team membership: ${insertError.message}`);
  }
}

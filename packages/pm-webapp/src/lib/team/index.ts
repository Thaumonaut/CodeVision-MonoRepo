import { createServiceRoleClient, createServerClient } from "@/lib/supabase/server";
import { type TeamRole, isValidTeamRole } from "@/lib/auth/index";

export interface TeamMembership {
  org_id: string;
  role: TeamRole;
  project_ids: string[];
}

/**
 * Sends an invitation email to `email` to join the given organisation with
 * the specified role. Uses the service-role client because
 * `auth.admin.inviteUserByEmail` requires elevated privileges.
 *
 * The `org_id` and `role` are embedded in the invitation JWT's `user_metadata`
 * and are read back in `acceptInvitation` after the OTP is verified.
 */
export async function inviteUser(
  email: string,
  role: TeamRole,
  orgId: string,
): Promise<void> {
  const supabase = createServiceRoleClient();
  const { error } = await supabase.auth.admin.inviteUserByEmail(email, {
    data: { org_id: orgId, role },
  });
  if (error) {
    throw new Error(`Failed to invite user: ${error.message}`);
  }
}

/**
 * Returns all team memberships for a given user ID.
 */
export async function getUserTeamMemberships(userId: string): Promise<TeamMembership[]> {
  const supabase = createServerClient();
  const { data, error } = await supabase
    .from("team_members")
    .select("org_id, role, project_ids")
    .eq("user_id", userId);

  if (error || !data) return [];
  return data.filter((row) => isValidTeamRole(row.role)) as TeamMembership[];
}

import type { Session, User } from "@supabase/supabase-js";
import { createServerClient } from "@/lib/supabase/server";

export type TeamRole = "pm" | "engineer" | "admin";

const VALID_TEAM_ROLES = new Set<string>(["pm", "engineer", "admin"]);

export function isValidTeamRole(value: unknown): value is TeamRole {
  return typeof value === "string" && VALID_TEAM_ROLES.has(value);
}

export interface OrgMembership {
  org_id: string;
  role: TeamRole;
  project_ids: string[];
}

/**
 * Returns the current session from the server-side cookie. Prefer `getUser()`
 * for security-sensitive checks; use this only when the full session object is
 * needed (e.g. to read the access token).
 */
export async function getSession(): Promise<Session | null> {
  const supabase = createServerClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session;
}

/**
 * Returns the validated user object by re-verifying the token with the
 * Supabase Auth server. Returns null when there is no active session.
 */
export async function getUser(): Promise<User | null> {
  const supabase = createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

/**
 * Returns the authenticated user's role within a specific organisation.
 * Returns null if the user is not a member of the given org.
 */
export async function getUserRole(orgId: string): Promise<TeamRole | null> {
  const user = await getUser();
  if (!user) return null;

  const supabase = createServerClient();
  const { data, error } = await supabase
    .from("team_members")
    .select("role")
    .eq("user_id", user.id)
    .eq("org_id", orgId)
    .maybeSingle();

  if (error || !data) return null;
  const role = data.role;
  if (!isValidTeamRole(role)) return null;
  return role;
}

/**
 * Returns all org memberships for the authenticated user.
 */
export async function getUserOrgs(): Promise<OrgMembership[]> {
  const user = await getUser();
  if (!user) return [];

  const supabase = createServerClient();
  const { data, error } = await supabase
    .from("team_members")
    .select("org_id, role, project_ids")
    .eq("user_id", user.id);

  if (error || !data) return [];
  return data.filter((row) => isValidTeamRole(row.role)) as OrgMembership[];
}

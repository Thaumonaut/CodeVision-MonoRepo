import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getUser, getUserOrgs, getUserRole, isValidTeamRole, type TeamRole } from "@/lib/auth/index";
import { createServerClient, createServiceRoleClient } from "@/lib/supabase/server";
import { InviteForm } from "./InviteForm";
import { JoinLinkSection } from "./JoinLinkSection";

const roleLabel: Record<string, string> = {
  pm: "PM",
  engineer: "Engineer",
  admin: "Admin",
};

const roleBadgeColor: Record<string, string> = {
  pm: "bg-blue-500/10 text-blue-300",
  engineer: "bg-purple-500/10 text-purple-300",
  admin: "bg-amber-500/10 text-amber-300",
};

export default async function TeamSettingsPage() {
  const user = await getUser();
  if (!user) redirect("/login");

  const orgs = await getUserOrgs();
  if (orgs.length === 0) redirect("/onboarding");

  const orgId = orgs[0].org_id;
  const isAdmin = orgs[0].role === "admin";

  const supabase = createServerClient();
  const serviceClient = createServiceRoleClient();

  const { data: members } = await supabase
    .from("team_members")
    .select("user_id, role, invited_at")
    .eq("org_id", orgId)
    .order("invited_at", { ascending: true });

  type MemberRow = { user_id: string; role: string; invited_at: string | null };
  const memberRows: MemberRow[] = members ?? [];

  const userIds = memberRows.map((m) => m.user_id);
  const userMetaMap = new Map<string, { display_name?: string; email?: string }>();

  await Promise.all(
    userIds.map(async (uid) => {
      const { data } = await serviceClient.auth.admin.getUserById(uid);
      if (data?.user) {
        userMetaMap.set(uid, {
          ...(data.user.user_metadata?.display_name ? { display_name: data.user.user_metadata.display_name as string } : {}),
          ...(data.user.email ? { email: data.user.email } : {}),
        });
      }
    }),
  );

  const { data: activeJoinLink } = await supabase
    .from("join_links")
    .select("token")
    .eq("org_id", orgId)
    .eq("is_active", true)
    .maybeSingle();

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
  const joinLinkUrl = activeJoinLink
    ? `${appUrl}/join?token=${activeJoinLink.token}`
    : null;

  async function changeMemberRole(formData: FormData) {
    "use server";
    const userId = formData.get("userId") as string;
    const newRole = formData.get("newRole") as string;
    const targetOrgId = formData.get("orgId") as string;
    if (!isValidTeamRole(newRole)) return;

    const client = createServerClient();
    await client
      .from("team_members")
      .update({ role: newRole as TeamRole })
      .eq("user_id", userId)
      .eq("org_id", targetOrgId);

    revalidatePath("/settings/team");
  }

  async function removeMember(formData: FormData) {
    "use server";
    const userId = formData.get("userId") as string;
    const targetOrgId = formData.get("orgId") as string;

    const callerRole = await getUserRole(targetOrgId);
    if (callerRole !== "admin") return;

    const adminClient = createServiceRoleClient();
    await adminClient
      .from("team_members")
      .delete()
      .eq("user_id", userId)
      .eq("org_id", targetOrgId);

    await adminClient.from("session_revocations").insert({
      user_id: userId,
      org_id: targetOrgId,
      reason: "removed_by_admin",
    });

    revalidatePath("/settings/team");
  }

  return (
    <div className="flex flex-col gap-10">
      <section>
        <h2 className="text-sm font-medium text-white/50 uppercase tracking-wider mb-4">
          Members
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-white/10">
                <th className="text-left text-xs text-white/40 font-medium pb-2 pr-4">Name</th>
                <th className="text-left text-xs text-white/40 font-medium pb-2 pr-4">Email</th>
                <th className="text-left text-xs text-white/40 font-medium pb-2 pr-4">Role</th>
                <th className="text-left text-xs text-white/40 font-medium pb-2 pr-4">Joined</th>
                {isAdmin && (
                  <th className="text-left text-xs text-white/40 font-medium pb-2">Actions</th>
                )}
              </tr>
            </thead>
            <tbody>
              {memberRows.map((member) => {
                const meta = userMetaMap.get(member.user_id);
                const displayName = meta?.display_name ?? meta?.email ?? member.user_id;
                const joinedDate = member.invited_at
                  ? new Date(member.invited_at).toLocaleDateString()
                  : "—";
                const isSelf = member.user_id === user.id;

                return (
                  <tr key={member.user_id} className="border-b border-white/5">
                    <td className="py-3 pr-4 text-white">{displayName}</td>
                    <td className="py-3 pr-4 text-white/50">{meta?.email ?? "—"}</td>
                    <td className="py-3 pr-4">
                      <span
                        className={`rounded px-2 py-0.5 text-xs ${
                          roleBadgeColor[member.role] ?? "bg-white/10 text-white/70"
                        }`}
                      >
                        {roleLabel[member.role] ?? member.role}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-white/40">{joinedDate}</td>
                    {isAdmin && (
                      <td className="py-3">
                        <div className="flex items-center gap-2">
                          {!isSelf && (
                            <>
                              <form action={changeMemberRole} className="flex items-center gap-1">
                                <input type="hidden" name="userId" value={member.user_id} />
                                <input type="hidden" name="orgId" value={orgId} />
                                <select
                                  name="newRole"
                                  defaultValue={member.role}
                                  className="bg-white/5 border border-white/10 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-white/30"
                                >
                                  <option value="pm">PM</option>
                                  <option value="engineer">Engineer</option>
                                  <option value="admin">Admin</option>
                                </select>
                                <button
                                  type="submit"
                                  className="px-2 py-1 text-xs text-white/60 hover:text-white transition-colors"
                                >
                                  Save
                                </button>
                              </form>
                              <form action={removeMember}>
                                <input type="hidden" name="userId" value={member.user_id} />
                                <input type="hidden" name="orgId" value={orgId} />
                                <button
                                  type="submit"
                                  className="text-xs text-red-400/60 hover:text-red-400 transition-colors"
                                >
                                  Remove
                                </button>
                              </form>
                            </>
                          )}
                          {isSelf && <span className="text-xs text-white/20">You</span>}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {isAdmin && (
        <>
          <section className="border-t border-white/10 pt-8">
            <InviteForm orgId={orgId} />
          </section>

          <section className="border-t border-white/10 pt-8">
            <JoinLinkSection orgId={orgId} initialUrl={joinLinkUrl} />
          </section>
        </>
      )}
    </div>
  );
}

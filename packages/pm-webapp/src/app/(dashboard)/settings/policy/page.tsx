import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getUserOrgs } from "@/lib/auth/index";
import { createServerClient, createServiceRoleClient } from "@/lib/supabase/server";

export default async function PolicySettingsPage() {
  const orgs = await getUserOrgs();

  if (orgs.length === 0) redirect("/onboarding");
  if (orgs[0].role !== "admin") redirect("/settings/team");

  const orgId = orgs[0].org_id;
  const supabase = createServerClient();
  const serviceSupabase = createServiceRoleClient();

  const { data: org } = await supabase
    .from("organizations")
    .select("web_access_mode")
    .eq("id", orgId)
    .single();

  const currentMode = (org as { web_access_mode: string | null } | null)?.web_access_mode ?? null;

  // Fetch all projects for this org
  const { data: projects } = await serviceSupabase
    .from("projects")
    .select("id, name")
    .eq("org_id", orgId)
    .order("name", { ascending: true });

  // Fetch approval configs for all projects in this org
  const projectIds = (projects ?? []).map((p: { id: string }) => p.id);
  const { data: approvalConfigs } = projectIds.length > 0
    ? await serviceSupabase
        .from("project_approval_config")
        .select("*")
        .in("project_id", projectIds)
    : { data: [] };

  // Fetch team members for reviewer assignments
  const { data: teamMembers } = await serviceSupabase
    .from("team_members")
    .select("user_id, role")
    .eq("org_id", orgId);

  const memberIds = (teamMembers ?? []).map((m: { user_id: string }) => m.user_id);
  let userProfiles: { id: string; email: string }[] = [];
  if (memberIds.length > 0) {
    try {
      const { data } = await serviceSupabase.auth.admin.listUsers();
      userProfiles = (data?.users ?? [])
        .filter((u) => memberIds.includes(u.id))
        .map((u) => ({ id: u.id, email: u.email ?? "" }));
    } catch {
      // best-effort; leave userProfiles empty if admin API is unavailable
    }
  }

  // Build a map of userId → email (best-effort; auth.users may not be accessible via this query)
  const userEmailMap: Record<string, string> = {};
  for (const u of userProfiles) {
    userEmailMap[u.id] = u.email;
  }

  const configByProjectId: Record<string, Record<string, unknown>> = {};
  for (const c of (approvalConfigs ?? []) as Record<string, unknown>[]) {
    configByProjectId[c.project_id as string] = c;
  }

  async function updateWebAccessMode(formData: FormData) {
    "use server";
    const value = formData.get("web_access_mode") as string | null;
    const client = createServerClient();
    await client
      .from("organizations")
      .update({ web_access_mode: value || null })
      .eq("id", orgId);
    revalidatePath("/settings/policy");
  }

  return (
    <div className="flex flex-col gap-8">
      {/* ------------------------------------------------------------------ */}
      {/* Web Access Policy                                                    */}
      {/* ------------------------------------------------------------------ */}
      <section>
        <h2 className="text-sm font-medium text-white mb-1">Web Access Policy</h2>
        <p className="text-xs text-white/40 mb-5">
          Control which roles can access the web app.
        </p>

        <form action={updateWebAccessMode} className="flex flex-col gap-4">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="radio"
              name="web_access_mode"
              value=""
              defaultChecked={!currentMode || currentMode === ""}
              className="mt-0.5 accent-white"
            />
            <div>
              <p className="text-sm text-white font-medium">Open (default)</p>
              <p className="text-xs text-white/40">All team members can access the web app.</p>
            </div>
          </label>

          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="radio"
              name="web_access_mode"
              value="pm_only"
              defaultChecked={currentMode === "pm_only"}
              className="mt-0.5 accent-white"
            />
            <div>
              <p className="text-sm text-white font-medium">PM-only</p>
              <p className="text-xs text-white/40">
                Only PMs and Admins can access the web app. Engineers will be redirected.
              </p>
            </div>
          </label>

          <div>
            <button
              type="submit"
              className="px-4 py-2 bg-white text-black text-sm font-medium rounded-lg hover:bg-white/90 transition-colors"
            >
              Save
            </button>
          </div>
        </form>
      </section>

      {/* ------------------------------------------------------------------ */}
      {/* Approval Policy                                                      */}
      {/* ------------------------------------------------------------------ */}
      <section>
        <h2 className="text-sm font-medium text-white mb-1">Approval Policy</h2>
        <p className="text-xs text-white/40 mb-5">
          Configure approval and peer review settings per project.
        </p>

        {!projects || projects.length === 0 ? (
          <p className="text-xs text-white/30">No projects found. Create a project first.</p>
        ) : (
          <div className="flex flex-col gap-6">
            {(projects as { id: string; name: string }[]).map(project => {
              const config = configByProjectId[project.id] ?? {};
              const chronicleSelfApproveRoles = (config.chronicle_self_approve_roles as string[] | null) ?? [];
              const prdSelfApproveRoles = (config.prd_self_approve_roles as string[] | null) ?? [];
              const chroniclePeerRequired = !!(config.chronicle_peer_review_required);
              const prdPeerRequired = !!(config.prd_peer_review_required);
              const reviewerUserIds = (config.reviewer_user_ids as string[] | null) ?? [];

              async function saveApprovalConfig(formData: FormData) {
                "use server";
                const chronicleSelfRoles = formData.getAll("chronicle_self_approve_roles") as string[];
                const prdSelfRoles = formData.getAll("prd_self_approve_roles") as string[];
                const chroniclePeer = formData.has("chronicle_peer_review_required");
                const prdPeer = formData.has("prd_peer_review_required");
                const reviewerIds = formData.getAll("reviewer_user_ids") as string[];

                const client = createServiceRoleClient();
                await client
                  .from("project_approval_config")
                  .upsert(
                    {
                      project_id: project.id,
                      chronicle_self_approve_roles: chronicleSelfRoles,
                      chronicle_peer_review_required: chroniclePeer,
                      prd_self_approve_roles: prdSelfRoles,
                      prd_peer_review_required: prdPeer,
                      reviewer_user_ids: reviewerIds,
                    },
                    { onConflict: "project_id" },
                  );
                revalidatePath("/settings/policy");
              }

              return (
                <details
                  key={project.id}
                  className="bg-[#1a1a1a] border border-white/10 rounded-lg"
                  open
                >
                  <summary className="px-4 py-3 text-sm font-medium text-white cursor-pointer select-none hover:bg-white/5 rounded-lg">
                    {project.name}
                  </summary>

                  <form action={saveApprovalConfig} className="px-4 pb-4 pt-2 flex flex-col gap-6">
                    {/* Chronicle settings */}
                    <div className="flex flex-col gap-3">
                      <p className="text-xs font-bold uppercase tracking-wider text-white/40">
                        Chronicle
                      </p>

                      <div>
                        <p className="text-xs text-white/60 mb-2">Self-approve roles</p>
                        <div className="flex gap-4">
                          {(["pm", "engineer", "admin"] as const).map(role => (
                            <label key={role} className="flex items-center gap-2 text-xs text-white/70 cursor-pointer">
                              <input
                                type="checkbox"
                                name="chronicle_self_approve_roles"
                                value={role}
                                defaultChecked={chronicleSelfApproveRoles.includes(role)}
                                className="accent-white"
                              />
                              {role}
                            </label>
                          ))}
                        </div>
                      </div>

                      <label className="flex items-center gap-3 text-xs text-white/70 cursor-pointer">
                        <input
                          type="checkbox"
                          name="chronicle_peer_review_required"
                          defaultChecked={chroniclePeerRequired}
                          className="accent-white"
                        />
                        Peer review required
                      </label>
                    </div>

                    {/* PRD settings */}
                    <div className="flex flex-col gap-3">
                      <p className="text-xs font-bold uppercase tracking-wider text-white/40">
                        PRD
                      </p>

                      <div>
                        <p className="text-xs text-white/60 mb-2">Self-approve roles</p>
                        <div className="flex gap-4">
                          {(["pm", "engineer", "admin"] as const).map(role => (
                            <label key={role} className="flex items-center gap-2 text-xs text-white/70 cursor-pointer">
                              <input
                                type="checkbox"
                                name="prd_self_approve_roles"
                                value={role}
                                defaultChecked={prdSelfApproveRoles.includes(role)}
                                className="accent-white"
                              />
                              {role}
                            </label>
                          ))}
                        </div>
                      </div>

                      <label className="flex items-center gap-3 text-xs text-white/70 cursor-pointer">
                        <input
                          type="checkbox"
                          name="prd_peer_review_required"
                          defaultChecked={prdPeerRequired}
                          className="accent-white"
                        />
                        Peer review required
                      </label>
                    </div>

                    {/* Reviewer assignments */}
                    <div className="flex flex-col gap-2">
                      <p className="text-xs font-bold uppercase tracking-wider text-white/40">
                        Reviewers
                      </p>
                      <p className="text-xs text-white/40">
                        Select team members who can approve documents that require peer review.
                      </p>
                      <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto">
                        {(teamMembers ?? []).map((member: { user_id: string; role: string }) => (
                          <label
                            key={member.user_id}
                            className="flex items-center gap-2 text-xs text-white/70 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              name="reviewer_user_ids"
                              value={member.user_id}
                              defaultChecked={reviewerUserIds.includes(member.user_id)}
                              className="accent-white"
                            />
                            <span>
                              {userEmailMap[member.user_id] ?? member.user_id}{" "}
                              <span className="text-white/30">({member.role})</span>
                            </span>
                          </label>
                        ))}
                        {(!teamMembers || teamMembers.length === 0) && (
                          <p className="text-xs text-white/30">No team members found.</p>
                        )}
                      </div>
                    </div>

                    <div>
                      <button
                        type="submit"
                        className="px-4 py-2 bg-white text-black text-sm font-medium rounded-lg hover:bg-white/90 transition-colors"
                      >
                        Save
                      </button>
                    </div>
                  </form>
                </details>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

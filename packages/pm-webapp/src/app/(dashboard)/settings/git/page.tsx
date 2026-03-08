import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getUserOrgs, getUserRole } from "@/lib/auth/index";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { GitSettingsForm } from "./GitSettingsForm";

export default async function GitSettingsPage() {
  const orgs = await getUserOrgs();

  if (orgs.length === 0) redirect("/onboarding");
  if (orgs[0].role !== "admin") redirect("/settings/team");

  const orgId = orgs[0].org_id;
  const serviceSupabase = createServiceRoleClient();

  const { data: existingConfig } = await serviceSupabase
    .from("org_git_settings")
    .select("branch_template, preset_name, enforce_pattern")
    .eq("org_id", orgId)
    .maybeSingle();

  const currentTemplate =
    (existingConfig as { branch_template?: string } | null)?.branch_template ?? "cv/{feature}/erd-{erd-id}/v{date}";
  const currentPreset = (existingConfig as { preset_name?: string | null } | null)?.preset_name ?? null;
  const currentEnforce =
    (existingConfig as { enforce_pattern?: boolean } | null)?.enforce_pattern ?? false;

  async function saveGitConfig(formData: FormData) {
    "use server";

    const orgsInner = await getUserOrgs();
    if (orgsInner.length === 0) return;
    const orgIdInner = orgsInner[0].org_id;
    const role = await getUserRole(orgIdInner);
    if (role !== "admin") return;

    const branchTemplate = (formData.get("branchTemplate") as string) ?? "cv/{feature}/erd-{erd-id}/v{date}";
    const presetName = (formData.get("preset") as string) || null;
    const enforcePattern = formData.get("enforcePattern") === "on";

    const client = createServiceRoleClient();

    await client.from("org_git_settings").upsert(
      {
        org_id: orgIdInner,
        branch_template: branchTemplate,
        preset_name: presetName,
        enforce_pattern: enforcePattern,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "org_id" },
    );

    revalidatePath("/settings/git");
  }

  return (
    <div className="flex flex-col gap-8">
      <section>
        <h2 className="text-sm font-medium text-white mb-1">Git branch naming</h2>
        <p className="text-xs text-white/40 mb-5">
          Configure the branch name template and governance for CodeVision-managed branches.
        </p>

        <form action={saveGitConfig}>
          <GitSettingsForm
            defaultBranchTemplate={currentTemplate}
            defaultPresetName={currentPreset}
            defaultEnforcePattern={currentEnforce}
          />
        </form>
      </section>
    </div>
  );
}

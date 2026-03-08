import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getUserOrgs, getUserRole } from "@/lib/auth/index";
import { createServiceRoleClient } from "@/lib/supabase/server";

export default async function AISettingsPage() {
  const orgs = await getUserOrgs();

  if (orgs.length === 0) redirect("/onboarding");
  if (orgs[0].role !== "admin") redirect("/settings/team");

  const orgId = orgs[0].org_id;
  const serviceSupabase = createServiceRoleClient();

  const { data: existingConfig } = await serviceSupabase
    .from("org_ai_config")
    .select("provider, model, base_url, api_key_encrypted")
    .eq("org_id", orgId)
    .maybeSingle();

  const currentProvider = (existingConfig as { provider?: string } | null)?.provider ?? "openrouter";
  const currentModel = (existingConfig as { model?: string } | null)?.model ?? "anthropic/claude-3-5-sonnet";
  const currentBaseUrl = (existingConfig as { base_url?: string } | null)?.base_url ?? "";
  const hasKey = !!(existingConfig as { api_key_encrypted?: string } | null)?.api_key_encrypted;

  async function saveAiConfig(formData: FormData) {
    "use server";

    const orgsInner = await getUserOrgs();
    if (orgsInner.length === 0) return;
    const orgIdInner = orgsInner[0].org_id;
    const role = await getUserRole(orgIdInner);
    if (role !== "admin") return;

    const provider = (formData.get("provider") as string) ?? "openrouter";
    const model = (formData.get("model") as string) ?? "";
    const apiKey = (formData.get("apiKey") as string) ?? "";
    const baseUrl = (formData.get("baseUrl") as string) ?? "";

    const client = createServiceRoleClient();

    let apiKeyEncrypted: string | null | undefined;

    if (apiKey.trim() !== "") {
      // TODO: encrypt with AES-256-GCM using ENCRYPTION_KEY env var before production
      apiKeyEncrypted = apiKey.trim();
    } else {
      const { data: existing } = await client
        .from("org_ai_config")
        .select("api_key_encrypted")
        .eq("org_id", orgIdInner)
        .maybeSingle();
      apiKeyEncrypted = (existing as { api_key_encrypted?: string } | null)?.api_key_encrypted ?? null;
    }

    await client.from("org_ai_config").upsert(
      {
        org_id: orgIdInner,
        provider,
        model,
        base_url: baseUrl.trim() || null,
        api_key_encrypted: apiKeyEncrypted ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "org_id" },
    );

    revalidatePath("/settings/ai");
  }

  return (
    <div className="flex flex-col gap-8">
      <section>
        <h2 className="text-sm font-medium text-white mb-1">AI Provider</h2>
        <p className="text-xs text-white/40 mb-5">
          Configure the LLM provider and model used by the CodeVision AI agents.
        </p>

        <form action={saveAiConfig} className="flex flex-col gap-5 max-w-md">
          {/* Provider */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs text-white/60">Provider</label>
            <select
              name="provider"
              defaultValue={currentProvider}
              className="bg-white/5 border border-white/10 rounded-lg text-sm text-white px-3 py-2 outline-none focus:border-white/30"
            >
              <option value="anthropic">Anthropic</option>
              <option value="openai">OpenAI</option>
              <option value="openrouter">OpenRouter</option>
              <option value="ollama">Ollama</option>
            </select>
          </div>

          {/* Model */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs text-white/60">Model</label>
            <input
              type="text"
              name="model"
              defaultValue={currentModel}
              placeholder="e.g. anthropic/claude-3-5-sonnet"
              className="bg-white/5 border border-white/10 rounded-lg text-sm text-white px-3 py-2 outline-none focus:border-white/30 placeholder:text-white/20"
            />
          </div>

          {/* API Key */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs text-white/60">API Key</label>
            <input
              type="password"
              name="apiKey"
              placeholder={hasKey ? "•••••• (saved)" : "Enter API key"}
              className="bg-white/5 border border-white/10 rounded-lg text-sm text-white px-3 py-2 outline-none focus:border-white/30 placeholder:text-white/30"
            />
            {hasKey && (
              <p className="text-xs text-white/30">A key is already saved. Leave blank to preserve it.</p>
            )}
          </div>

          {/* Base URL */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs text-white/60">Base URL <span className="text-white/30">(optional)</span></label>
            <input
              type="text"
              name="baseUrl"
              defaultValue={currentBaseUrl}
              placeholder="Required for OpenRouter and Ollama custom endpoints"
              className="bg-white/5 border border-white/10 rounded-lg text-sm text-white px-3 py-2 outline-none focus:border-white/30 placeholder:text-white/20"
            />
            <p className="text-xs text-white/30">
              Required only for OpenRouter and Ollama. Leave blank to use provider defaults.
            </p>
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
      </section>
    </div>
  );
}

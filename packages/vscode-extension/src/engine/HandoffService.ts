import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  HandoffService as IHandoffService,
  HandoffActivationResult,
  GitService as IGitService,
  BranchNameContext,
} from "../types/engine.js";
import type { HandoffPackageSummary } from "../types/rpc.js";
import type { WebviewBridge } from "../host/WebviewBridge.js";
import { ensureCVWorkspaceStructure } from "../utils/workspace.js";

interface SupabaseConfig {
  url: string;
  anonKey: string;
}

function getSupabaseConfig(): SupabaseConfig {
  const config = vscode.workspace.getConfiguration("codevision");
  const url = config.get<string>("supabaseUrl") ?? "";
  const anonKey = config.get<string>("supabaseAnonKey") ?? "";
  return { url, anonKey };
}

function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Converts a JSONB content_json structure to a simple markdown string.
 * Used as fallback when normalized markdown columns are null.
 */
function contentJsonToMarkdown(json: unknown): string {
  if (typeof json === "string") return json;
  if (Array.isArray(json)) {
    return json.map((item) => contentJsonToMarkdown(item)).join("\n\n");
  }
  if (typeof json === "object" && json !== null) {
    const obj = json as Record<string, unknown>;
    const lines: string[] = [];
    if (obj["type"] === "heading" && typeof obj["text"] === "string") {
      const level = typeof obj["level"] === "number" ? obj["level"] : 2;
      lines.push(`${"#".repeat(level)} ${obj["text"]}`);
    } else if (obj["type"] === "paragraph" && typeof obj["text"] === "string") {
      lines.push(obj["text"] as string);
    } else if (obj["content"]) {
      lines.push(contentJsonToMarkdown(obj["content"]));
    } else {
      for (const val of Object.values(obj)) {
        if (val !== null && typeof val === "object") {
          lines.push(contentJsonToMarkdown(val));
        }
      }
    }
    return lines.join("\n\n");
  }
  return "";
}

export class HandoffService implements IHandoffService {
  private supabase: SupabaseClient | null = null;
  private bridge: WebviewBridge | null = null;
  private orgId: string = "";
  private projectId: string = "";

  constructor(
    private readonly gitService: IGitService,
    private readonly authToken: string | null,
  ) {
    if (authToken) {
      this.initSupabase(authToken);
    }
  }

  private initSupabase(token: string): void {
    const { url, anonKey } = getSupabaseConfig();
    if (!url || !anonKey) return;
    this.supabase = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
  }

  setBridge(bridge: WebviewBridge): void {
    this.bridge = bridge;
  }

  setContext(orgId: string, projectId: string): void {
    this.orgId = orgId;
    this.projectId = projectId;
  }

  async getQueuedHandoffs(): Promise<HandoffPackageSummary[]> {
    if (!this.supabase || !this.projectId) {
      return [];
    }

    const { data, error } = await this.supabase
      .from("handoff_packages")
      .select("id, version, sequence, status, created_at, prd_id, prds(title, version)")
      .eq("project_id", this.projectId)
      .eq("status", "queued")
      .order("created_at", { ascending: false })
      .order("sequence", { ascending: false });

    if (error) {
      console.error("[CodeVision] HandoffService.getQueuedHandoffs error:", error);
      return [];
    }

    return (data ?? []).map((row: Record<string, unknown>) => {
      const prds = row["prds"] as Record<string, unknown> | null;
      const title = (prds?.["title"] as string) ?? "untitled";
      const featureSlug = slugifyTitle(title);
      const prdVersion = `v${prds?.["version"] ?? 1}`;
      return {
        id: row["id"] as string,
        featureSlug,
        prdVersion,
        handoffVersion: Number(row["sequence"] ?? 1),
        pmName: "",
        status: row["status"] as HandoffPackageSummary["status"],
        createdAt: (row["created_at"] as string) ?? new Date().toISOString(),
      };
    });
  }

  async activateHandoff(handoffId: string, engineerName?: string): Promise<HandoffActivationResult> {
    if (!this.supabase) {
      const err = "Supabase client not initialized. Ensure you are signed in.";
      this.emitActivationFailed(handoffId, err);
      return { success: false, handoffId, branchName: null, error: err };
    }

    const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";

    try {
      // Step 1: Update status → 'activating'
      await this.supabase
        .from("handoff_packages")
        .update({ status: "activating" })
        .eq("id", handoffId);

      // Step 2: Fetch full handoff_packages record (no content_json — column does not exist on this table)
      const { data: pkgData, error: pkgError } = await this.supabase
        .from("handoff_packages")
        .select("id, prd_id, chronicle_id, version, sequence, normalized_chr_markdown, normalized_prd_markdown, project_id, org_id")
        .eq("id", handoffId)
        .single();

      if (pkgError || !pkgData) {
        throw new Error(`Failed to fetch handoff package: ${pkgError?.message ?? "not found"}`);
      }
      const pkg = pkgData as Record<string, unknown>;

      // Step 3: Fetch PRD record for title, version, and fallback content_json
      const { data: prdData, error: prdError } = await this.supabase
        .from("prds")
        .select("id, title, version, content_json")
        .eq("id", pkg["prd_id"])
        .single();

      if (prdError || !prdData) {
        throw new Error(`Failed to fetch PRD: ${prdError?.message ?? "not found"}`);
      }
      const prd = prdData as Record<string, unknown>;

      // Step 4: Resolve markdown content — per-document fallback via content_json on source records
      let chrMarkdown = pkg["normalized_chr_markdown"] as string | null;
      let prdMarkdown = pkg["normalized_prd_markdown"] as string | null;

      if (!chrMarkdown) {
        const chronicleId = pkg["chronicle_id"] as string | null;
        if (chronicleId) {
          const { data: chrData } = await this.supabase
            .from("chronicles")
            .select("content_json")
            .eq("id", chronicleId)
            .single();
          if (chrData) {
            chrMarkdown = contentJsonToMarkdown((chrData as Record<string, unknown>)["content_json"]);
          }
        }
      }

      if (!prdMarkdown) {
        prdMarkdown = contentJsonToMarkdown(prd["content_json"]);
      }

      // Step 5: Compute slugs and version segments
      const featureSlug = slugifyTitle((prd["title"] as string) ?? "untitled");
      const branchVersion = String(pkg["version"] ?? "1");
      const projectId = (pkg["project_id"] as string) ?? this.projectId;
      const orgId = (pkg["org_id"] as string) ?? this.orgId;

      // Step 6: Reuse prior ERD for idempotent retries — only create a new ERD when none exists
      let erdId: string;
      const { data: existingErds } = await this.supabase
        .from("erds")
        .select("id")
        .eq("handoff_id", handoffId)
        .order("created_at", { ascending: false })
        .limit(1);

      if (existingErds && existingErds.length > 0) {
        erdId = (existingErds[0] as Record<string, unknown>)["id"] as string;
      } else {
        erdId = crypto.randomUUID();
        await this.supabase.from("erds").insert({
          id: erdId,
          handoff_id: handoffId,
          project_id: projectId,
          org_id: orgId,
          title: `ERD: ${prd["title"] ?? "Feature"}`,
        });
      }

      // Step 7: Load org git settings and create branch via governed flow (template + confirmation)
      const { data: orgGitRow } = await this.supabase
        .from("org_git_settings")
        .select("branch_template, enforce_pattern")
        .eq("org_id", orgId)
        .maybeSingle();

      const branchTemplate =
        (orgGitRow as { branch_template?: string } | null)?.branch_template ??
        "cv/{feature}/erd-{erd-id}/v1";
      const enforcePattern =
        (orgGitRow as { enforce_pattern?: boolean } | null)?.enforce_pattern ?? false;

      const branchContext: BranchNameContext = {
        feature: featureSlug,
        erdId,
        type: "feat",
        date: new Date().toISOString().slice(0, 10).replace(/-/g, ""),
        ...(engineerName ? { engineer: engineerName } : {}),
      };

      const resolvedBranchName = await this.gitService.createGovernedBranch(
        handoffId,
        branchContext,
        branchTemplate,
        enforcePattern,
      );

      // Step 10: Ensure .cv/ workspace structure
      await ensureCVWorkspaceStructure(workspaceRoot, handoffId);

      // Step 11: Build file list
      const activatedAt = new Date().toISOString();
      const manifestContent = JSON.stringify(
        {
          prd_id: pkg["prd_id"],
          chronicle_id: pkg["chronicle_id"],
          version: pkg["version"],
          sequence: pkg["sequence"],
          activated_at: activatedAt,
        },
        null,
        2,
      );

      const manifestPath = path.join(workspaceRoot, `.cv/handoffs/${handoffId}/manifest.json`);
      let skipCommit = false;
      try {
        await fs.promises.access(manifestPath, fs.constants.F_OK);
        skipCommit = true;
      } catch {
        skipCommit = false;
      }

      let commitSha = "";
      if (!skipCommit) {
        const fileList = [
          { path: `.cv/handoffs/${handoffId}/chronicle.md`, content: chrMarkdown ?? "" },
          { path: `.cv/handoffs/${handoffId}/prd.md`, content: prdMarkdown ?? "" },
          { path: `.cv/handoffs/${handoffId}/manifest.json`, content: manifestContent },
        ];

        // Step 12: Commit files (includes user confirmation dialog)
        commitSha = await this.gitService.commitFiles(fileList, `cv: activate handoff ${handoffId}`);
      }

      // Step 13: Update handoff_packages → status 'active'
      await this.supabase
        .from("handoff_packages")
        .update({
          status: "active",
          branch_name: resolvedBranchName,
          git_commit_sha: commitSha || null,
          activated_at: activatedAt,
        })
        .eq("id", handoffId);

      // Step 14: Emit HANDOFF_ACTIVATED
      this.bridge?.postMessage({
        type: "HANDOFF_ACTIVATED",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        packageId: handoffId,
        branchName: resolvedBranchName,
      });

      // Step 15: Emit STATE_UPDATE with activeHandoffId
      this.bridge?.postMessage({
        type: "STATE_UPDATE",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        dashboardState: {
          initialized: true,
          activeHandoffId: handoffId,
          taskListSummary: [],
          activeHandoffStatus: "active",
        },
      });

      return { success: true, handoffId, branchName: resolvedBranchName };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      console.error("[CodeVision] HandoffService.activateHandoff failed:", errorMessage);

      try {
        await this.supabase
          .from("handoff_packages")
          .update({ status: "failed", error_message: errorMessage })
          .eq("id", handoffId);
      } catch (updateErr) {
        console.error("[CodeVision] Failed to update status to failed:", updateErr);
      }

      this.emitActivationFailed(handoffId, errorMessage);
      return { success: false, handoffId, branchName: null, error: errorMessage };
    }
  }

  async getHandoffVersion(handoffId: string): Promise<number> {
    if (!this.supabase) return 1;
    const { data, error } = await this.supabase
      .from("handoff_packages")
      .select("sequence")
      .eq("id", handoffId)
      .single();
    if (error || !data) return 1;
    return ((data as Record<string, unknown>)["sequence"] as number) ?? 1;
  }

  private emitActivationFailed(packageId: string, error: string): void {
    this.bridge?.postMessage({
      type: "HANDOFF_ACTIVATION_FAILED",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      packageId,
      error,
    });
  }
}

import * as vscode from "vscode";
import type { HostToWebviewMessage, WebviewToHostMessage } from "../types/rpc.js";
import { isWebviewToHostMessage } from "../types/rpc.js";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { GitService } from "../types/engine.js";
import type { AIRouter } from "../types/engine.js";
import { parseGitStewardOutput } from "../engine/personas/GitStewardPersona.js";

export class WebviewBridge {
  private supabase: SupabaseClient | null = null;
  private engineerId: string | null = null;
  private engineerName: string | null = null;
  private orgId: string | null = null;
  private gitService: GitService | null = null;
  private aiRouter: AIRouter | null = null;

  constructor(private readonly webview: vscode.Webview) {}

  setGitService(gs: GitService | null): void {
    this.gitService = gs;
  }

  setAiRouter(ar: AIRouter | null): void {
    this.aiRouter = ar;
  }

  setSupabaseClient(client: SupabaseClient): void {
    this.supabase = client;
  }

  setEngineerContext(engineerId: string, engineerName: string, orgId: string): void {
    this.engineerId = engineerId;
    this.engineerName = engineerName;
    this.orgId = orgId;
  }

  getEngineerName(): string | null {
    return this.engineerName;
  }

  postMessage(msg: HostToWebviewMessage): void {
    void this.webview.postMessage(msg);
  }

  onMessage(handler: (msg: WebviewToHostMessage) => void): vscode.Disposable {
    return this.webview.onDidReceiveMessage(async (raw: unknown) => {
      if (!isWebviewToHostMessage(raw)) {
        console.warn("[CodeVision] WebviewBridge: received unknown message type", raw);
        return;
      }

      if (raw.type === "SOFT_CLAIM_FEATURE") {
        await this.handleSoftClaim(raw.featureId, raw.action);
        return;
      }

      if (raw.type === "RESOLVE_REBASE") {
        await this.handleResolveRebase(raw.featureId);
        return;
      }

      if (raw.type === "APPLY_REBASE") {
        await this.handleApplyRebase(raw.featureId);
        return;
      }

      handler(raw);
    });
  }

  private async handleResolveRebase(featureId: string): Promise<void> {
    if (!this.gitService || !this.aiRouter) {
      this.postMessage({
        type: "REBASE_PROPOSAL",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        featureId,
        proposal: { summary: "Git Steward not available.", conflictingCommits: [], proposedSteps: [] },
      });
      return;
    }
    try {
      const report = await this.gitService.checkDivergence(featureId);
      const prompt = `Analyse upstream divergence for feature ${featureId}. hasDivergence: ${report.hasDivergence}. Diverged files: ${report.divergedFiles.join(", ") || "none"}. Propose clear rebase steps.`;
      const root = (vscode.workspace.workspaceFolders?.[0]?.uri.fsPath) ?? "";
      const response = await this.aiRouter.call("git_steward", prompt, {
        workspaceRoot: root,
        relevantFiles: report.divergedFiles,
      });
      const proposal = parseGitStewardOutput(response.content);
      this.postMessage({
        type: "REBASE_PROPOSAL",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        featureId,
        proposal,
      });
    } catch (err) {
      this.postMessage({
        type: "REBASE_PROPOSAL",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        featureId,
        proposal: {
          summary: err instanceof Error ? err.message : String(err),
          conflictingCommits: [],
          proposedSteps: [],
        },
      });
    }
  }

  private async handleApplyRebase(featureId: string): Promise<void> {
    if (!this.gitService) {
      this.postMessage({
        type: "BRANCH_STATUS_UPDATE",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        branchStatus: { isReconciling: false, isDiverged: true },
        error: "Git service not available.",
      });
      return;
    }
    try {
      await this.gitService.applyRebase(featureId);
      await this.gitService.writeDecisionLog(featureId, "Rebase applied.");
      const report = await this.gitService.checkDivergence(featureId);
      this.postMessage({
        type: "BRANCH_STATUS_UPDATE",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        branchStatus: { isReconciling: false, isDiverged: report.hasDivergence },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.postMessage({
        type: "BRANCH_STATUS_UPDATE",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        branchStatus: { isReconciling: false, isDiverged: true },
        error: message,
      });
    }
  }

  private async handleSoftClaim(featureId: string, action: "claim" | "clear"): Promise<void> {
    if (!this.supabase || !this.engineerId || !this.orgId) {
      this.postMessage({
        type: "SOFT_CLAIM_CONFIRMED",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        featureId,
        success: false,
        error: "Not authenticated",
      });
      return;
    }

    try {
      if (action === "claim") {
        const { error } = await this.supabase
          .from("feature_claims")
          .insert({
            org_id: this.orgId,
            feature_id: featureId,
            engineer_id: this.engineerId,
            engineer_name: this.engineerName ?? "Unknown",
            status: "active",
          });

        if (error && error.code !== "23505") {
          throw error;
        }
      } else {
        const { error } = await this.supabase
          .from("feature_claims")
          .update({ status: "cleared" })
          .eq("feature_id", featureId)
          .eq("engineer_id", this.engineerId);

        if (error) throw error;
      }

      this.postMessage({
        type: "SOFT_CLAIM_CONFIRMED",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        featureId,
        success: true,
      });
    } catch (err) {
      this.postMessage({
        type: "SOFT_CLAIM_CONFIRMED",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        featureId,
        success: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

export { createClient };

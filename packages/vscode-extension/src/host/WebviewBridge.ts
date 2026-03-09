import * as vscode from "vscode";
import type { AISummaryItem, FeatureListRow, HostToWebviewMessage, ReconciliationDiffPayload, WebviewToHostMessage } from "../types/rpc.js";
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
  private selectActiveFeatureHandler: ((featureSessionId: string) => void | Promise<void>) | null = null;

  constructor(private readonly webview: vscode.Webview) {}

  setSelectActiveFeatureHandler(handler: (featureSessionId: string) => void | Promise<void>): void {
    this.selectActiveFeatureHandler = handler;
  }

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

  getEngineerId(): string | null {
    return this.engineerId;
  }

  getOrgId(): string | null {
    return this.orgId;
  }

  postMessage(msg: HostToWebviewMessage): void {
    void this.webview.postMessage(msg);
  }


  sendFeatureListUpdate(rows: FeatureListRow[]): void {
    this.postMessage({
      type: "FEATURE_LIST_UPDATE",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      rows,
    });
  }

  onMessage(handler: (msg: WebviewToHostMessage) => void): vscode.Disposable {
    return this.webview.onDidReceiveMessage(async (raw: unknown) => {
      if (!isWebviewToHostMessage(raw)) {
        console.warn("[CodeVision] WebviewBridge: received unknown message type", raw);
        return;
      }

      if (raw.type === "SELECT_ACTIVE_FEATURE") {
        await this.selectActiveFeatureHandler?.(raw.featureSessionId);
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

      if (raw.type === "GET_RECONCILIATION_DIFF") {
        await this.handleGetReconciliationDiff(raw.reconciliationEventId);
        return;
      }

      if (raw.type === "DELETE_TASK") {
        await this.handleDeleteTask(raw.taskId);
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

  private sendReconciliationDiffUpdate(payload: ReconciliationDiffPayload | null, error?: string): void {
    this.postMessage({
      type: "RECONCILIATION_DIFF_UPDATE",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      payload: payload ?? {
        reconciliationEventId: "",
        oldVersion: "",
        newVersion: "",
        oldMarkdown: "",
        newMarkdown: "",
        aiSummary: null,
      },
      ...(error !== undefined ? { error } : {}),
    });
  }

  private async handleGetReconciliationDiff(reconciliationEventId: string): Promise<void> {
    try {
      if (!this.supabase || !this.aiRouter) {
        this.sendReconciliationDiffUpdate(null, "Not authenticated");
        return;
      }
      const trimmed = reconciliationEventId?.trim() ?? "";
      if (!trimmed) {
        this.sendReconciliationDiffUpdate(null, "Reconciliation event ID is required");
        return;
      }

      const { data: eventRow, error: eventError } = await this.supabase
        .from("reconciliation_events")
        .select("handoff_package_id, triggering_handoff_id, ai_summary_json")
        .eq("id", trimmed)
        .single();

      if (eventError || !eventRow) {
        this.sendReconciliationDiffUpdate(null, eventError?.message ?? "Reconciliation event not found");
        return;
      }

      const oldHandoffId = (eventRow as { handoff_package_id: string }).handoff_package_id;
      const newHandoffId = (eventRow as { triggering_handoff_id: string | null }).triggering_handoff_id;
      const aiSummaryJson = (eventRow as { ai_summary_json: AISummaryItem[] | null }).ai_summary_json;

      if (!newHandoffId) {
        this.sendReconciliationDiffUpdate(null, "No new handoff for this reconciliation event");
        return;
      }

      const { data: oldPkg } = await this.supabase
        .from("handoff_packages")
        .select("normalized_prd_markdown, version, sequence, prds(version)")
        .eq("id", oldHandoffId)
        .single();

      const { data: newPkg } = await this.supabase
        .from("handoff_packages")
        .select("normalized_prd_markdown, version, sequence, prds(version)")
        .eq("id", newHandoffId)
        .single();

      if (!oldPkg || !newPkg) {
        this.sendReconciliationDiffUpdate(null, "Could not load handoff packages");
        return;
      }

      const oldMarkdown = ((oldPkg as Record<string, unknown>).normalized_prd_markdown as string) ?? "";
      const newMarkdown = ((newPkg as Record<string, unknown>).normalized_prd_markdown as string) ?? "";
      const oldPrdVersion = ((oldPkg as Record<string, unknown>).prds as Record<string, unknown>)?.version;
      const newPrdVersion = ((newPkg as Record<string, unknown>).prds as Record<string, unknown>)?.version;
      const stripV = (s: string) => (s.startsWith("v") ? s.slice(1) : s);
      const stripH = (s: string) => (s.startsWith("H") ? s.slice(1) : s);
      const oldVersion =
        oldPrdVersion != null
          ? `v${stripV(String(oldPrdVersion))}`
          : `v${stripV(String((oldPkg as Record<string, unknown>).version ?? "?"))}`;
      const newSeq = (newPkg as Record<string, unknown>).sequence;
      const normalizedNewSeq = stripH(String(newSeq ?? "?"));
      const newVersion =
        newPrdVersion != null
          ? `v${stripV(String(newPrdVersion))}-H${normalizedNewSeq}`
          : `v${stripV(String((newPkg as Record<string, unknown>).version ?? "?"))}-H${normalizedNewSeq}`;

      let aiSummary: AISummaryItem[] | null = aiSummaryJson;

      if (aiSummary == null) {
        const prompt = `Summarise the key changes between these two PRD markdown versions. Return a JSON array of objects, each with "impact" (one of "high", "medium", "low") and "description" (short string). Example: [{"impact":"high","description":"Scope narrowed: payment methods reduced to card only."}]. Old version:\n\n${oldMarkdown.slice(0, 8000)}\n\nNew version:\n\n${newMarkdown.slice(0, 8000)}`;
        const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";
        const timeoutMs = 8000;
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const response = await this.aiRouter.call("planner", prompt, {
            workspaceRoot: root,
            signal: controller.signal,
          });
          const text = (response as { content?: string }).content ?? "";
          const parsed = JSON.parse(text) as AISummaryItem[];
          if (Array.isArray(parsed) && parsed.every((x) => x && typeof x.impact === "string" && typeof x.description === "string")) {
            aiSummary = parsed;
            await this.supabase
              .from("reconciliation_events")
              .update({ ai_summary_json: aiSummary })
              .eq("id", trimmed);
          }
        } catch {
          aiSummary = null;
        } finally {
          clearTimeout(timeoutId);
        }
      }

      this.sendReconciliationDiffUpdate({
        reconciliationEventId: trimmed,
        oldVersion,
        newVersion,
        oldMarkdown,
        newMarkdown,
        aiSummary,
      });
    } catch (err) {
      this.sendReconciliationDiffUpdate(null, err instanceof Error ? err.message : String(err));
    }
  }

  private async handleDeleteTask(taskId: string): Promise<void> {
    if (!this.supabase || !this.orgId || !this.engineerId) {
      this.postMessage({
        type: "TASK_DELETE_ERROR",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        taskId,
        error: "Not authenticated",
      });
      return;
    }

    try {
      const { data: member, error: memberError } = await this.supabase
        .from("team_members")
        .select("user_id")
        .eq("org_id", this.orgId)
        .eq("user_id", this.engineerId)
        .maybeSingle();

      if (memberError || !member) {
        this.postMessage({
          type: "TASK_DELETE_ERROR",
          requestId: crypto.randomUUID(),
          timestamp: Date.now(),
          taskId,
          error: "Not a member of this organisation",
        });
        return;
      }

      const { data: taskRow, error: taskErr } = await this.supabase
        .from("tasks")
        .select("spec_id")
        .eq("id", taskId)
        .maybeSingle();

      if (taskErr || !taskRow) {
        this.postMessage({
          type: "TASK_DELETE_ERROR",
          requestId: crypto.randomUUID(),
          timestamp: Date.now(),
          taskId,
          error: "Task not found or access denied",
        });
        return;
      }

      const specId = (taskRow as { spec_id: string | null }).spec_id;
      if (!specId) {
        this.postMessage({
          type: "TASK_DELETE_ERROR",
          requestId: crypto.randomUUID(),
          timestamp: Date.now(),
          taskId,
          error: "Task not found or access denied",
        });
        return;
      }

      const { data: specRow, error: specErr } = await this.supabase
        .from("specs")
        .select("erd_id")
        .eq("id", specId)
        .maybeSingle();

      if (specErr || !specRow) {
        this.postMessage({
          type: "TASK_DELETE_ERROR",
          requestId: crypto.randomUUID(),
          timestamp: Date.now(),
          taskId,
          error: "Task not found or access denied",
        });
        return;
      }

      const erdId = (specRow as { erd_id: string | null }).erd_id;
      if (!erdId) {
        this.postMessage({
          type: "TASK_DELETE_ERROR",
          requestId: crypto.randomUUID(),
          timestamp: Date.now(),
          taskId,
          error: "Task not found or access denied",
        });
        return;
      }

      const { data: erdRow, error: erdErr } = await this.supabase
        .from("erds")
        .select("handoff_id")
        .eq("id", erdId)
        .maybeSingle();

      if (erdErr || !erdRow) {
        this.postMessage({
          type: "TASK_DELETE_ERROR",
          requestId: crypto.randomUUID(),
          timestamp: Date.now(),
          taskId,
          error: "Task not found or access denied",
        });
        return;
      }

      const handoffId = (erdRow as { handoff_id: string | null }).handoff_id;
      if (!handoffId) {
        this.postMessage({
          type: "TASK_DELETE_ERROR",
          requestId: crypto.randomUUID(),
          timestamp: Date.now(),
          taskId,
          error: "Task not found or access denied",
        });
        return;
      }

      const { data: handoffRow, error: handoffErr } = await this.supabase
        .from("handoff_packages")
        .select("org_id")
        .eq("id", handoffId)
        .maybeSingle();

      if (handoffErr || !handoffRow) {
        this.postMessage({
          type: "TASK_DELETE_ERROR",
          requestId: crypto.randomUUID(),
          timestamp: Date.now(),
          taskId,
          error: "Task not found or access denied",
        });
        return;
      }

      const orgId = (handoffRow as { org_id: string }).org_id;
      if (orgId !== this.orgId) {
        this.postMessage({
          type: "TASK_DELETE_ERROR",
          requestId: crypto.randomUUID(),
          timestamp: Date.now(),
          taskId,
          error: "Task not found or access denied",
        });
        return;
      }

      const { error: deleteError } = await this.supabase
        .from("tasks")
        .delete()
        .eq("id", taskId);

      if (deleteError) {
        this.postMessage({
          type: "TASK_DELETE_ERROR",
          requestId: crypto.randomUUID(),
          timestamp: Date.now(),
          taskId,
          error: deleteError.message,
        });
        return;
      }

      this.postMessage({
        type: "TASK_DELETED",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        taskId,
      });
    } catch (err) {
      this.postMessage({
        type: "TASK_DELETE_ERROR",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        taskId,
        error: err instanceof Error ? err.message : String(err),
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

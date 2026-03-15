import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import * as vscode from "vscode";
import type { SecretStorageService } from "./SecretStorageService.js";
import type { WebviewBridge } from "./WebviewBridge.js";
import type { AuthService } from "./AuthService.js";
import type { HandoffService } from "../engine/HandoffService.js";
import type { SyncService } from "../engine/SyncService.js";
import type { GitService } from "../types/engine.js";
import type { WebActivityFeature, SoftClaim, FeatureListRow } from "../types/rpc.js";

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

export class RealtimeService {
  private supabase: SupabaseClient | null = null;
  private handoffService: HandoffService | null = null;
  private syncService: SyncService | null = null;
  private gitService: GitService | null = null;
  private projectId: string = "";

  constructor(
    private readonly secretStorage: SecretStorageService,
    private bridge: WebviewBridge,
  ) {}

  setBridge(bridge: WebviewBridge): void {
    this.bridge = bridge;
  }

  setHandoffService(hs: HandoffService): void {
    this.handoffService = hs;
  }

  setSyncService(ss: SyncService): void {
    this.syncService = ss;
  }

  setGitService(gs: GitService | null): void {
    this.gitService = gs;
  }

  async readEngineerSessionState(engineerId: string, orgId: string): Promise<string | null> {
    if (!this.supabase) return null;
    const { data, error } = await this.supabase
      .from("engineer_session_state")
      .select("active_feature_session_id")
      .eq("engineer_id", engineerId)
      .eq("org_id", orgId)
      .single();
    if (error || !data) return null;
    const id = (data as { active_feature_session_id?: string | null }).active_feature_session_id;
    return id ?? null;
  }

  upsertEngineerSessionState(engineerId: string, orgId: string, featureSessionId: string): void {
    if (!this.supabase) return;
    this.supabase
      .from("engineer_session_state")
      .upsert(
        {
          org_id: orgId,
          engineer_id: engineerId,
          active_feature_session_id: featureSessionId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "org_id,engineer_id" },
      )
      .then(({ error }) => {
        if (error) console.error("[CodeVision] RealtimeService: upsertEngineerSessionState error:", error);
      });
  }

  /**
   * Sessions are mapped to handoff aggregates via explicit handoff_id key. Sessions without a handoff_id use a default aggregate.
   */
  async fetchFeatureList(projectId: string): Promise<FeatureListRow[]> {
    if (!this.supabase || !projectId) return [];
    try {
      const { data: sessionsRaw, error: sessionsError } = await this.supabase
        .from("feature_sessions")
        .select("id, current_stage, handoff_id, created_at")
        .eq("project_id", projectId);

      if (sessionsError || !sessionsRaw || sessionsRaw.length === 0) return [];

      const sessions = sessionsRaw as { id: string; current_stage: string; handoff_id?: string | null; created_at?: string }[];

      // Build per-handoff aggregates (title, branch, task counts, reconciliation). Fetch handoffs
      // for this project to support deterministic mapping; include created_at for stable sort.
      const { data: handoffsRaw } = await this.supabase
        .from("handoff_packages")
        .select("id, chronicle_id, branch_name, created_at")
        .eq("project_id", projectId)
        .in("status", ["active", "activating", "reconciling"]);
      const handoffs = (handoffsRaw ?? []) as { id: string; chronicle_id: string; branch_name?: string; created_at?: string }[];

      const chronicleIds = [...new Set(handoffs.map((h) => h.chronicle_id).filter(Boolean))];
      let chronicleTitles: Map<string, string> = new Map();
      if (chronicleIds.length > 0) {
        const { data: chronicles } = await this.supabase
          .from("chronicles")
          .select("id, title")
          .in("id", chronicleIds);
        if (chronicles) chronicleTitles = new Map(chronicles.map((c: { id: string; title: string }) => [c.id, c.title]));
      }

      const { data: taskRows } = await this.supabase
        .from("tasks")
        .select("spec_id, status")
        .eq("project_id", projectId);
      const specIds = taskRows ? [...new Set((taskRows as { spec_id: string }[]).map((t) => t.spec_id))] : [];
      let specToHandoff: Map<string, string> = new Map();
      if (specIds.length > 0) {
        const { data: specs } = await this.supabase.from("specs").select("id, erd_id").in("id", specIds);
        if (specs && specs.length > 0) {
          const erdIds = [...new Set((specs as { erd_id: string }[]).map((s) => s.erd_id))];
          const { data: erds } = await this.supabase.from("erds").select("id, handoff_id").in("id", erdIds);
          const erdToHandoff = new Map<string, string>();
          for (const e of (erds ?? []) as { id: string; handoff_id: string | null }[]) {
            if (e.handoff_id) erdToHandoff.set(e.id, e.handoff_id);
          }
          for (const sp of specs as { id: string; erd_id: string }[]) {
            const hid = erdToHandoff.get(sp.erd_id);
            if (hid) specToHandoff.set(sp.id, hid);
          }
        }
      }

      const handoffIdsForTasks = new Set(handoffs.map((h) => h.id));
      const tasksByHandoff = new Map<string, { done: number; total: number }>();
      const completedStatuses = new Set(["done", "completed"]);
      for (const t of taskRows ?? []) {
        const specId = (t as { spec_id: string }).spec_id;
        const handoffId = specToHandoff.get(specId);
        if (!handoffId || !handoffIdsForTasks.has(handoffId)) continue;
        const cur = tasksByHandoff.get(handoffId) ?? { done: 0, total: 0 };
        cur.total += 1;
        if (completedStatuses.has((t as { status: string }).status)) cur.done += 1;
        tasksByHandoff.set(handoffId, cur);
      }

      const handoffIdsForRecon = handoffs.map((h) => h.id);
      const reconHandoffIds = new Set<string>();
      if (handoffIdsForRecon.length > 0) {
        const { data: reconEvents } = await this.supabase
          .from("reconciliation_events")
          .select("handoff_package_id")
          .in("handoff_package_id", handoffIdsForRecon)
          .in("status", ["pending"]);
        for (const r of reconEvents ?? []) {
          reconHandoffIds.add((r as { handoff_package_id: string }).handoff_package_id);
        }
      }

      const sortKey = (row: { created_at?: string; id: string }) => row.created_at ?? row.id;
      const sortedSessions = [...sessions].sort((a, b) =>
        String(sortKey(a)).localeCompare(String(sortKey(b)), undefined, { numeric: true }),
      );

      let divergenceResult = { hasDivergence: false };
      let currentBranch = "";
      if (this.gitService) {
        try {
          divergenceResult = await this.gitService.detectDivergence();
        } catch {
          divergenceResult = { hasDivergence: false };
        }
        try {
          currentBranch = await this.gitService.getCurrentBranch();
        } catch {
          currentBranch = "";
        }
      }

      const handoffAggregates: Array<{ featureName: string; branchName: string; tasksDone: number; tasksTotal: number; hasReconciliationPending: boolean }> = handoffs.map((h) => ({
        featureName: chronicleTitles.get(h.chronicle_id) ?? "Feature",
        branchName: h.branch_name ?? "",
        tasksDone: tasksByHandoff.get(h.id)?.done ?? 0,
        tasksTotal: tasksByHandoff.get(h.id)?.total ?? 0,
        hasReconciliationPending: reconHandoffIds.has(h.id),
      }));

      const claimedHandoffIndex = new Map<string, number>();
      handoffs.forEach((h, i) => {
        claimedHandoffIndex.set(h.id, i);
      });
      const defaultAgg = { featureName: "Feature", branchName: "", tasksDone: 0, tasksTotal: 0, hasReconciliationPending: false };

      return sortedSessions.map((s) => {
        const handoffId = s.handoff_id ?? null;
        const agg =
          handoffId != null
            ? (claimedHandoffIndex.has(handoffId) ? handoffAggregates[claimedHandoffIndex.get(handoffId)!]! : defaultAgg)
            : defaultAgg;
        return {
          featureSessionId: s.id,
          handoffId: handoffId,
          featureName: agg.featureName,
          currentStage: s.current_stage,
          tasksDone: agg.tasksDone,
          tasksTotal: agg.tasksTotal,
          branchName: agg.branchName,
          hasReconciliationPending: agg.hasReconciliationPending,
          hasDivergence: divergenceResult.hasDivergence && agg.branchName !== "" && agg.branchName === currentBranch,
        };
      });
    } catch (err) {
      console.error("[CodeVision] RealtimeService: fetchFeatureList error:", err);
      return [];
    }
  }

  /** T22: push feature list to webview for sidebar. */
  private _pushFeatureListUpdate(): void {
    if (!this.projectId) return;
    this.fetchFeatureList(this.projectId)
      .then((rows) => this.bridge.sendFeatureListUpdate(rows))
      .catch((err) => console.error("[CodeVision] RealtimeService: _pushFeatureListUpdate error:", err));
  }

  /**
   * Starts Realtime subscriptions. Pass `userId` to also subscribe to the
   * session revocation channel. Pass `authService` to handle sign-out when
   * a revocation event is received. Pass `projectId` to scope the
   * handoff_packages subscription to the active project.
   */
  async start(userId?: string, authService?: AuthService, projectId?: string): Promise<void> {
    if (projectId) {
      this.projectId = projectId;
    }
    const token = await this.secretStorage.getSupabaseToken();
    if (!token) {
      console.log("[CodeVision] RealtimeService: no Supabase auth token found, skipping realtime setup.");
      return;
    }

    const { url, anonKey } = getSupabaseConfig();
    if (!url || !anonKey) {
      console.log("[CodeVision] RealtimeService: Supabase URL/anonKey not configured, skipping realtime setup.");
      return;
    }

    this.supabase = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    const handoffFilter = this.projectId
      ? { event: "*" as const, schema: "public", table: "handoff_packages", filter: `project_id=eq.${this.projectId}` }
      : { event: "*" as const, schema: "public", table: "handoff_packages" };

    this.supabase
      .channel("handoff_packages_changes")
      .on("postgres_changes", handoffFilter, async () => {
        console.log("[CodeVision] RealtimeService: handoff_packages change");
        try {
          const packages = this.handoffService
            ? await this.handoffService.getQueuedHandoffs()
            : [];
          this.bridge.postMessage({
            type: "HANDOFF_QUEUE_UPDATE",
            requestId: crypto.randomUUID(),
            timestamp: Date.now(),
            packages,
          });
          void this._pushFeatureListUpdate();
        } catch (err) {
          console.error("[CodeVision] RealtimeService: failed to fetch queued handoffs:", err);
          this.bridge.postMessage({
            type: "HANDOFF_QUEUE_UPDATE",
            requestId: crypto.randomUUID(),
            timestamp: Date.now(),
            packages: [],
          });
        }
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          this.syncService?.setOffline(false);
          void this.syncService?.reconcile();
          void this._pushFeatureListUpdate();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          this.syncService?.setOffline(true);
        }
      });

    this.supabase
      .channel("tasks_changes")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tasks" },
        () => {
          void this._pushFeatureListUpdate();
        },
      )
      .subscribe();

    this.supabase
      .channel("reconciliation_events_changes")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "reconciliation_events" },
        (payload) => {
          const row = payload.new as {
            id: string;
            handoff_package_id: string;
            triggering_handoff_id: string | null;
            affected_task_ids: string[] | null;
            status: string;
          };
          if (row.status === "pending") {
            this.bridge.postMessage({
              type: "RECONCILIATION_REQUIRED",
              requestId: crypto.randomUUID(),
              timestamp: Date.now(),
              handoffId: row.handoff_package_id,
              reconciliationEventId: row.id,
              affectedTaskIds: row.affected_task_ids ?? [],
              reason: "A new handoff version requires reconciliation of in-progress tasks.",
            });
          }
          void this._pushFeatureListUpdate();
        },
      )
      .subscribe();

    if (userId) {
      this.supabase
        .channel(`session_revocations:${userId}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "session_revocations",
            filter: `user_id=eq.${userId}`,
          },
          async () => {
            console.log("[CodeVision] RealtimeService: session revocation received for user", userId);

            // Notify the Webview so it can clear its state.
            this.bridge.postMessage({
              type: "AUTH_REVOKED",
              requestId: crypto.randomUUID(),
              timestamp: Date.now(),
              reason: "Session was revoked by an administrator.",
            });

            // Sign out and prompt the user to re-authenticate.
            if (authService) {
              await authService.signOut();
            }

            const selection = await vscode.window.showWarningMessage(
              "Your CodeVision session was revoked. Please sign in again.",
              "Sign In",
            );
            if (selection === "Sign In") {
              void vscode.commands.executeCommand("codevision.signIn");
            }
          },
        )
        .subscribe();

      console.log("[CodeVision] RealtimeService: subscribed to session_revocations channel for user", userId);
    }

    console.log("[CodeVision] RealtimeService: subscribed to handoff_packages and tasks channels.");

    if (this.projectId) {
      const webActivityHandler = async () => {
        try {
          const features = await this.buildWebActivityFeatures(this.projectId);
          this.bridge.postMessage({
            type: "WEB_ACTIVITY_UPDATE",
            requestId: crypto.randomUUID(),
            timestamp: Date.now(),
            projectId: this.projectId,
            features,
          });
        } catch (err) {
          console.error("[CodeVision] RealtimeService: failed to build web activity features:", err);
        }
      };

      this.supabase
        .channel(`realtime:project:${this.projectId}:web_activity`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "chronicles", filter: `project_id=eq.${this.projectId}` },
          () => { void webActivityHandler(); },
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "prds", filter: `project_id=eq.${this.projectId}` },
          () => { void webActivityHandler(); },
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "handoff_packages", filter: `project_id=eq.${this.projectId}` },
          () => { void webActivityHandler(); },
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "feature_claims" },
          () => { void webActivityHandler(); },
        )
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "erds", filter: `project_id=eq.${this.projectId}` },
          (payload) => {
            const row = payload.new as { id?: string; status?: string };
            if (row?.id && (row?.status === "draft" || row?.status === "approved")) {
              this.bridge.postMessage({
                type: "ERD_STATUS_UPDATE",
                requestId: crypto.randomUUID(),
                timestamp: Date.now(),
                erdId: row.id,
                status: row.status as "draft" | "approved",
              });
            }
          },
        )
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "specs", filter: `project_id=eq.${this.projectId}` },
          (payload) => {
            const row = payload.new as { id?: string; status?: string };
            if (row?.id && row?.status) {
              this.bridge.postMessage({
                type: "SPEC_STATUS_UPDATE",
                requestId: crypto.randomUUID(),
                timestamp: Date.now(),
                specId: row.id,
                status: row.status as "draft" | "approved",
              });
            }
          },
        )
        .subscribe();

      console.log("[CodeVision] RealtimeService: subscribed to web_activity channel for project", this.projectId);

      void webActivityHandler();
    }
  }

  private async buildWebActivityFeatures(projectId: string): Promise<WebActivityFeature[]> {
    if (!this.supabase || !projectId) return [];

    const { data: chronicles } = await this.supabase
      .from("chronicles")
      .select("id, title, status, project_id")
      .eq("project_id", projectId);

    if (!chronicles || chronicles.length === 0) return [];

    const { data: prds } = await this.supabase
      .from("prds")
      .select("id, chronicle_id, status")
      .eq("project_id", projectId);

    const { data: handoffs } = await this.supabase
      .from("handoff_packages")
      .select("id, chronicle_id, status")
      .eq("project_id", projectId);

    const chronicleIds = chronicles.map((c: { id: string }) => c.id);
    const { data: claims } = await this.supabase
      .from("feature_claims")
      .select("feature_id, engineer_id, engineer_name, status")
      .in("feature_id", chronicleIds)
      .eq("status", "active");

    const prdMap = new Map<string, { status: string }>();
    for (const prd of (prds ?? [])) {
      if (prd.chronicle_id) {
        prdMap.set(prd.chronicle_id, { status: prd.status });
      }
    }

    const handoffMap = new Map<string, { status: string }>();
    for (const h of (handoffs ?? [])) {
      if (h.chronicle_id) {
        handoffMap.set(h.chronicle_id, { status: h.status });
      }
    }

    const claimsMap = new Map<string, SoftClaim[]>();
    for (const claim of (claims ?? [])) {
      const list = claimsMap.get(claim.feature_id) ?? [];
      list.push({
        engineerId: claim.engineer_id,
        engineerName: claim.engineer_name,
        status: claim.status as "active" | "cleared",
      });
      claimsMap.set(claim.feature_id, list);
    }

    return chronicles.map((chronicle: { id: string; title: string; status: string }) => {
      const prd = prdMap.get(chronicle.id);
      const handoff = handoffMap.get(chronicle.id);
      const softClaims = claimsMap.get(chronicle.id) ?? [];

      let status: WebActivityFeature["status"] = "Drafting";

      if (handoff) {
        const hs = handoff.status;
        if (hs === "queued") {
          status = "Handoff Queued";
        } else if (hs === "active" || hs === "activating" || hs === "reconciling") {
          status = "Activated";
        }
      } else if (chronicle.status === "syncing") {
        status = "Syncing to Google Docs";
      } else if (chronicle.status === "returned") {
        status = "Returned";
      } else if (chronicle.status === "approved") {
        if (prd?.status === "syncing") {
          status = "Syncing to Google Docs";
        } else if (prd?.status === "returned") {
          status = "Returned";
        } else if (prd?.status === "approved") {
          status = "Approved";
        } else if (prd?.status === "review") {
          status = "Awaiting Review";
        } else if (prd?.status === "draft") {
          status = "Awaiting Review";
        } else {
          status = "Approved";
        }
      } else if (chronicle.status === "review") {
        status = "Awaiting Review";
      } else if (chronicle.status === "draft") {
        status = "Drafting";
      } else {
        status = "Drafting";
      }

      return {
        chronicleId: chronicle.id,
        chronicleTitle: chronicle.title,
        status,
        softClaims,
      };
    });
  }

  dispose(): void {
    this.syncService?.setOffline(true);
    if (this.supabase) {
      void this.supabase.removeAllChannels();
      this.supabase = null;
      console.log("[CodeVision] RealtimeService: disposed all channels.");
    }
  }
}

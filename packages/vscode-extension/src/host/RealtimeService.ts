import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import * as vscode from "vscode";
import type { SecretStorageService } from "./SecretStorageService.js";
import type { WebviewBridge } from "./WebviewBridge.js";
import type { AuthService } from "./AuthService.js";
import type { HandoffService } from "../engine/HandoffService.js";
import type { SyncService } from "../engine/SyncService.js";
import type { WebActivityFeature, SoftClaim } from "../types/rpc.js";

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
      .on("postgres_changes", handoffFilter, async (payload) => {
        console.log("[CodeVision] RealtimeService: handoff_packages change", payload);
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
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          this.syncService?.setOffline(true);
        }
      });

    this.supabase
      .channel("tasks_changes")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tasks" },
        (payload) => {
          console.log("[CodeVision] RealtimeService: tasks change", payload);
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
      } else if (chronicle.status === "approved") {
        if (prd?.status === "approved") {
          status = "Approved";
        } else if (prd?.status === "review" || prd?.status === "approving_pending_export") {
          status = "Approving/Syncing";
        } else if (prd?.status === "draft") {
          status = "Awaiting Review";
        } else {
          status = "Approved";
        }
      } else if (chronicle.status === "review" || chronicle.status === "approving_pending_export") {
        status = "Approving/Syncing";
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

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import * as vscode from "vscode";
import type { SecretStorageService } from "./SecretStorageService.js";
import type { WebviewBridge } from "./WebviewBridge.js";
import type { AuthService } from "./AuthService.js";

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

  constructor(
    private readonly secretStorage: SecretStorageService,
    private bridge: WebviewBridge,
  ) {}

  setBridge(bridge: WebviewBridge): void {
    this.bridge = bridge;
  }

  /**
   * Starts Realtime subscriptions. Pass `userId` to also subscribe to the
   * session revocation channel. Pass `authService` to handle sign-out when
   * a revocation event is received.
   */
  async start(userId?: string, authService?: AuthService): Promise<void> {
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

    this.supabase
      .channel("handoff_packages_changes")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "handoff_packages" },
        (payload) => {
          console.log("[CodeVision] RealtimeService: handoff_packages change", payload);
          this.bridge.postMessage({
            type: "HANDOFF_QUEUE_UPDATE",
            requestId: crypto.randomUUID(),
            timestamp: Date.now(),
            packages: [],
          });
        },
      )
      .subscribe();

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
  }

  dispose(): void {
    if (this.supabase) {
      void this.supabase.removeAllChannels();
      this.supabase = null;
      console.log("[CodeVision] RealtimeService: disposed all channels.");
    }
  }
}

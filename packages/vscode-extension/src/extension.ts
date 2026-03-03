import * as vscode from "vscode";
import { SecretStorageService } from "./host/SecretStorageService.js";
import { AuthService } from "./host/AuthService.js";
import { DashboardPanel, MissionDashboardViewProvider } from "./host/DashboardPanel.js";
import type { BridgeSetupCallback } from "./host/DashboardPanel.js";
import { RealtimeService } from "./host/RealtimeService.js";
import { Engine } from "./engine/index.js";
import { isCVWorkspace } from "./utils/workspace.js";
import type { DashboardState } from "./types/rpc.js";
import type { PolicyProfile } from "./types/engine.js";

let realtimeService: RealtimeService | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  console.log("[CodeVision] Activating extension...");

  const secretStorage = new SecretStorageService(context.secrets);
  const authService = new AuthService(secretStorage);

  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";
  const initialized = workspaceRoot ? await isCVWorkspace(workspaceRoot) : false;

  const initialState: DashboardState = {
    initialized,
    activeHandoffId: null,
    taskListSummary: [],
  };

  const engine = new Engine();

  // Called for every new panel or activity-bar view. Registers message
  // handlers on the fresh bridge and updates the realtime push target so
  // host-pushed events always reach the currently visible surface.
  const setupBridge: BridgeSetupCallback = (bridge) => {
    const msgDisposable = bridge.onMessage(async (msg) => {
      switch (msg.type) {
        case "ACTIVATE_HANDOFF": {
          console.log(`[CodeVision] ACTIVATE_HANDOFF: ${msg.handoffId}`);
          try {
            await engine.handoffService.activateHandoff(msg.handoffId);
          } catch (err) {
            console.error("[CodeVision] activateHandoff error:", err);
          }
          break;
        }
        case "CONFIRM_RECONCILIATION": {
          console.log(`[CodeVision] CONFIRM_RECONCILIATION: ${msg.handoffId}`);
          try {
            const profile: PolicyProfile =
              (vscode.workspace.getConfiguration("codevision").get<string>("policyProfile") as PolicyProfile | undefined)
              ?? "balanced";
            const divergence = await engine.gitService.detectDivergence();
            const state: DashboardState = {
              initialized,
              activeHandoffId: msg.handoffId,
              taskListSummary: [],
              branchStatus: {
                isReconciling: true,
                isDiverged: divergence.hasDivergence,
              },
              activeHandoffStatus: "reconciling",
            };
            const blocked = engine.policyEngine.isHardBlocked(state, profile);
            if (blocked) {
              console.warn("[CodeVision] Reconciliation is hard-blocked by policy.");
            }
          } catch (err) {
            console.error("[CodeVision] confirmReconciliation error:", err);
          }
          break;
        }
        case "SYNC_HANDOFFS": {
          console.log("[CodeVision] SYNC_HANDOFFS");
          try {
            const packages = await engine.handoffService.getQueuedHandoffs();
            bridge.postMessage({
              type: "HANDOFF_QUEUE_UPDATE",
              requestId: crypto.randomUUID(),
              timestamp: Date.now(),
              packages,
            });
          } catch (err) {
            console.error("[CodeVision] syncHandoffs error:", err);
          }
          break;
        }
        case "REQUEST_SIGN_IN": {
          console.log("[CodeVision] REQUEST_SIGN_IN from webview");
          await authService.signIn();
          break;
        }
      }
    });

    // Redirect realtime push notifications to the newly active bridge.
    realtimeService?.setBridge(bridge);

    return [msgDisposable];
  };

  const dashboardPanel = DashboardPanel.createOrShow(context, engine, initialState, setupBridge);

  realtimeService = new RealtimeService(secretStorage, dashboardPanel.bridge);

  // Gate Realtime on authentication. If the user is not signed in, prompt
  // them to use the codevision.signIn command instead of starting the service.
  const authenticated = await authService.isAuthenticated();
  if (authenticated) {
    // Retrieve the user ID to scope the session revocation channel.
    const token = await authService.getValidToken();
    let userId: string | undefined;
    if (token) {
      const { url, anonKey } = (() => {
        const cfg = vscode.workspace.getConfiguration("codevision");
        return { url: cfg.get<string>("supabaseUrl") ?? "", anonKey: cfg.get<string>("supabaseAnonKey") ?? "" };
      })();
      if (url && anonKey) {
        const { createClient } = await import("@supabase/supabase-js");
        const tempClient = createClient(url, anonKey, {
          global: { headers: { Authorization: `Bearer ${token}` } },
        });
        const { data } = await tempClient.auth.getUser();
        userId = data.user?.id;
      }
    }
    void realtimeService.start(userId, authService);
  } else {
    void vscode.window.showInformationMessage(
      "Sign in to CodeVision to enable real-time collaboration features.",
      "Sign In",
    ).then((selection) => {
      if (selection === "Sign In") {
        void authService.signIn();
      }
    });
  }

  // Register the activity-bar WebviewViewProvider so the contributed
  // codevision.missionDashboard view has a provider and can render.
  const viewProvider = new MissionDashboardViewProvider(context, initialState, setupBridge);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(MissionDashboardViewProvider.viewType, viewProvider),
  );

  const openDashboardCmd = vscode.commands.registerCommand("codevision.openDashboard", () => {
    DashboardPanel.createOrShow(context, engine, initialState, setupBridge);
  });

  const syncHandoffsCmd = vscode.commands.registerCommand("codevision.syncHandoffs", async () => {
    console.log("[CodeVision] Manual sync triggered.");
    const packages = await engine.handoffService.getQueuedHandoffs();
    DashboardPanel.currentPanel?.bridge.postMessage({
      type: "HANDOFF_QUEUE_UPDATE",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      packages,
    });
  });

  const signInCmd = vscode.commands.registerCommand("codevision.signIn", async () => {
    await authService.signIn();
  });

  const signOutCmd = vscode.commands.registerCommand("codevision.signOut", async () => {
    await authService.signOut();
    realtimeService?.dispose();
  });

  // URI handler for the OAuth callback deep link (`vscode://codevision/auth-callback`).
  // After the browser completes Google sign-in, Supabase redirects here so the
  // extension can store the session and start Realtime.
  const uriHandler = vscode.window.registerUriHandler({
    async handleUri(uri: vscode.Uri) {
      if (uri.path !== "/auth-callback") return;

      const userId = await authService.handleCallback(uri);
      if (!userId) return;

      // Restart Realtime with the newly authenticated user.
      realtimeService?.dispose();
      realtimeService = new RealtimeService(secretStorage, dashboardPanel.bridge);
      void realtimeService.start(userId, authService);
    },
  });

  context.subscriptions.push(openDashboardCmd, syncHandoffsCmd, signInCmd, signOutCmd, uriHandler);

  console.log("[CodeVision] Extension activated.");
}

export function deactivate(): void {
  realtimeService?.dispose();
  console.log("[CodeVision] Extension deactivated.");
}

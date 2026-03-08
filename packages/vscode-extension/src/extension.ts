import * as vscode from "vscode";
import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { SecretStorageService } from "./host/SecretStorageService.js";
import { AuthService } from "./host/AuthService.js";
import { DashboardPanel, MissionDashboardViewProvider } from "./host/DashboardPanel.js";
import type { BridgeSetupCallback } from "./host/DashboardPanel.js";
import { RealtimeService } from "./host/RealtimeService.js";
import { Engine } from "./engine/index.js";
import { isCVWorkspace } from "./utils/workspace.js";
import type { DashboardState, SyncConflictArtifact } from "./types/rpc.js";
import type { FeatureStage, PolicyProfile } from "./types/engine.js";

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

  // Retrieve auth token before constructing the engine so HandoffService
  // can initialize its Supabase client synchronously in the constructor.
  const initialAuthToken = await secretStorage.getSupabaseToken();
  const engine = new Engine(initialAuthToken ?? null, secretStorage, workspaceRoot);

  // Detect local-only mode: if no auth token or Supabase is misconfigured, mark offline.
  let isLocalOnly = !initialAuthToken;
  if (!isLocalOnly) {
    const cvCfgCheck = vscode.workspace.getConfiguration("codevision");
    const supabaseUrlCheck = cvCfgCheck.get<string>("supabaseUrl") ?? "";
    const supabaseAnonKeyCheck = cvCfgCheck.get<string>("supabaseAnonKey") ?? "";
    if (!supabaseUrlCheck || !supabaseAnonKeyCheck) {
      isLocalOnly = true;
    } else {
      try {
        const { createClient: mkClient } = await import("@supabase/supabase-js");
        const checkClient = mkClient(supabaseUrlCheck, supabaseAnonKeyCheck, {
          global: { headers: { Authorization: `Bearer ${initialAuthToken}` } },
        });
        const { data } = await checkClient.auth.getUser();
        if (!data.user) isLocalOnly = true;
      } catch {
        isLocalOnly = true;
      }
    }
  }
  // Wire the OPEN_MERGE_EDITOR event so SyncService can open a VS Code diff
  // editor for ambiguous conflict merges (Fix 5). Writes temp files for the
  // local and remote versions, then opens the diff editor. A one-time
  // codevision.confirmMerge.<artifactId> command is registered so the user
  // can confirm the merged content after editing.
  engine.syncService.on("OPEN_MERGE_EDITOR", async (conflict: SyncConflictArtifact) => {
    try {
      const tmpDir = os.tmpdir();
      const localPath = path.join(tmpDir, `cv-local-${conflict.artifactId}.md`);
      const remotePath = path.join(tmpDir, `cv-remote-${conflict.artifactId}.md`);

      await fs.writeFile(localPath, conflict.localContent, "utf-8");
      await fs.writeFile(remotePath, conflict.remoteContent, "utf-8");

      const localUri = vscode.Uri.file(localPath);
      const remoteUri = vscode.Uri.file(remotePath);

      await vscode.commands.executeCommand(
        "vscode.diff",
        remoteUri,
        localUri,
        `Sync Merge [${conflict.artifactType}]: accept edits on the right, then run "CodeVision: Confirm Merge"`,
        { preview: true },
      );

      const cmdId = `codevision.confirmMerge.${conflict.artifactId}`;
      const confirmCmd = vscode.commands.registerCommand(cmdId, async () => {
        const editor = vscode.window.visibleTextEditors.find(
          e => e.document.uri.fsPath === localPath,
        );
        const mergedContent = editor
          ? editor.document.getText()
          : await fs.readFile(localPath, "utf-8");
        await engine.syncService.resolveConflict(conflict.artifactId, "merge", mergedContent);
        confirmCmd.dispose();
        // Clean up temp files
        await fs.unlink(localPath).catch(() => undefined);
        await fs.unlink(remotePath).catch(() => undefined);
      });

      context.subscriptions.push(confirmCmd);
    } catch (err) {
      console.error("[CodeVision] OPEN_MERGE_EDITOR handler error:", err);
    }
  });

  // Called for every new panel or activity-bar view. Registers message
  // handlers on the fresh bridge and updates the realtime push target so
  // host-pushed events always reach the currently visible surface.
  const setupBridge: BridgeSetupCallback = (bridge) => {
    // Initialize WebviewBridge for soft-claim handling: set Supabase client and engineer context
    // so that SOFT_CLAIM_FEATURE messages can persist to feature_claims.
    (async () => {
      try {
        const token = await secretStorage.getSupabaseToken();
        if (!token) return;
        const cfg = vscode.workspace.getConfiguration("codevision");
        const url = cfg.get<string>("supabaseUrl") ?? "";
        const anonKey = cfg.get<string>("supabaseAnonKey") ?? "";
        if (!url || !anonKey) return;
        const { createClient } = await import("@supabase/supabase-js");
        const client = createClient(url, anonKey, {
          global: { headers: { Authorization: `Bearer ${token}` } },
        });
        const { data } = await client.auth.getUser();
        const user = data.user;
        if (!user) return;
        const orgId = cfg.get<string>("orgId") ?? "";
        if (!orgId) return;
        const engineerName = (user.user_metadata?.full_name as string) ?? user.email ?? user.id;
        bridge.setSupabaseClient(client);
        bridge.setEngineerContext(user.id, engineerName, orgId);
      } catch (e) {
        console.warn("[CodeVision] setupBridge auth init for soft-claim failed", e);
      }
    })();

    // Wire the bridge into HandoffService so it can emit events back to the webview.
    engine.handoffService.setBridge(bridge);
    // Wire the bridge into SyncService so it can push sync events to the webview.
    engine.syncService.setBridge(bridge);

    const msgDisposable = bridge.onMessage(async (msg) => {
      switch (msg.type) {
        case "ACTIVATE_HANDOFF": {
          console.log(`[CodeVision] ACTIVATE_HANDOFF: ${msg.handoffId}`);
          try {
            const result = await engine.handoffService.activateHandoff(msg.handoffId);
            if (result.success) {
              try {
                await engine.sessionOrchestrator.startHandoffSession(msg.handoffId, bridge);
              } catch (sessErr) {
                console.warn("[CodeVision] sessionOrchestrator.startHandoffSession error:", sessErr);
              }
            }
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
            engine.planningSessionService.invalidateSessionCache("branch_rebase", bridge);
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
            const activeSessionId = engine.planningSessionService.getActiveSessionId();
            if (activeSessionId) {
              const session = engine.planningSessionService.getSession(activeSessionId);
              if (session) {
                const activeHandoff = packages.find(p => p.id === session.handoffId);
                if (activeHandoff && activeHandoff.handoffVersion > 1) {
                  engine.planningSessionService.invalidateSessionCache("handoff_version_update", bridge);
                }
              }
            }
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
        case "GET_AI_CONFIG": {
          try {
            const wsRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";
            const configPath = path.join(wsRoot, ".cv", "config.yaml");
            let provider = "openrouter";
            let model = "anthropic/claude-3-5-sonnet";
            let baseUrl: string | undefined;
            const personaOverrides: Record<string, { provider: string; model: string }> = {};

            try {
              const content = await fs.readFile(configPath, "utf-8");
              const lines = content.split("\n");
              let inProviders = false;
              let currentPersona: string | null = null;
              let currentProvider = "";
              let currentModel = "";
              let currentBaseUrl = "";

              for (const raw of lines) {
                const line = raw.trimEnd();
                if (!line.trim() || line.trim().startsWith("#")) continue;
                const indent = line.length - line.trimStart().length;

                if (indent === 0) {
                  inProviders = line.trim() === "providers:";
                  continue;
                }
                if (!inProviders) continue;

                if (indent === 2) {
                  if (currentPersona && currentProvider && currentModel) {
                    if (currentPersona === "default") {
                      provider = currentProvider;
                      model = currentModel;
                      if (currentBaseUrl) baseUrl = currentBaseUrl;
                    } else {
                      personaOverrides[currentPersona] = { provider: currentProvider, model: currentModel };
                    }
                  }
                  currentPersona = line.trim().replace(/:$/, "");
                  currentProvider = "";
                  currentModel = "";
                  currentBaseUrl = "";
                  continue;
                }

                if (indent === 4 && currentPersona) {
                  const [k, ...vs] = line.trim().split(":");
                  const v = vs.join(":").trim();
                  if (k.trim() === "provider") currentProvider = v;
                  else if (k.trim() === "model") currentModel = v;
                  else if (k.trim() === "base_url" || k.trim() === "baseUrl") currentBaseUrl = v;
                }
              }

              if (currentPersona && currentProvider && currentModel) {
                if (currentPersona === "default") {
                  provider = currentProvider;
                  model = currentModel;
                  if (currentBaseUrl) baseUrl = currentBaseUrl;
                } else {
                  personaOverrides[currentPersona] = { provider: currentProvider, model: currentModel };
                }
              }
            } catch {
              // config file may not exist yet
            }

            const hasKey = !!(await secretStorage.get(`codevision.apiKey.${provider}`));
            bridge.postMessage({
              type: "AI_CONFIG_UPDATE",
              requestId: crypto.randomUUID(),
              timestamp: Date.now(),
              provider,
              model,
              hasKey,
              baseUrl,
              personaOverrides,
            });
          } catch (err) {
            console.error("[CodeVision] GET_AI_CONFIG error:", err);
          }
          break;
        }
        case "PLANNING_MESSAGE_SEND": {
          console.log(`[CodeVision] PLANNING_MESSAGE_SEND: session=${msg.sessionId}`);
          try {
            await engine.sessionOrchestrator.sendPlanningMessage(msg.sessionId, msg.message, bridge);
          } catch (err) {
            console.error("[CodeVision] sessionOrchestrator.sendPlanningMessage error:", err);
          }
          break;
        }
        case "GENERATE_ARTIFACTS": {
          console.log(`[CodeVision] GENERATE_ARTIFACTS: session=${msg.sessionId}`);
          try {
            await engine.sessionOrchestrator.generateArtifacts(
              msg.sessionId,
              msg.acknowledgedAssumptions,
              bridge,
            );
          } catch (err) {
            console.error("[CodeVision] sessionOrchestrator.generateArtifacts error:", err);
          }
          break;
        }
        case "NEW_FEATURE_REQUESTED": {
          console.log("[CodeVision] NEW_FEATURE_REQUESTED");
          try {
            const cfg = vscode.workspace.getConfiguration("codevision");
            const projectId = cfg.get<string>("projectId") ?? "";
            const orgId = cfg.get<string>("orgId") ?? "";
            await engine.sessionOrchestrator.createNewFeatureSession(projectId, orgId, bridge);
          } catch (err) {
            console.error("[CodeVision] createNewFeatureSession error:", err);
          }
          break;
        }
        case "SELECT_STAGE": {
          console.log(`[CodeVision] SELECT_STAGE: session=${msg.sessionId} target=${msg.targetStage}`);
          try {
            await engine.sessionOrchestrator.handleSelectStage(
              msg.sessionId,
              msg.targetStage as FeatureStage,
              bridge,
            );
          } catch (err) {
            console.error("[CodeVision] handleSelectStage error:", err);
          }
          break;
        }
        case "ADVANCE_STAGE": {
          console.log(`[CodeVision] ADVANCE_STAGE: session=${msg.sessionId}`);
          try {
            await engine.sessionOrchestrator.handleAdvanceStage(msg.sessionId, bridge);
          } catch (err) {
            console.error("[CodeVision] handleAdvanceStage error:", err);
          }
          break;
        }
        case "SELECT_STAGE_SUBTHREAD": {
          console.log(`[CodeVision] SELECT_STAGE_SUBTHREAD: session=${msg.sessionId} stage=${msg.stage} — stub`);
          break;
        }
        case "RESOLVE_SYNC_CONFLICT": {
          console.log(`[CodeVision] RESOLVE_SYNC_CONFLICT: artifactId=${msg.artifactId} resolution=${msg.resolution}`);
          try {
            await engine.syncService.resolveConflict(msg.artifactId, msg.resolution, msg.mergedContent);
          } catch (err) {
            console.error("[CodeVision] resolveConflict error:", err);
          }
          break;
        }
        case "TRIGGER_SYNC": {
          console.log("[CodeVision] TRIGGER_SYNC from webview");
          try {
            await engine.syncService.reconcile();
          } catch (err) {
            console.error("[CodeVision] TRIGGER_SYNC reconcile error:", err);
          }
          break;
        }
        case "APPROVE_SPEC": {
          console.log(`[CodeVision] APPROVE_SPEC: specId=${msg.specId}`);
          try {
            const initialToken = await secretStorage.getSupabaseToken();
            if (initialToken) {
              const { createClient } = await import("@supabase/supabase-js");
              const cfg = vscode.workspace.getConfiguration("codevision");
              const url = cfg.get<string>("supabaseUrl") ?? "";
              const anonKey = cfg.get<string>("supabaseAnonKey") ?? "";
              if (url && anonKey) {
                const tempClient = createClient(url, anonKey, {
                  global: { headers: { Authorization: `Bearer ${initialToken}` } },
                });
                await tempClient
                  .from("specs")
                  .update({ status: "approved" })
                  .eq("id", msg.specId);

                const sessionId = engine.planningSessionService.getActiveSessionId();
                if (sessionId) {
                  const session = engine.planningSessionService.getSession(sessionId);
                  if (session) {
                    const { data: specs } = await tempClient
                      .from("specs")
                      .select("id, status")
                      .eq("handoff_id", session.handoffId);
                    const allApproved =
                      (specs ?? []).length > 0 &&
                      (specs ?? []).every(s => (s as Record<string, unknown>)["status"] === "approved");
                    if (allApproved) {
                      bridge.postMessage({
                        type: "PLANNING_MESSAGE",
                        requestId: crypto.randomUUID(),
                        timestamp: Date.now(),
                        role: "ai",
                        content: "All specs approved — transitioning to implementation planning.",
                      });
                    }
                  }
                }
              }
            }
          } catch (err) {
            console.error("[CodeVision] APPROVE_SPEC error:", err);
          }
          break;
        }
        case "RETURN_TO_PLANNING": {
          console.log(`[CodeVision] RETURN_TO_PLANNING: specId=${msg.specId}`);
          try {
            const sessionId = engine.planningSessionService.getActiveSessionId();
            if (sessionId) {
              bridge.postMessage({
                type: "DPL_GATE_STATE",
                requestId: crypto.randomUUID(),
                timestamp: Date.now(),
                canGenerate: false,
                blockedReason: "Returned to planning for revision",
                requiresAcknowledgment: false,
              });
              await engine.sessionOrchestrator.sendPlanningMessage(
                sessionId,
                `[RETURN TO PLANNING] Spec "${msg.specId}" was returned with the following reason: ${msg.reason}. Please re-enter the planning loop and address this feedback.`,
                bridge,
              );
            }
          } catch (err) {
            console.error("[CodeVision] RETURN_TO_PLANNING error:", err);
          }
          break;
        }
        case "SAVE_AI_CONFIG": {
          try {
            const wsRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";
            const configDir = path.join(wsRoot, ".cv");
            const configPath = path.join(configDir, "config.yaml");

            await fs.mkdir(configDir, { recursive: true });

            let existingContent = "";
            try {
              existingContent = await fs.readFile(configPath, "utf-8");
            } catch {
              // file does not exist yet
            }

            let providersYaml = "providers:\n";
            providersYaml += "  default:\n";
            providersYaml += `    provider: ${msg.provider}\n`;
            providersYaml += `    model: ${msg.model}\n`;
            if (msg.baseUrl) {
              providersYaml += `    base_url: ${msg.baseUrl}\n`;
            }
            for (const [persona, cfg] of Object.entries(msg.personaOverrides)) {
              providersYaml += `  ${persona}:\n`;
              providersYaml += `    provider: ${cfg.provider}\n`;
              providersYaml += `    model: ${cfg.model}\n`;
            }

            let yamlContent: string;
            if (!existingContent.trim()) {
              yamlContent = providersYaml;
            } else {
              const existingLines = existingContent.split("\n");
              const providersStart = existingLines.findIndex(
                (l) => l.trimEnd() === "providers:",
              );
              if (providersStart === -1) {
                yamlContent = existingContent.trimEnd() + "\n" + providersYaml;
              } else {
                let providersEnd = existingLines.length;
                for (let i = providersStart + 1; i < existingLines.length; i++) {
                  const l = existingLines[i];
                  const trimmed = l.trimEnd();
                  if (trimmed && !trimmed.startsWith("#") && l[0] !== " " && l[0] !== "\t") {
                    providersEnd = i;
                    break;
                  }
                }
                const before = existingLines.slice(0, providersStart).join("\n");
                const after = existingLines.slice(providersEnd).join("\n");
                yamlContent =
                  (before ? before + "\n" : "") +
                  providersYaml +
                  (after.trim() ? after : "");
              }
            }

            await fs.writeFile(configPath, yamlContent, "utf-8");

            if (msg.apiKey && msg.apiKey.trim() !== "") {
              await secretStorage.set(`codevision.apiKey.${msg.provider}`, msg.apiKey.trim());
            }

            bridge.postMessage({
              type: "AI_CONFIG_SAVED",
              requestId: crypto.randomUUID(),
              timestamp: Date.now(),
              success: true,
            });
          } catch (err) {
            console.error("[CodeVision] SAVE_AI_CONFIG error:", err);
            bridge.postMessage({
              type: "AI_CONFIG_SAVED",
              requestId: crypto.randomUUID(),
              timestamp: Date.now(),
              success: false,
              error: String(err),
            });
          }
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
    let activeProjectId: string | undefined;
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

    // Read project and org context from workspace config for HandoffService and Realtime filter.
    const cvConfig = vscode.workspace.getConfiguration("codevision");
    activeProjectId = cvConfig.get<string>("projectId");
    const activeOrgId = cvConfig.get<string>("orgId");
    if (activeOrgId && activeProjectId) {
      engine.handoffService.setContext(activeOrgId, activeProjectId);
    }

    realtimeService.setHandoffService(engine.handoffService);
    realtimeService.setSyncService(engine.syncService);
    void realtimeService.start(userId, authService, activeProjectId);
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

  const resetPlanningContextCmd = vscode.commands.registerCommand("codevision.resetPlanningContext", () => {
    const activeBridge = DashboardPanel.currentPanel?.bridge;
    if (activeBridge) {
      engine.planningSessionService.invalidateSessionCache("manual_reset", activeBridge);
    }
    void vscode.window.showInformationMessage("Planning context cache reset.");
  });

  const policyChangeListener = vscode.workspace.onDidChangeConfiguration(event => {
    if (event.affectsConfiguration("codevision.policyProfile")) {
      const activeBridge = DashboardPanel.currentPanel?.bridge;
      if (activeBridge) {
        engine.planningSessionService.invalidateSessionCache("policy_change", activeBridge);
      }
    }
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
      realtimeService.setHandoffService(engine.handoffService);
      realtimeService.setSyncService(engine.syncService);
      const cvCfg = vscode.workspace.getConfiguration("codevision");
      const projectIdForRealtime = cvCfg.get<string>("projectId");
      void realtimeService.start(userId, authService, projectIdForRealtime);
      engine.syncService.setOffline(false);
      void engine.syncService.reconcile();
    },
  });

  context.subscriptions.push(
    openDashboardCmd,
    syncHandoffsCmd,
    signInCmd,
    signOutCmd,
    resetPlanningContextCmd,
    policyChangeListener,
    uriHandler,
  );

  console.log("[CodeVision] Extension activated.");
}

export function deactivate(): void {
  realtimeService?.dispose();
  console.log("[CodeVision] Extension deactivated.");
}

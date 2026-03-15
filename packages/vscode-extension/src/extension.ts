import * as vscode from "vscode";
import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { SecretStorageService } from "./host/SecretStorageService.js";
import { AuthService } from "./host/AuthService.js";
import { DashboardPanel, MissionDashboardViewProvider } from "./host/DashboardPanel.js";
import type { BridgeSetupCallback } from "./host/DashboardPanel.js";
import { RealtimeService } from "./host/RealtimeService.js";
import { Engine, TaskGeneratorService } from "./engine/index.js";
import { isCVWorkspace, createCVScaffold } from "./utils/workspace.js";
import { RepoScanner } from "./engine/RepoScanner.js";
import type { DashboardState, SyncConflictArtifact, TaskSummary } from "./types/rpc.js";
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

  async function fetchTaskSummariesForHandoff(
    supabaseClient: import("@supabase/supabase-js").SupabaseClient | null,
    handoffId: string | null | undefined,
  ): Promise<TaskSummary[]> {
    if (!supabaseClient || !handoffId) return [];
    try {
      const { data: erds } = await supabaseClient
        .from("erds")
        .select("id")
        .eq("handoff_id", handoffId);
      const erdIds = (erds ?? []).map((e: { id: string }) => e.id);
      if (erdIds.length === 0) return [];

      const { data: specs } = await supabaseClient
        .from("specs")
        .select("id")
        .in("erd_id", erdIds);
      const specIds = (specs ?? []).map((s: { id: string }) => s.id);
      if (specIds.length === 0) return [];

      const { data: tasks } = await supabaseClient
        .from("tasks")
        .select("id, title, status, spec_id, assignee_type, consent_tier")
        .in("spec_id", specIds);
      if (!tasks) return [];

      const statusMap: Record<string, TaskSummary["status"]> = {
        todo: "pending",
        in_progress: "in_progress",
        done: "completed",
        blocked: "blocked",
        needs_reconciliation: "blocked",
      };

      return (tasks as Array<{ id: string; title: string; status: string; spec_id?: string; assignee_type?: string; consent_tier?: string }>).map((t) => {
        const summary: TaskSummary = {
          id: t.id,
          title: t.title,
          status: statusMap[t.status] ?? "pending",
        };
        if (t.spec_id !== undefined) summary.specId = t.spec_id;
        if (t.assignee_type !== undefined) summary.assignee_type = t.assignee_type as TaskSummary["assignee_type"];
        if (t.consent_tier !== undefined) summary.consent_tier = t.consent_tier as TaskSummary["consent_tier"];
        return summary;
      });
    } catch {
      return [];
    }
  }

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
    bridge.setGitService(engine.gitService);
    bridge.setAiRouter(engine.aiRouter);

    // Branch governance: confirmation handshake so activation blocks until user confirms branch name.
    type BranchConfirmationResult =
      | { confirmedName: string; tokenValues?: Record<string, string> }
      | { cancelled: true };
    let pendingBranchResolve: ((result: BranchConfirmationResult) => void) | null = null;
    let pendingBranchProposed = "";
    engine.gitService.setBranchNameConfirmationHandler(async (proposal) => {
      pendingBranchProposed = proposal.proposed;
      return new Promise<BranchConfirmationResult>((resolve) => {
        pendingBranchResolve = (result) => {
          pendingBranchResolve = null;
          resolve(result);
        };
        if (proposal.missingTokens.length > 0) {
          bridge.postMessage({
            type: "REQUEST_BRANCH_TOKENS",
            requestId: crypto.randomUUID(),
            timestamp: Date.now(),
            missingTokens: proposal.missingTokens,
          });
        }
        bridge.postMessage({
          type: "BRANCH_NAME_PROPOSAL",
          requestId: crypto.randomUUID(),
          timestamp: Date.now(),
          proposed: proposal.proposed,
          missingTokens: proposal.missingTokens,
          enforcePattern: proposal.enforcePattern,
          ...(proposal.enforcementError !== undefined ? { enforcementError: proposal.enforcementError } : {}),
        });
      });
    });

    const msgDisposable = bridge.onMessage(async (msg) => {
      switch (msg.type) {
        case "CONFIRM_BRANCH_NAME": {
          if (pendingBranchResolve) {
            pendingBranchResolve({ confirmedName: msg.confirmedName });
          }
          break;
        }
        case "BRANCH_TOKEN_VALUES": {
          if (pendingBranchResolve) {
            pendingBranchResolve({ confirmedName: pendingBranchProposed, tokenValues: msg.values });
          }
          break;
        }
        case "CANCEL_BRANCH_NAME_CONFIRMATION": {
          if (pendingBranchResolve) {
            pendingBranchResolve({ cancelled: true });
          }
          break;
        }
        case "ACTIVATE_HANDOFF": {
          console.log(`[CodeVision] ACTIVATE_HANDOFF: ${msg.handoffId}`);
          try {
            const engineerName = bridge.getEngineerName?.() ?? undefined;
            const result = await engine.handoffService.activateHandoff(msg.handoffId, engineerName);
            if (result.success) {
              const cfg = vscode.workspace.getConfiguration("codevision");
              const projectId = cfg.get<string>("projectId") ?? "";
              const orgId = cfg.get<string>("orgId") ?? "";
              if (projectId && orgId) {
                await engine.featureSessionService.ensureFeatureSessionForHandoff(msg.handoffId, projectId, orgId);
              }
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
            try {
              await engine.sessionOrchestrator.startHandoffSession(msg.handoffId, bridge);
            } catch (err) {
              console.warn("[CodeVision] startHandoffSession (reconciliation) error:", err);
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
            // If triggered from WelcomeState, mark initialized so DashboardShell renders.
            if (!initialized) {
              bridge.postMessage({
                type: "STATE_UPDATE",
                requestId: crypto.randomUUID(),
                timestamp: Date.now(),
                dashboardState: { initialized: true, activeHandoffId: null, taskListSummary: [] },
              });
            }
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
              ...(baseUrl !== undefined ? { baseUrl } : {}),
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
            // If the workspace was uninitialized (WelcomeState), mark it initialized
            // so DashboardShell mounts before FEATURE_SESSION_STARTED arrives.
            if (!initialized) {
              bridge.postMessage({
                type: "STATE_UPDATE",
                requestId: crypto.randomUUID(),
                timestamp: Date.now(),
                dashboardState: { initialized: true, activeHandoffId: null, taskListSummary: [] },
              });
            }
            await engine.sessionOrchestrator.createNewFeatureSession(projectId, orgId, bridge);
          } catch (err) {
            console.error("[CodeVision] createNewFeatureSession error:", err);
          }
          break;
        }
        case "INIT_GREENFIELD": {
          console.log("[CodeVision] INIT_GREENFIELD");
          try {
            await createCVScaffold(workspaceRoot);
            bridge.postMessage({
              type: "STATE_UPDATE",
              requestId: crypto.randomUUID(),
              timestamp: Date.now(),
              dashboardState: { initialized: true, activeHandoffId: null, taskListSummary: [] },
            });
            const cfg = vscode.workspace.getConfiguration("codevision");
            const projectId = cfg.get<string>("projectId") ?? "";
            const orgId = cfg.get<string>("orgId") ?? "";
            await engine.sessionOrchestrator.createNewFeatureSession(projectId, orgId, bridge);
            bridge.postMessage({
              type: "SCAFFOLD_COMPLETE",
              requestId: crypto.randomUUID(),
              timestamp: Date.now(),
            });
          } catch (err) {
            console.error("[CodeVision] INIT_GREENFIELD error:", err);
          }
          break;
        }
        case "START_REPO_SCAN": {
          console.log("[CodeVision] START_REPO_SCAN");
          try {
            bridge.postMessage({
              type: "STATE_UPDATE",
              requestId: crypto.randomUUID(),
              timestamp: Date.now(),
              dashboardState: { initialized: true, activeHandoffId: null, taskListSummary: [] },
            });
            const scanner = new RepoScanner(workspaceRoot, (filesIndexed, featuresDetected) => {
              bridge.postMessage({
                type: "SCAN_PROGRESS",
                requestId: crypto.randomUUID(),
                timestamp: Date.now(),
                filesIndexed,
                featuresDetected,
              });
            });
            const features = await scanner.scan();
            bridge.postMessage({
              type: "SCAN_COMPLETE",
              requestId: crypto.randomUUID(),
              timestamp: Date.now(),
              features,
            });
          } catch (err) {
            console.error("[CodeVision] START_REPO_SCAN error:", err);
          }
          break;
        }
        case "CONVERT_TO_MANAGED": {
          console.log("[CodeVision] CONVERT_TO_MANAGED:", msg.featureId);
          try {
            await createCVScaffold(workspaceRoot, msg.featureId);
            const cfg = vscode.workspace.getConfiguration("codevision");
            const projectId = cfg.get<string>("projectId") ?? "";
            const orgId = cfg.get<string>("orgId") ?? "";
            const meta = await engine.localFeatureStore.readMeta(msg.featureId);
            meta.policyProfileSnapshot = msg.policyProfile as PolicyProfile;
            meta.projectId = projectId;
            meta.orgId = orgId;
            meta.name = msg.name;
            meta.description = msg.description;
            await engine.localFeatureStore.writeMeta(msg.featureId, meta);
            const configPath = path.join(workspaceRoot, ".cv", "config.yaml");
            let existingContent = "";
            try {
              existingContent = await fs.readFile(configPath, "utf-8");
            } catch {
              // no config yet
            }
            if (existingContent) {
              const lines = existingContent.split("\n");
              const policyIdx = lines.findIndex((l) => /^\s*policy_profile\s*:/.test(l.trimStart()));
              if (policyIdx >= 0) {
                lines[policyIdx] = lines[policyIdx].replace(/policy_profile\s*:\s*\S+/, `policy_profile: ${msg.policyProfile}`);
                await fs.writeFile(configPath, lines.join("\n"), "utf-8");
              } else {
                await fs.writeFile(configPath, existingContent.trimEnd() + `\npolicy_profile: ${msg.policyProfile}\n`, "utf-8");
              }
            }
            bridge.postMessage({
              type: "SCAFFOLD_COMPLETE",
              requestId: crypto.randomUUID(),
              timestamp: Date.now(),
              featureId: msg.featureId,
            });
            await engine.sessionOrchestrator.openConvertedFeatureSession(msg.featureId, bridge);
          } catch (err) {
            console.error("[CodeVision] CONVERT_TO_MANAGED error:", err);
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
        case "COMMIT_APPROVED_TASK": {
          console.log(`[CodeVision] COMMIT_APPROVED_TASK: session=${msg.sessionId} specId=${msg.specId} taskId=${msg.taskId}`);
          try {
            const session = engine.featureSessionService.getSession(msg.sessionId);
            const engineerId = bridge.getEngineerId() ?? "";
            const policyProfile: PolicyProfile = session?.policyProfileSnapshot ?? "balanced";
            await engine.sessionOrchestrator.commitApprovedTaskFiles(
              msg.sessionId,
              msg.specId,
              msg.taskId,
              msg.files,
              msg.baseMessage,
              engineerId,
              policyProfile,
            );
          } catch (err) {
            console.error("[CodeVision] commitApprovedTaskFiles error:", err);
          }
          break;
        }
        case "RUN_TASK": {
          console.log(`[CodeVision] RUN_TASK: taskId=${msg.taskId} sessionId=${msg.sessionId}`);
          bridge.postMessage({
            type: "TASK_RUNNING",
            requestId: crypto.randomUUID(),
            timestamp: Date.now(),
            taskId: msg.taskId,
          });
          try {
            let sessionResolved = engine.featureSessionService.getSession(msg.sessionId);
            if (!sessionResolved) {
              await engine.featureSessionService.switchActiveSession(msg.sessionId, bridge);
              sessionResolved = engine.featureSessionService.getSession(msg.sessionId);
            }
            if (!sessionResolved) {
              bridge.postMessage({
                type: "TASK_ERROR",
                requestId: crypto.randomUUID(),
                timestamp: Date.now(),
                taskId: msg.taskId,
                error: "Feature session not found.",
              });
              break;
            }
            engine.featureSessionService.setTaskLifecycleState(msg.sessionId, "implementing");
            const policyProfile: PolicyProfile = sessionResolved.policyProfileSnapshot;
            const result = await engine.implementerPersonaService.runTask(
              msg.taskId,
              sessionResolved.featureId,
              policyProfile,
            );
            engine.featureSessionService.setTaskLifecycleState(msg.sessionId, "review_ready");
            bridge.postMessage({
              type: "TASK_RESULT",
              requestId: crypto.randomUUID(),
              timestamp: Date.now(),
              taskId: result.taskId,
              summary: result.summary,
              editBlocks: result.editBlocks,
              tierResolution: result.tierResolution,
              policyProfile: result.policyProfile,
            });
          } catch (err) {
            const sessionId = msg.sessionId;
            if (sessionId) engine.featureSessionService.setTaskLifecycleState(sessionId, "idle");
            bridge.postMessage({
              type: "TASK_ERROR",
              requestId: crypto.randomUUID(),
              timestamp: Date.now(),
              taskId: msg.taskId,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          break;
        }
        case "APPROVE_TASK": {
          console.log(`[CodeVision] APPROVE_TASK: taskId=${msg.taskId} sessionId=${msg.sessionId}`);
          try {
            const session = engine.featureSessionService.getSession(msg.sessionId);
            if (!session) {
              bridge.postMessage({
                type: "TASK_ERROR",
                requestId: crypto.randomUUID(),
                timestamp: Date.now(),
                taskId: msg.taskId,
                error: "Feature session not found.",
              });
              break;
            }
            const specId = msg.specId?.trim() ?? "";
            if (!specId) {
              bridge.postMessage({
                type: "TASK_ERROR",
                requestId: crypto.randomUUID(),
                timestamp: Date.now(),
                taskId: msg.taskId,
                error: "Task approval requires a concrete specId; cannot resolve unambiguously.",
              });
              break;
            }
            const engineerId = bridge.getEngineerId() ?? "";
            const policyProfile = session.policyProfileSnapshot;
            const commitMessage = `cv: task ${msg.taskId}`;
            const trace: import("./types/engine.js").CommitTraceMetadata = {
              chronicleId: session.remoteIds?.chronicleId ?? "",
              prdId: session.remoteIds?.prdId ?? "",
              erdId: session.remoteIds?.erdId ?? "",
              specId,
              taskId: msg.taskId,
              engineerId,
              policyProfile,
              orgId: session.orgId,
              projectId: session.projectId,
            };
            const commitSha = await engine.gitService.applyAndCommitTaskEdits(
              msg.editBlocks,
              commitMessage,
              trace,
            );
            await engine.gitService.updateTaskStatus(msg.taskId);
            engine.featureSessionService.setTaskLifecycleState(msg.sessionId, "idle");
            bridge.postMessage({
              type: "TASK_COMMITTED",
              requestId: crypto.randomUUID(),
              timestamp: Date.now(),
              taskId: msg.taskId,
              commitSha,
            });
          } catch (err) {
            bridge.postMessage({
              type: "TASK_ERROR",
              requestId: crypto.randomUUID(),
              timestamp: Date.now(),
              taskId: msg.taskId,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          break;
        }
        case "REQUEST_TASK_CHANGES": {
          console.log(`[CodeVision] REQUEST_TASK_CHANGES: taskId=${msg.taskId}`);
          try {
            const handoffId = await engine.featureSessionService.getHandoffIdForFeatureSession(msg.sessionId);
            if (!handoffId) {
              console.warn("[CodeVision] REQUEST_TASK_CHANGES: no handoff linked to feature session, cannot resolve planning session");
              break;
            }
            let planningSessionId = engine.planningSessionService.getSessionIdByHandoffId(handoffId);
            if (!planningSessionId) {
              planningSessionId = await engine.planningSessionService.resumeSession(handoffId, bridge)
                ?? await engine.planningSessionService.startSession(handoffId, bridge);
            }
            if (planningSessionId) {
              await engine.planningSessionService.restartDplForSession(planningSessionId, bridge);
              await engine.sessionOrchestrator.sendPlanningMessage(
                planningSessionId,
                `[REQUEST TASK CHANGES] Task "${msg.taskId}" feedback: ${msg.feedback}`,
                bridge,
              );
            }
          } catch (err) {
            console.error("[CodeVision] REQUEST_TASK_CHANGES error:", err);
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
                    const allSpecsApproved =
                      (specs ?? []).length > 0 &&
                      (specs ?? []).every(s => (s as Record<string, unknown>)["status"] === "approved");
                    if (allSpecsApproved) {
                      const { data: erds } = await tempClient
                        .from("erds")
                        .select("id, status")
                        .eq("handoff_id", session.handoffId);
                      const allErdsApproved =
                        (erds ?? []).length === 0 ||
                        (erds ?? []).every(e => (e as Record<string, unknown>)["status"] === "approved");
                      if (allErdsApproved) {
                        bridge.postMessage({
                          type: "PLANNING_MESSAGE",
                          requestId: crypto.randomUUID(),
                          timestamp: Date.now(),
                          role: "ai",
                          content: "All ERD and specs approved — ready to generate tasks.",
                        });
                        bridge.postMessage({
                          type: "STATE_UPDATE",
                          requestId: crypto.randomUUID(),
                          timestamp: Date.now(),
                          dashboardState: {
                            initialized: true,
                            activeHandoffId: session.handoffId,
                            taskListSummary: [],
                          },
                        });
                        // Keep current session context; advance to implementation planning readiness (no new feature session).
                      }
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
        case "APPROVE_ERD": {
          console.log(`[CodeVision] APPROVE_ERD: erdId=${msg.erdId}`);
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
                  .from("erds")
                  .update({ status: "approved" })
                  .eq("id", msg.erdId);

                const sessionId = engine.planningSessionService.getActiveSessionId();
                if (sessionId) {
                  const session = engine.planningSessionService.getSession(sessionId);
                  if (session) {
                    const { data: specs } = await tempClient
                      .from("specs")
                      .select("id, status")
                      .eq("handoff_id", session.handoffId);
                    const { data: erds } = await tempClient
                      .from("erds")
                      .select("id, status")
                      .eq("handoff_id", session.handoffId);
                    const allSpecsApproved =
                      (specs ?? []).length > 0 &&
                      (specs ?? []).every(s => (s as Record<string, unknown>)["status"] === "approved");
                    const allErdsApproved =
                      (erds ?? []).length > 0 &&
                      (erds ?? []).every(e => (e as Record<string, unknown>)["status"] === "approved");
                    if (allSpecsApproved && allErdsApproved) {
                      bridge.postMessage({
                        type: "PLANNING_MESSAGE",
                        requestId: crypto.randomUUID(),
                        timestamp: Date.now(),
                        role: "ai",
                        content: "All ERD and specs approved — ready to generate tasks.",
                      });
                      bridge.postMessage({
                        type: "STATE_UPDATE",
                        requestId: crypto.randomUUID(),
                        timestamp: Date.now(),
                        dashboardState: {
                          initialized: true,
                          activeHandoffId: session.handoffId,
                          taskListSummary: [],
                        },
                      });
                      // Keep current session context; advance to implementation planning readiness (no new feature session).
                    }
                  }
                }
              }
            }
          } catch (err) {
            console.error("[CodeVision] APPROVE_ERD error:", err);
          }
          break;
        }
        case "REQUEST_ERD_CHANGES": {
          console.log(`[CodeVision] REQUEST_ERD_CHANGES: erdId=${msg.erdId}`);
          try {
            const sessionId = engine.planningSessionService.getActiveSessionId();
            if (sessionId) {
              await engine.planningSessionService.restartDplForSession(sessionId, bridge);
              await engine.sessionOrchestrator.sendPlanningMessage(
                sessionId,
                `[RETURN TO PLANNING] ERD "${msg.erdId}" returned: ${msg.reason}. Restart DPL from intent phase.`,
                bridge,
              );
            }
          } catch (err) {
            console.error("[CodeVision] REQUEST_ERD_CHANGES error:", err);
          }
          break;
        }
        case "REQUEST_SPEC_CHANGES": {
          console.log(`[CodeVision] REQUEST_SPEC_CHANGES: specId=${msg.specId}`);
          try {
            const sessionId = engine.planningSessionService.getActiveSessionId();
            if (sessionId) {
              await engine.planningSessionService.restartDplForSession(sessionId, bridge);
              await engine.sessionOrchestrator.sendPlanningMessage(
                sessionId,
                `[RETURN TO PLANNING] Spec "${msg.specId}" was returned with the following reason: ${msg.reason}. Please re-enter the planning loop and address this feedback.`,
                bridge,
              );
            }
          } catch (err) {
            console.error("[CodeVision] REQUEST_SPEC_CHANGES error:", err);
          }
          break;
        }
        case "RETURN_TO_PLANNING": {
          console.log(`[CodeVision] RETURN_TO_PLANNING: specId=${msg.specId}`);
          try {
            const sessionId = engine.planningSessionService.getActiveSessionId();
            if (sessionId) {
              await engine.planningSessionService.restartDplForSession(sessionId, bridge);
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
        case "GET_OPENROUTER_MODELS": {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 8000);
          try {
            const response = await fetch("https://openrouter.ai/api/v1/models", {
              signal: controller.signal,
            });
            clearTimeout(timer);
            if (!response.ok) {
              throw new Error(`OpenRouter models fetch failed: ${response.status}`);
            }
            const json = await response.json();
            const data = (json as { data: unknown[] }).data;
            const arr = Array.isArray(data) ? data : [];
            const models = arr
              .map((entry: { id?: string; name?: string; context_length?: number }) => ({
                id: String(entry?.id ?? ""),
                name: String(entry?.name ?? ""),
                context_length: Number(entry?.context_length ?? 0),
              }))
              .filter((m) => m.id && m.name)
              .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
              .slice(0, 500);
            bridge.postMessage({
              type: "OPENROUTER_MODELS_UPDATE",
              requestId: msg.requestId,
              timestamp: Date.now(),
              models,
            });
          } catch (err) {
            clearTimeout(timer);
            bridge.postMessage({
              type: "OPENROUTER_MODELS_UPDATE",
              requestId: msg.requestId,
              timestamp: Date.now(),
              models: [],
              error: err instanceof Error ? err.message : String(err),
            });
          }
          break;
        }
        case "GENERATE_TASKS": {
          console.log(`[CodeVision] GENERATE_TASKS: featureSessionId=${msg.featureSessionId} specIds=${msg.specIds.join(",")}`);
          try {
            let session = engine.featureSessionService.getSession(msg.featureSessionId);
            if (!session) {
              await engine.featureSessionService.switchActiveSession(msg.featureSessionId, bridge);
              session = engine.featureSessionService.getSession(msg.featureSessionId);
            }
            if (!session) {
              bridge.postMessage({
                type: "PLANNING_MESSAGE",
                requestId: crypto.randomUUID(),
                timestamp: Date.now(),
                role: "ai",
                content: "Task generation failed: feature session not found.",
              });
              break;
            }
            const token = await secretStorage.getSupabaseToken();
            let taskSupabase = null;
            if (token) {
              const { createClient } = await import("@supabase/supabase-js");
              const cfg = vscode.workspace.getConfiguration("codevision");
              const url = cfg.get<string>("supabaseUrl") ?? "";
              const anonKey = cfg.get<string>("supabaseAnonKey") ?? "";
              if (url && anonKey) {
                taskSupabase = createClient(url, anonKey, {
                  global: { headers: { Authorization: `Bearer ${token}` } },
                });
              }
            }
            const taskGeneratorService = new TaskGeneratorService(
              engine.aiRouter,
              engine.policyEngine,
              taskSupabase,
              workspaceRoot,
            );
            await taskGeneratorService.generateTasks(
              msg.featureSessionId,
              msg.handoffId,
              msg.specIds,
              bridge,
              {
                featureId: session.featureId,
                sessionId: session.sessionId,
                policyProfileSnapshot: session.policyProfileSnapshot,
                orgId: session.orgId,
                projectId: session.projectId,
              },
            );
          } catch (err) {
            console.error("[CodeVision] GENERATE_TASKS error:", err);
            bridge.postMessage({
              type: "PLANNING_MESSAGE",
              requestId: crypto.randomUUID(),
              timestamp: Date.now(),
              role: "ai",
              content: `Task generation error: ${err instanceof Error ? err.message : String(err)}`,
            });
          }
          break;
        }
        case "OPEN_PROVIDER_KEY_PAGE": {
          const PROVIDER_KEY_URLS: Record<string, string> = {
            anthropic: "https://console.anthropic.com/",
            openai: "https://platform.openai.com/api-keys",
            openrouter: "https://openrouter.ai/keys",
          };
          const url = PROVIDER_KEY_URLS[msg.provider];
          if (url) {
            void vscode.env.openExternal(vscode.Uri.parse(url));
          }
          break;
        }
      }
    });

    // Host-side active-context switch: await switch so missing sessions are hydrated from
    // persisted state before emitting FEATURE_SESSION_STARTED; then persist via upsert only
    // (upsertEngineerSessionState is persistence only — not sufficient for UI context switching).
    bridge.setSelectActiveFeatureHandler(async (featureSessionId) => {
      await engine.featureSessionService.switchActiveSession(featureSessionId, bridge);
      const userId = bridge.getEngineerId();
      const activeOrgId = bridge.getOrgId();
      if (userId && activeOrgId) {
        realtimeService?.upsertEngineerSessionState(userId, activeOrgId, featureSessionId);
      }
      try {
        const token = await secretStorage.getSupabaseToken();
        const cfg = vscode.workspace.getConfiguration("codevision");
        const url = cfg.get<string>("supabaseUrl") ?? "";
        const anonKey = cfg.get<string>("supabaseAnonKey") ?? "";
        if (token && url && anonKey) {
          const { createClient } = await import("@supabase/supabase-js");
          const tempClient = createClient(url, anonKey, {
            global: { headers: { Authorization: `Bearer ${token}` } },
          });
          const { data } = await tempClient
            .from("feature_sessions")
            .select("handoff_id")
            .eq("id", featureSessionId)
            .single();
          const handoffId = (data as { handoff_id?: string | null } | null)?.handoff_id;
          if (handoffId) {
            await engine.sessionOrchestrator.resumeHandoffSession(handoffId, bridge);
          }
          try {
            const tasks = await fetchTaskSummariesForHandoff(tempClient, handoffId ?? null);
            bridge.postMessage({
              type: "STATE_UPDATE",
              requestId: crypto.randomUUID(),
              timestamp: Date.now(),
              dashboardState: {
                initialized: true,
                activeHandoffId: handoffId ?? null,
                taskListSummary: tasks,
                activeFeatureSessionId: featureSessionId,
              },
            });
          } catch (taskErr) {
            console.error("[CodeVision] SELECT_ACTIVE_FEATURE: could not fetch task summaries:", taskErr);
          }
        }
      } catch (err) {
        console.error("[CodeVision] SELECT_ACTIVE_FEATURE: could not resume planning session:", err);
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
    realtimeService.setGitService(engine.gitService);
    await realtimeService.start(userId, authService, activeProjectId);

    if (userId && activeOrgId && activeProjectId) {
      const storedId = await realtimeService.readEngineerSessionState(userId, activeOrgId);
      const featureList = await realtimeService.fetchFeatureList(activeProjectId);
      const validId = featureList.some((r) => r.featureSessionId === storedId) ? storedId : null;
      // Restore saved ID: rehydrate session if missing, then switch and broadcast active context.
      let restoredHandoffId: string | null = null;
      let restoredTasks: TaskSummary[] = [];
      if (validId) {
        await engine.featureSessionService.switchActiveSession(validId, dashboardPanel.bridge);
        try {
          if (token) {
            const cfg = vscode.workspace.getConfiguration("codevision");
            const url = cfg.get<string>("supabaseUrl") ?? "";
            const anonKey = cfg.get<string>("supabaseAnonKey") ?? "";
            if (url && anonKey) {
              const { createClient } = await import("@supabase/supabase-js");
              const tempClient = createClient(url, anonKey, {
                global: { headers: { Authorization: `Bearer ${token}` } },
              });
              const { data } = await tempClient
                .from("feature_sessions")
                .select("handoff_id")
                .eq("id", validId)
                .single();
              const handoffId = (data as { handoff_id?: string | null } | null)?.handoff_id ?? null;
              restoredHandoffId = handoffId;
              if (handoffId) {
                await engine.sessionOrchestrator.resumeHandoffSession(handoffId, dashboardPanel.bridge);
              }
              try {
                restoredTasks = await fetchTaskSummariesForHandoff(tempClient, handoffId);
              } catch (taskErr) {
                console.error("[CodeVision] open-restore: could not fetch task summaries:", taskErr);
              }
            }
          }
        } catch (err) {
          console.error("[CodeVision] open-restore: could not resume planning session:", err);
        }
      }
      dashboardPanel.bridge.postMessage({
        type: "STATE_UPDATE",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        dashboardState: {
          ...initialState,
          activeFeatureSessionId: validId,
          taskListSummary: restoredTasks,
          activeHandoffId: restoredHandoffId ?? null,
        },
      });
    }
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

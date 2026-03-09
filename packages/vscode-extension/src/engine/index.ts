import { HandoffService } from "./HandoffService.js";
import { GitService } from "./GitService.js";
import { PolicyEngine } from "./PolicyEngine.js";
import { AIRouter } from "./AIRouter.js";
import { DPLStateMachine } from "./DPLStateMachine.js";
import { PlanningSessionService } from "./PlanningSessionService.js";
import { ArtifactGenerator } from "./ArtifactGenerator.js";
import { StageStateMachine } from "./StageStateMachine.js";
import { FeatureSessionService } from "./FeatureSessionService.js";
import { SessionOrchestrator } from "./SessionOrchestrator.js";
import { LocalFeatureStore } from "./LocalFeatureStore.js";
import { RepoScanner } from "./RepoScanner.js";
import { SyncService } from "./SyncService.js";
import { ImplementerPersonaService } from "./ImplementerPersonaService.js";
import * as checklistDefaults from "./ChecklistDefaults.js";
import * as vscode from "vscode";
import { createClient } from "@supabase/supabase-js";
import type { SecretStorageService } from "../host/SecretStorageService.js";

import type { PolicyEngine as IPolicyEngine } from "../types/engine.js";

export class Engine {
  readonly handoffService: HandoffService;
  readonly gitService: GitService;
  readonly policyEngine: IPolicyEngine;
  readonly aiRouter: AIRouter;
  readonly dplStateMachine: DPLStateMachine;
  readonly planningSessionService: PlanningSessionService;
  readonly artifactGenerator: ArtifactGenerator;
  readonly stageStateMachine: StageStateMachine;
  readonly featureSessionService: FeatureSessionService;
  readonly sessionOrchestrator: SessionOrchestrator;
  readonly localFeatureStore: LocalFeatureStore;
  readonly syncService: SyncService;
  readonly implementerPersonaService: ImplementerPersonaService;
  readonly checklistDefaults: typeof checklistDefaults;

  constructor(authToken: string | null = null, secretStorage: SecretStorageService, workspaceRoot: string = "") {
    this.gitService = new GitService();
    this.handoffService = new HandoffService(this.gitService, authToken);
    this.policyEngine = new PolicyEngine();
    this.aiRouter = new AIRouter(secretStorage);
    this.dplStateMachine = new DPLStateMachine();
    this.artifactGenerator = new ArtifactGenerator(this.gitService, authToken);
    this.planningSessionService = new PlanningSessionService(
      this.aiRouter,
      this.policyEngine,
      this.dplStateMachine,
      this.gitService,
      this.artifactGenerator,
      authToken,
    );
    this.stageStateMachine = new StageStateMachine();
    this.localFeatureStore = new LocalFeatureStore(
      workspaceRoot || vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || "",
    );
    this.featureSessionService = new FeatureSessionService(
      this.aiRouter,
      this.policyEngine,
      this.stageStateMachine,
      authToken,
      this.localFeatureStore,
    );
    // Build a dedicated Supabase client for SyncService using the authToken
    let syncSupabase = null;
    if (authToken) {
      const cfg = vscode.workspace.getConfiguration("codevision");
      const url = cfg.get<string>("supabaseUrl") ?? "";
      const anonKey = cfg.get<string>("supabaseAnonKey") ?? "";
      if (url && anonKey) {
        syncSupabase = createClient(url, anonKey, {
          global: { headers: { Authorization: `Bearer ${authToken}` } },
        });
      }
    }

    this.syncService = new SyncService(
      this.localFeatureStore,
      syncSupabase,
      this.featureSessionService,
      workspaceRoot || vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || "",
    );

    const root = workspaceRoot || vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || "";
    this.implementerPersonaService = new ImplementerPersonaService(
      this.aiRouter,
      this.policyEngine,
      root,
    );

    if (syncSupabase) {
      this.gitService.setSupabaseClient(syncSupabase);
    }

    // SessionOrchestrator requires SyncService to gate task-start transitions
    // and to resume deferred reconciles on review approval (Fix 4), and GitService
    // for pre-task-start divergence check (Fix 2).
    this.sessionOrchestrator = new SessionOrchestrator(
      this.planningSessionService,
      this.featureSessionService,
      this.syncService,
      this.gitService,
    );

    this.checklistDefaults = checklistDefaults;
    console.log("[CodeVision Engine] Engine instantiated — T9 policy and DPL state machine ready.");
  }

  dispose(): void {
    this.aiRouter.dispose();
  }
}

export { RepoScanner };
export { TaskGeneratorService } from "./TaskGeneratorService.js";

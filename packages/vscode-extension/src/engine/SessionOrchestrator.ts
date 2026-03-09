import type { PlanningSessionService } from "./PlanningSessionService.js";
import type { FeatureSessionService } from "./FeatureSessionService.js";
import type { SyncService } from "./SyncService.js";
import type { GitService } from "./GitService.js";
import type { WebviewBridge } from "../host/WebviewBridge.js";
import type { FeatureSession, FeatureStage, CommitTraceMetadata } from "../types/engine.js";

export class SessionOrchestrator {
  constructor(
    private readonly planningSessionService: PlanningSessionService,
    private readonly featureSessionService: FeatureSessionService,
    private readonly syncService: SyncService,
    private readonly gitService: GitService,
  ) {}

  async startHandoffSession(handoffId: string, bridge: WebviewBridge): Promise<string> {
    return this.planningSessionService.startSession(handoffId, bridge);
  }

  async resumeHandoffSession(handoffId: string, bridge: WebviewBridge): Promise<string | null> {
    return this.planningSessionService.resumeSession(handoffId, bridge);
  }

  async createNewFeatureSession(projectId: string, orgId: string, bridge: WebviewBridge): Promise<FeatureSession> {
    return this.featureSessionService.create(projectId, orgId, bridge);
  }

  async openConvertedFeatureSession(featureId: string, bridge: WebviewBridge): Promise<FeatureSession | null> {
    return this.featureSessionService.openExistingFeatureSession(featureId, bridge);
  }

  async handleSelectStage(sessionId: string, targetStage: FeatureStage, bridge: WebviewBridge): Promise<void> {
    return this.featureSessionService.selectStage(sessionId, targetStage, bridge);
  }

  /**
   * Advance the current feature session stage. Before allowing a transition
   * into the "tasks" stage, the sync-blocked gate is checked so no new task
   * execution can start while unresolved conflicts exist (Fix 4). A pre-task-start
   * divergence check emits REBASE_REQUIRED and halts when the branch is diverged (Fix 2).
   */
  async handleAdvanceStage(sessionId: string, bridge: WebviewBridge): Promise<void> {
    const session = this.featureSessionService.getSession(sessionId);

    if (session) {
      const stageOrder: FeatureStage[] = ["chronicle", "prd", "erd", "spec", "tasks"];
      const currentIdx = stageOrder.indexOf(session.currentStage);
      const nextStage = currentIdx >= 0 ? stageOrder[currentIdx + 1] : undefined;

      if (nextStage === "tasks") {
        const report = await this.gitService.checkDivergence(session.featureId);
        if (report.hasDivergence) {
          bridge.postMessage({
            type: "REBASE_REQUIRED",
            requestId: crypto.randomUUID(),
            timestamp: Date.now(),
            featureId: session.featureId,
            divergedCommitCount: report.divergedFiles.length || 1,
            divergedFiles: report.divergedFiles,
          });
          bridge.postMessage({
            type: "STAGE_LOCK_STATE",
            requestId: crypto.randomUUID(),
            timestamp: Date.now(),
            stages: [],
            currentStage: session.currentStage,
            blocked: true,
            blockedReason: "Branch has diverged from upstream. Resolve rebase before starting tasks.",
          });
          return;
        }
      }

      if (nextStage === "tasks" && this.syncService.isSyncBlocked()) {
        bridge.postMessage({
          type: "STAGE_LOCK_STATE",
          requestId: crypto.randomUUID(),
          timestamp: Date.now(),
          stages: [],
          currentStage: session.currentStage,
          blocked: true,
          blockedReason: "Sync conflicts must be resolved before starting tasks.",
        });
        return;
      }

      // When a review-ready task advances (leaves review state), notify SyncService
      // so any deferred reconcile can resume (Fix 4).
      if (session.currentStage === "tasks" && session.taskLifecycleState === "review_ready") {
        this.featureSessionService.setTaskLifecycleState(sessionId, "idle");
        this.syncService.onTaskReviewApproved();
      }
    }

    return this.featureSessionService.advanceStage(sessionId, bridge);
  }

  async sendPlanningMessage(sessionId: string, message: string, bridge: WebviewBridge): Promise<void> {
    const featureSession = this.featureSessionService.getSession(sessionId);
    if (featureSession) {
      // Feature session AI flow — stub for T10 extension
      console.log(`[CodeVision] SessionOrchestrator: feature session message stub — sessionId=${sessionId}`);
      return;
    }
    return this.planningSessionService.sendMessage(sessionId, message, bridge);
  }

  async generateArtifacts(
    sessionId: string,
    acknowledgedAssumptions: string[] | undefined,
    bridge: WebviewBridge,
  ): Promise<void> {
    return this.planningSessionService.generateArtifacts(sessionId, acknowledgedAssumptions, bridge);
  }

  /**
   * Commits approved-task files with full trace metadata (T15). Use this for all
   * approved-task commits (not handoff or scaffolding). Builds CommitTraceMetadata
   * from the feature session state; throws if trace is incomplete.
   */
  async commitApprovedTaskFiles(
    sessionId: string,
    specId: string,
    taskId: string,
    files: Array<{ path: string; content: string }>,
    baseMessage: string,
    engineerId: string,
    policyProfile: import("../types/engine.js").PolicyProfile,
  ): Promise<string> {
    const session = this.featureSessionService.getSession(sessionId);
    if (!session) {
      throw new Error(`Session not found: ${sessionId}. Cannot commit approved-task files without an active feature session.`);
    }
    const trace: CommitTraceMetadata = {
      chronicleId: session.remoteIds?.chronicleId ?? "",
      prdId: session.remoteIds?.prdId ?? "",
      erdId: session.remoteIds?.erdId ?? "",
      specId,
      taskId,
      engineerId,
      policyProfile,
      orgId: session.orgId,
      projectId: session.projectId,
    };
    return this.gitService.commitTaskFiles(files, baseMessage, trace);
  }
}

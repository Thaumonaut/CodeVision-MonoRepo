import type { PlanningSessionService } from "./PlanningSessionService.js";
import type { FeatureSessionService } from "./FeatureSessionService.js";
import type { SyncService } from "./SyncService.js";
import type { WebviewBridge } from "../host/WebviewBridge.js";
import type { FeatureSession, FeatureStage } from "../types/engine.js";

export class SessionOrchestrator {
  constructor(
    private readonly planningSessionService: PlanningSessionService,
    private readonly featureSessionService: FeatureSessionService,
    private readonly syncService: SyncService,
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

  async handleSelectStage(sessionId: string, targetStage: FeatureStage, bridge: WebviewBridge): Promise<void> {
    return this.featureSessionService.selectStage(sessionId, targetStage, bridge);
  }

  /**
   * Advance the current feature session stage. Before allowing a transition
   * into the "tasks" stage, the sync-blocked gate is checked so no new task
   * execution can start while unresolved conflicts exist (Fix 4).
   */
  async handleAdvanceStage(sessionId: string, bridge: WebviewBridge): Promise<void> {
    const session = this.featureSessionService.getSession(sessionId);

    if (session) {
      const stageOrder: FeatureStage[] = ["chronicle", "prd", "erd", "spec", "tasks"];
      const currentIdx = stageOrder.indexOf(session.currentStage);
      const nextStage = currentIdx >= 0 ? stageOrder[currentIdx + 1] : undefined;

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
}

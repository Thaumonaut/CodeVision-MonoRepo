import type {
  FeatureStage,
  FeatureSession,
  StageTransitionResult,
} from "../types/engine.js";
import type { StageLockInfo } from "../types/rpc.js";

export const STAGE_ORDER: FeatureStage[] = ["chronicle", "prd", "erd", "spec", "tasks"];

export class StageStateMachine {
  canTransitionTo(targetStage: FeatureStage, session: FeatureSession): StageTransitionResult {
    const targetIndex = STAGE_ORDER.indexOf(targetStage);
    if (targetIndex === -1) {
      return { allowed: false, blockedReason: `Unknown stage: ${targetStage}` };
    }

    const profile = session.policyProfileSnapshot;

    for (let i = 0; i < targetIndex; i++) {
      const stage = STAGE_ORDER[i];
      if (session.stageStatuses[stage] !== "approved") {
        if (profile === "relaxed") {
          // Soft-block: inform but allow continuation
          return {
            allowed: false,
            blockedReason: `${stage} not yet approved — approve it first or continue in relaxed mode`,
          };
        }
        return { allowed: false, blockedReason: `${stage} not yet approved` };
      }
    }

    return { allowed: true };
  }

  buildStageLockInfos(session: FeatureSession): StageLockInfo[] {
    return STAGE_ORDER.map(stage => {
      let status: "locked" | "active" | "approved";
      if (stage === session.currentStage) {
        status = "active";
      } else if (session.stageStatuses[stage] === "approved") {
        status = "approved";
      } else {
        status = "locked";
      }
      return { stage, status };
    });
  }

  advanceStage(session: FeatureSession): {
    nextSession: FeatureSession;
    result: StageTransitionResult;
  } {
    const currentIndex = STAGE_ORDER.indexOf(session.currentStage);
    if (currentIndex === -1 || currentIndex >= STAGE_ORDER.length - 1) {
      return {
        nextSession: session,
        result: { allowed: false, blockedReason: "Already at the final stage" },
      };
    }

    const nextStage = STAGE_ORDER[currentIndex + 1];
    const result = this.canTransitionTo(nextStage, session);

    if (!result.allowed) {
      return { nextSession: session, result };
    }

    const nextSession: FeatureSession = {
      ...session,
      currentStage: nextStage,
      stageStatuses: {
        ...session.stageStatuses,
        [session.currentStage]: "approved",
      },
    };

    return { nextSession, result: { allowed: true } };
  }
}

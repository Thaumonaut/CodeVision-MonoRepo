import type {
  PolicyEngine as IPolicyEngine,
  PolicyTransition,
  PolicyProfile,
  PolicyGateResult,
  GateContext,
  ConsentTier,
  ConsentDecision,
  EditBlock,
} from "../types/engine.js";
import type { DashboardState } from "../types/rpc.js";

const RED_ACTIONS = new Set([
  "file_delete",
  "schema_migration",
  "auth_change",
  "payment_logic",
  "destructive_refactor",
  "security_change",
]);

const YELLOW_ACTIONS = new Set([
  "dependency_change",
  "config_edit",
  "api_modification",
  "file_create",
  "type_change",
]);

const GREEN_ACTIONS = new Set([
  "format",
  "comment",
  "docstring",
  "test_add",
  "import_reorder",
  "lint_fix",
]);

export class PolicyEngine implements IPolicyEngine {
  evaluateGate(
    transition: PolicyTransition,
    profile: PolicyProfile,
    context?: GateContext,
  ): PolicyGateResult {
    switch (transition) {
      case "erd_spec_generation": {
        if (context?.hasApprovedDocuments) {
          return {
            allowed: true,
            severity: "none",
            message: "",
            requiresAcknowledgment: false,
          };
        }
        if (profile === "strict") {
          return {
            allowed: false,
            severity: "hard",
            message: "ERD spec generation requires approved CHR and PRD documents.",
            requiresAcknowledgment: false,
          };
        }
        if (profile === "balanced") {
          return {
            allowed: false,
            severity: "soft",
            message: "Reconciliation required before ERD spec generation.",
            requiresAcknowledgment: true,
          };
        }
        return {
          allowed: true,
          severity: "warning",
          message: "Proceeding without approved documents.",
          requiresAcknowledgment: false,
        };
      }

      case "task_start": {
        const isDiverged = context?.isDiverged ?? false;
        if (isDiverged && (profile === "strict" || profile === "balanced")) {
          return {
            allowed: false,
            severity: "hard",
            message: "Cannot start task on a diverged branch.",
            requiresAcknowledgment: false,
          };
        }
        if (isDiverged && profile === "relaxed") {
          return {
            allowed: true,
            severity: "warning",
            message: "Branch is diverged. Proceeding with caution.",
            requiresAcknowledgment: false,
          };
        }
        return {
          allowed: true,
          severity: "none",
          message: "",
          requiresAcknowledgment: false,
        };
      }

      case "task_start_on_reconciling_branch": {
        return {
          allowed: false,
          severity: "hard",
          message: "Cannot start a task while the branch is reconciling.",
          requiresAcknowledgment: false,
        };
      }

      case "dpl_exit": {
        const checklistComplete = context?.checklistComplete ?? false;
        const aiReady = context?.aiReady ?? false;

        if (checklistComplete && aiReady) {
          return {
            allowed: true,
            severity: "none",
            message: "",
            requiresAcknowledgment: false,
          };
        }
        if (profile === "strict" || profile === "balanced") {
          return {
            allowed: false,
            severity: "hard",
            message: "Checklist incomplete or AI readiness signal is not ready.",
            requiresAcknowledgment: false,
          };
        }
        return {
          allowed: false,
          severity: "soft",
          message: "Checklist incomplete or AI not ready. Acknowledge to proceed.",
          requiresAcknowledgment: true,
        };
      }

      case "post_reconciliation_continuation": {
        if (profile === "strict") {
          return {
            allowed: false,
            severity: "hard",
            message: "A new branch is required after reconciliation.",
            requiresAcknowledgment: false,
          };
        }
        if (profile === "balanced") {
          return {
            allowed: false,
            severity: "soft",
            message: "A marker commit on the same branch is recommended.",
            requiresAcknowledgment: true,
          };
        }
        return {
          allowed: true,
          severity: "none",
          message: "",
          requiresAcknowledgment: false,
        };
      }
    }
  }

  classifyActionTier(actionType: string): ConsentTier {
    if (RED_ACTIONS.has(actionType)) return "red";
    if (YELLOW_ACTIONS.has(actionType)) return "yellow";
    if (GREEN_ACTIONS.has(actionType)) return "green";
    return "yellow";
  }

  isHardBlocked(state: DashboardState, profile: PolicyProfile): boolean {
    if (profile === "relaxed") return false;
    if (state.branchStatus?.isReconciling === true) return true;
    if (state.branchStatus?.isDiverged === true) return true;
    if (state.activeHandoffStatus === "reconciling") return true;
    return false;
  }

  resolveConsentDecision(tier: ConsentTier, profile: PolicyProfile): ConsentDecision {
    if (tier === "red") {
      return { tier, autoApply: false, requiresExplicitReview: true, batchInPanel: false, requiresRationale: true };
    }

    if (tier === "yellow") {
      if (profile === "relaxed") {
        return { tier, autoApply: false, requiresExplicitReview: false, batchInPanel: false, requiresRationale: false };
      }
      if (profile === "balanced") {
        return { tier, autoApply: false, requiresExplicitReview: true, batchInPanel: false, requiresRationale: false };
      }
      return { tier, autoApply: false, requiresExplicitReview: true, batchInPanel: false, requiresRationale: true };
    }

    // green
    if (profile === "relaxed") {
      return { tier, autoApply: true, requiresExplicitReview: false, batchInPanel: false, requiresRationale: false };
    }
    if (profile === "balanced") {
      return { tier, autoApply: false, requiresExplicitReview: false, batchInPanel: true, requiresRationale: false };
    }
    return { tier, autoApply: false, requiresExplicitReview: true, batchInPanel: false, requiresRationale: false };
  }

  resolveHighestTier(blocks: EditBlock[]): ConsentTier {
    if (blocks.length === 0) return "green";
    let highest: ConsentTier = "green";
    for (const block of blocks) {
      const tier = this.classifyActionTier(block.action_type);
      if (tier === "red") return "red";
      if (tier === "yellow") highest = "yellow";
    }
    return highest;
  }
}

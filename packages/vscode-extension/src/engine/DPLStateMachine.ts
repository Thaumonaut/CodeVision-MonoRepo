import type {
  DPLState,
  DPLPhase,
  DPLChecklistItem,
  PolicyProfile,
  PolicyGateResult,
} from "../types/engine.js";

type SupabaseClient = {
  from(table: string): {
    upsert(data: Record<string, unknown>): Promise<{ error: unknown }>;
    update(data: Record<string, unknown>): {
      eq(column: string, value: unknown): Promise<{ error: unknown }>;
    };
    select(columns?: string): {
      eq(column: string, value: unknown): Promise<{ data: Record<string, unknown>[] | null; error: unknown }>;
    };
  };
};

const PHASE_ORDER: DPLPhase[] = [
  "intent",
  "dialogue",
  "assumption_extraction",
  "constraint_validation",
  "artifact_draft",
  "human_review",
  "approved",
];

export class DPLStateMachine {
  advance(
    state: DPLState,
    profile: PolicyProfile,
    options?: { explicitApproval?: boolean; userAcknowledged?: boolean },
  ): { nextState: DPLState; gateResult: PolicyGateResult } {
    const currentIndex = PHASE_ORDER.indexOf(state.phase);
    const nextPhase = PHASE_ORDER[currentIndex + 1] as DPLPhase | undefined;

    if (!nextPhase) {
      return {
        nextState: state,
        gateResult: {
          allowed: false,
          severity: "hard",
          message: "Already at the final phase.",
          requiresAcknowledgment: false,
        },
      };
    }

    if (state.phase === "human_review" && nextPhase === "approved") {
      if (options?.explicitApproval !== true) {
        return {
          nextState: state,
          gateResult: {
            allowed: false,
            severity: "hard",
            message: "Transition from human_review to approved requires explicit user approval.",
            requiresAcknowledgment: false,
          },
        };
      }
    }

    if (state.phase === "constraint_validation") {
      const gateResult = this._gateConstraintValidation(state, profile);
      if (!gateResult.allowed) {
        if (
          profile === "relaxed" &&
          gateResult.requiresAcknowledgment &&
          options?.userAcknowledged === true
        ) {
          // Relaxed override: user has explicitly acknowledged the soft-block;
          // allow the constraint_validation -> artifact_draft transition.
        } else {
          return { nextState: state, gateResult };
        }
      }
    }

    return {
      nextState: { ...state, phase: nextPhase },
      gateResult: { allowed: true, severity: "none", message: "", requiresAcknowledgment: false },
    };
  }

  private _gateConstraintValidation(state: DPLState, profile: PolicyProfile): PolicyGateResult {
    const hasIncompleteRequired = state.checklist.some(
      (item) => item.required && !item.complete,
    );
    const aiNotReady = state.aiReadinessSignal === "not_ready";

    if (hasIncompleteRequired || aiNotReady) {
      if (profile === "strict" || profile === "balanced") {
        return {
          allowed: false,
          severity: "hard",
          message: "All required checklist items must be complete and AI must be ready.",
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

    return { allowed: true, severity: "none", message: "", requiresAcknowledgment: false };
  }

  setAIReadinessSignal(
    state: DPLState,
    signal: "ready" | "not_ready" | "pending",
  ): DPLState {
    return { ...state, aiReadinessSignal: signal };
  }

  requestExit(
    state: DPLState,
    profile: PolicyProfile,
    userAcknowledged?: boolean,
  ): PolicyGateResult {
    const hasIncompleteRequired = state.checklist.some(
      (item) => item.required && !item.complete,
    );
    const aiNotReady = state.aiReadinessSignal === "not_ready";

    if (hasIncompleteRequired || aiNotReady) {
      if (profile === "strict" || profile === "balanced") {
        return {
          allowed: false,
          severity: "hard",
          message: "Cannot exit: required checklist items are incomplete or AI is not ready.",
          requiresAcknowledgment: false,
        };
      }
      if (userAcknowledged === true) {
        return { allowed: true, severity: "none", message: "", requiresAcknowledgment: false };
      }
      return {
        allowed: false,
        severity: "soft",
        message: "Checklist incomplete or AI not ready. Acknowledge to exit anyway.",
        requiresAcknowledgment: true,
      };
    }

    return { allowed: true, severity: "none", message: "", requiresAcknowledgment: false };
  }

  restart(sessionId: string): DPLState {
    return {
      phase: "intent",
      checklist: [],
      openAssumptions: [],
      aiReadinessSignal: "pending",
      sessionId,
    };
  }

  updateChecklist(state: DPLState, itemId: string, complete: boolean): DPLState {
    return {
      ...state,
      checklist: state.checklist.map((item) =>
        item.id === itemId ? { ...item, complete } : item,
      ),
    };
  }

  async persist(state: DPLState, supabaseClient: SupabaseClient): Promise<void> {
    const { error } = await supabaseClient
      .from("chat_sessions")
      .update({
        loop_phase: state.phase,
        open_assumptions: state.openAssumptions,
        updated_at: new Date().toISOString(),
      })
      .eq("id", state.sessionId);

    if (error) {
      throw new Error(`Failed to persist DPL state: ${String(error)}`);
    }
  }

  async restore(
    sessionId: string,
    supabaseClient: SupabaseClient,
  ): Promise<DPLState | null> {
    const { data, error } = await supabaseClient
      .from("chat_sessions")
      .select("loop_phase, open_assumptions")
      .eq("id", sessionId);

    if (error) {
      throw new Error(`Failed to restore DPL state: ${String(error)}`);
    }

    if (!data || data.length === 0) return null;

    const row = data[0];
    return {
      phase: (row["loop_phase"] as DPLPhase) ?? "intent",
      checklist: [],
      openAssumptions: (row["open_assumptions"] as string[]) ?? [],
      aiReadinessSignal: "pending",
      sessionId,
    };
  }
}

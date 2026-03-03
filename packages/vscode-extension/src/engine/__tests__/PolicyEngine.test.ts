import { describe, it, expect } from "vitest";
import { PolicyEngine } from "../PolicyEngine.js";
import { DPLStateMachine } from "../DPLStateMachine.js";
import type { EditBlock, DPLState } from "../../types/engine.js";
import type { DashboardState } from "../../types/rpc.js";

const engine = new PolicyEngine();
const dpl = new DPLStateMachine();

// ---------------------------------------------------------------------------
// evaluateGate
// ---------------------------------------------------------------------------

describe("evaluateGate", () => {
  // erd_spec_generation — unapproved documents
  it("erd_spec_generation + strict + no approved docs → hard block", () => {
    const result = engine.evaluateGate("erd_spec_generation", "strict");
    expect(result.allowed).toBe(false);
    expect(result.severity).toBe("hard");
  });

  it("erd_spec_generation + strict + hasApprovedDocuments: false → hard block", () => {
    const result = engine.evaluateGate("erd_spec_generation", "strict", { hasApprovedDocuments: false });
    expect(result.allowed).toBe(false);
    expect(result.severity).toBe("hard");
  });

  it("erd_spec_generation + balanced + no approved docs → soft block", () => {
    const result = engine.evaluateGate("erd_spec_generation", "balanced");
    expect(result.allowed).toBe(false);
    expect(result.severity).toBe("soft");
  });

  it("erd_spec_generation + relaxed + no approved docs → warning (allowed)", () => {
    const result = engine.evaluateGate("erd_spec_generation", "relaxed");
    expect(result.allowed).toBe(true);
    expect(result.severity).toBe("warning");
  });

  // erd_spec_generation — approved documents present
  it("erd_spec_generation + strict + hasApprovedDocuments → allowed", () => {
    const result = engine.evaluateGate("erd_spec_generation", "strict", { hasApprovedDocuments: true });
    expect(result.allowed).toBe(true);
    expect(result.severity).toBe("none");
  });

  it("erd_spec_generation + balanced + hasApprovedDocuments → allowed", () => {
    const result = engine.evaluateGate("erd_spec_generation", "balanced", { hasApprovedDocuments: true });
    expect(result.allowed).toBe(true);
    expect(result.severity).toBe("none");
  });

  it("erd_spec_generation + relaxed + hasApprovedDocuments → allowed", () => {
    const result = engine.evaluateGate("erd_spec_generation", "relaxed", { hasApprovedDocuments: true });
    expect(result.allowed).toBe(true);
    expect(result.severity).toBe("none");
  });

  // task_start
  it("task_start + strict + isDiverged → hard block", () => {
    const result = engine.evaluateGate("task_start", "strict", { isDiverged: true });
    expect(result.allowed).toBe(false);
    expect(result.severity).toBe("hard");
  });

  it("task_start + relaxed + isDiverged → warning (allowed)", () => {
    const result = engine.evaluateGate("task_start", "relaxed", { isDiverged: true });
    expect(result.allowed).toBe(true);
    expect(result.severity).toBe("warning");
  });

  // task_start_on_reconciling_branch
  it("task_start_on_reconciling_branch + strict → hard block", () => {
    const result = engine.evaluateGate("task_start_on_reconciling_branch", "strict");
    expect(result.allowed).toBe(false);
    expect(result.severity).toBe("hard");
  });

  it("task_start_on_reconciling_branch + balanced → hard block", () => {
    const result = engine.evaluateGate("task_start_on_reconciling_branch", "balanced");
    expect(result.allowed).toBe(false);
    expect(result.severity).toBe("hard");
  });

  it("task_start_on_reconciling_branch + relaxed → hard block", () => {
    const result = engine.evaluateGate("task_start_on_reconciling_branch", "relaxed");
    expect(result.allowed).toBe(false);
    expect(result.severity).toBe("hard");
  });

  // dpl_exit
  it("dpl_exit + strict → hard block", () => {
    const result = engine.evaluateGate("dpl_exit", "strict");
    expect(result.allowed).toBe(false);
    expect(result.severity).toBe("hard");
  });

  it("dpl_exit + balanced → hard block", () => {
    const result = engine.evaluateGate("dpl_exit", "balanced");
    expect(result.allowed).toBe(false);
    expect(result.severity).toBe("hard");
  });

  it("dpl_exit + relaxed → soft block with acknowledgment", () => {
    const result = engine.evaluateGate("dpl_exit", "relaxed");
    expect(result.allowed).toBe(false);
    expect(result.severity).toBe("soft");
    expect(result.requiresAcknowledgment).toBe(true);
  });

  // post_reconciliation_continuation
  it("post_reconciliation_continuation + strict → hard block", () => {
    const result = engine.evaluateGate("post_reconciliation_continuation", "strict");
    expect(result.allowed).toBe(false);
    expect(result.severity).toBe("hard");
  });

  it("post_reconciliation_continuation + balanced → soft block", () => {
    const result = engine.evaluateGate("post_reconciliation_continuation", "balanced");
    expect(result.allowed).toBe(false);
    expect(result.severity).toBe("soft");
  });

  it("post_reconciliation_continuation + relaxed → allowed", () => {
    const result = engine.evaluateGate("post_reconciliation_continuation", "relaxed");
    expect(result.allowed).toBe(true);
    expect(result.severity).toBe("none");
  });
});

// ---------------------------------------------------------------------------
// isHardBlocked
// ---------------------------------------------------------------------------

describe("isHardBlocked", () => {
  const makeState = (overrides: Partial<DashboardState> = {}): DashboardState => ({
    initialized: true,
    activeHandoffId: "handoff-1",
    taskListSummary: [],
    ...overrides,
  });

  it("strict + reconciling branch → hard blocked", () => {
    const state = makeState({ branchStatus: { isReconciling: true, isDiverged: false } });
    expect(engine.isHardBlocked(state, "strict")).toBe(true);
  });

  it("balanced + reconciling branch → hard blocked", () => {
    const state = makeState({ branchStatus: { isReconciling: true, isDiverged: false } });
    expect(engine.isHardBlocked(state, "balanced")).toBe(true);
  });

  it("strict + diverged branch → hard blocked", () => {
    const state = makeState({ branchStatus: { isReconciling: false, isDiverged: true } });
    expect(engine.isHardBlocked(state, "strict")).toBe(true);
  });

  it("strict + activeHandoffStatus reconciling → hard blocked", () => {
    const state = makeState({ activeHandoffStatus: "reconciling" });
    expect(engine.isHardBlocked(state, "strict")).toBe(true);
  });

  it("relaxed + reconciling branch → not blocked", () => {
    const state = makeState({ branchStatus: { isReconciling: true, isDiverged: false } });
    expect(engine.isHardBlocked(state, "relaxed")).toBe(false);
  });

  it("strict + clean branch + no reconciling status → not blocked", () => {
    const state = makeState({ branchStatus: { isReconciling: false, isDiverged: false } });
    expect(engine.isHardBlocked(state, "strict")).toBe(false);
  });

  it("balanced + no branchStatus → not blocked", () => {
    const state = makeState();
    expect(engine.isHardBlocked(state, "balanced")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// classifyActionTier
// ---------------------------------------------------------------------------

describe("classifyActionTier", () => {
  it("format → green", () => expect(engine.classifyActionTier("format")).toBe("green"));
  it("comment → green", () => expect(engine.classifyActionTier("comment")).toBe("green"));
  it("docstring → green", () => expect(engine.classifyActionTier("docstring")).toBe("green"));
  it("test_add → green", () => expect(engine.classifyActionTier("test_add")).toBe("green"));
  it("import_reorder → green", () => expect(engine.classifyActionTier("import_reorder")).toBe("green"));

  it("dependency_change → yellow", () => expect(engine.classifyActionTier("dependency_change")).toBe("yellow"));
  it("config_edit → yellow", () => expect(engine.classifyActionTier("config_edit")).toBe("yellow"));
  it("api_modification → yellow", () => expect(engine.classifyActionTier("api_modification")).toBe("yellow"));
  it("file_create → yellow", () => expect(engine.classifyActionTier("file_create")).toBe("yellow"));
  it("type_change → yellow", () => expect(engine.classifyActionTier("type_change")).toBe("yellow"));

  it("file_delete → red", () => expect(engine.classifyActionTier("file_delete")).toBe("red"));
  it("schema_migration → red", () => expect(engine.classifyActionTier("schema_migration")).toBe("red"));
  it("auth_change → red", () => expect(engine.classifyActionTier("auth_change")).toBe("red"));
  it("payment_logic → red", () => expect(engine.classifyActionTier("payment_logic")).toBe("red"));
  it("security_change → red", () => expect(engine.classifyActionTier("security_change")).toBe("red"));
});

// ---------------------------------------------------------------------------
// resolveHighestTier
// ---------------------------------------------------------------------------

describe("resolveHighestTier", () => {
  const makeBlock = (action_type: string): EditBlock => ({
    id: action_type,
    action_type,
    files: [],
    description: "",
  });

  it("all green blocks → 'green'", () => {
    const blocks = [makeBlock("format"), makeBlock("comment"), makeBlock("docstring")];
    expect(engine.resolveHighestTier(blocks)).toBe("green");
  });

  it("green + yellow blocks → 'yellow'", () => {
    const blocks = [makeBlock("format"), makeBlock("dependency_change"), makeBlock("comment")];
    expect(engine.resolveHighestTier(blocks)).toBe("yellow");
  });

  it("green + yellow + red → 'red' (short-circuit)", () => {
    const blocks = [makeBlock("format"), makeBlock("config_edit"), makeBlock("file_delete"), makeBlock("comment")];
    expect(engine.resolveHighestTier(blocks)).toBe("red");
  });
});

// ---------------------------------------------------------------------------
// DPLStateMachine
// ---------------------------------------------------------------------------

describe("DPLStateMachine", () => {
  const makeState = (overrides: Partial<DPLState> = {}): DPLState => ({
    phase: "intent",
    checklist: [],
    openAssumptions: [],
    aiReadinessSignal: "pending",
    sessionId: "test-session",
    ...overrides,
  });

  it("requestExit strict + incomplete required item → hard block", () => {
    const state = makeState({
      checklist: [{ id: "item1", label: "Item 1", complete: false, required: true }],
      aiReadinessSignal: "ready",
    });
    const result = dpl.requestExit(state, "strict");
    expect(result.allowed).toBe(false);
    expect(result.severity).toBe("hard");
  });

  it("requestExit relaxed + incomplete required item + userAcknowledged: false → soft block", () => {
    const state = makeState({
      checklist: [{ id: "item1", label: "Item 1", complete: false, required: true }],
      aiReadinessSignal: "ready",
    });
    const result = dpl.requestExit(state, "relaxed", false);
    expect(result.allowed).toBe(false);
    expect(result.severity).toBe("soft");
    expect(result.requiresAcknowledgment).toBe(true);
  });

  it("requestExit relaxed + incomplete required item + userAcknowledged: true → allowed", () => {
    const state = makeState({
      checklist: [{ id: "item1", label: "Item 1", complete: false, required: true }],
      aiReadinessSignal: "ready",
    });
    const result = dpl.requestExit(state, "relaxed", true);
    expect(result.allowed).toBe(true);
  });

  it("restart from artifact_draft → returns state with phase 'intent'", () => {
    const result = dpl.restart("any-session-id");
    expect(result.phase).toBe("intent");
    expect(result.sessionId).toBe("any-session-id");
    expect(result.checklist).toHaveLength(0);
    expect(result.aiReadinessSignal).toBe("pending");
  });

  // human_review → approved gating
  it("advance from human_review without explicitApproval → hard block", () => {
    const state = makeState({ phase: "human_review" });
    const { nextState, gateResult } = dpl.advance(state, "balanced");
    expect(gateResult.allowed).toBe(false);
    expect(gateResult.severity).toBe("hard");
    expect(nextState.phase).toBe("human_review");
  });

  it("advance from human_review with explicitApproval: false → hard block", () => {
    const state = makeState({ phase: "human_review" });
    const { nextState, gateResult } = dpl.advance(state, "balanced", { explicitApproval: false });
    expect(gateResult.allowed).toBe(false);
    expect(gateResult.severity).toBe("hard");
    expect(nextState.phase).toBe("human_review");
  });

  it("advance from human_review with explicitApproval: true → approved", () => {
    const state = makeState({ phase: "human_review" });
    const { nextState, gateResult } = dpl.advance(state, "balanced", { explicitApproval: true });
    expect(gateResult.allowed).toBe(true);
    expect(nextState.phase).toBe("approved");
  });

  it("advance from human_review with explicitApproval: true + strict profile → approved", () => {
    const state = makeState({ phase: "human_review" });
    const { nextState, gateResult } = dpl.advance(state, "strict", { explicitApproval: true });
    expect(gateResult.allowed).toBe(true);
    expect(nextState.phase).toBe("approved");
  });

  // persist() — update-only behavior
  it("persist uses update, not upsert, to avoid partial-row inserts", async () => {
    const updateCalls: Array<{ data: Record<string, unknown>; eqColumn: string; eqValue: unknown }> = [];
    const mockClient = {
      from: (_table: string) => ({
        upsert: (_data: Record<string, unknown>) => {
          throw new Error("upsert should not be called");
        },
        update: (data: Record<string, unknown>) => ({
          eq: (column: string, value: unknown) => {
            updateCalls.push({ data, eqColumn: column, eqValue: value });
            return Promise.resolve({ error: null });
          },
        }),
        select: (_columns?: string) => ({
          eq: (_column: string, _value: unknown) =>
            Promise.resolve({ data: null, error: null }),
        }),
      }),
    };

    const state = makeState({ phase: "artifact_draft", sessionId: "sess-123" });
    await dpl.persist(state, mockClient);

    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0].eqColumn).toBe("id");
    expect(updateCalls[0].eqValue).toBe("sess-123");
    expect(updateCalls[0].data).toMatchObject({ loop_phase: "artifact_draft" });
    expect(updateCalls[0].data).not.toHaveProperty("id");
  });

  it("persist throws when the update returns an error", async () => {
    const mockClient = {
      from: (_table: string) => ({
        upsert: (_data: Record<string, unknown>) => Promise.resolve({ error: null }),
        update: (_data: Record<string, unknown>) => ({
          eq: (_column: string, _value: unknown) =>
            Promise.resolve({ error: new Error("row not found") }),
        }),
        select: (_columns?: string) => ({
          eq: (_column: string, _value: unknown) =>
            Promise.resolve({ data: null, error: null }),
        }),
      }),
    };

    const state = makeState({ phase: "intent", sessionId: "missing-sess" });
    await expect(dpl.persist(state, mockClient)).rejects.toThrow("Failed to persist DPL state");
  });
});

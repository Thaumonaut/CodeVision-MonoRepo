// ---------------------------------------------------------------------------
// Engine service interfaces — defines the contract that T8–T15 implementations
// must satisfy. The stub implementations in src/engine/ satisfy these interfaces
// with not-implemented stubs.
// ---------------------------------------------------------------------------

import type { DashboardState, HandoffPackageSummary } from "./rpc.js";

// ---------------------------------------------------------------------------
// Supporting types
// ---------------------------------------------------------------------------

export type PolicyProfile = "strict" | "balanced" | "relaxed";

export type ConsentTier = "green" | "yellow" | "red";

export type AIPersona = "planner" | "implementer" | "reviewer" | "git_steward";

export interface HandoffFile {
  path: string;
  content: string;
}

export interface HandoffActivationResult {
  success: boolean;
  handoffId: string;
  branchName: string | null;
  error?: string;
}

export interface BranchStatus {
  name: string;
  isClean: boolean;
  ahead: number;
  behind: number;
}

export interface DivergenceReport {
  hasDivergence: boolean;
  affectedTaskIds: string[];
  divergedFiles: string[];
}

export type PolicyTransition =
  | "erd_spec_generation"
  | "task_start"
  | "task_start_on_reconciling_branch"
  | "dpl_exit"
  | "post_reconciliation_continuation";

export interface PolicyGateResult {
  allowed: boolean;
  severity: "hard" | "soft" | "warning" | "none";
  message: string;
  requiresAcknowledgment: boolean;
}

export interface AIContext {
  workspaceRoot: string;
  handoffId?: string;
  relevantFiles?: string[];
  additionalContext?: Record<string, unknown>;
}

export interface AIProvider {
  name: string;
  model: string;
}

export interface AIResponse {
  content: string;
  tokensUsed: number;
  provider: AIProvider;
}

// ---------------------------------------------------------------------------
// DPL types
// ---------------------------------------------------------------------------

export type DPLPhase =
  | "intent"
  | "dialogue"
  | "assumption_extraction"
  | "constraint_validation"
  | "artifact_draft"
  | "human_review"
  | "approved";

export interface DPLChecklistItem {
  id: string;
  label: string;
  complete: boolean;
  required: boolean;
}

export interface DPLState {
  phase: DPLPhase;
  checklist: DPLChecklistItem[];
  openAssumptions: string[];
  aiReadinessSignal: "ready" | "not_ready" | "pending";
  sessionId: string;
}

export interface ChecklistRequirement {
  itemId: string;
  description: string;
  required: boolean;
}

export interface EditBlock {
  id: string;
  action_type: string;
  files: string[];
  description: string;
}

export interface ConsentDecision {
  tier: ConsentTier;
  requiresExplicitReview: boolean;
  autoApply: boolean;
  requiresRationale: boolean;
  batchInPanel: boolean;
}

// ---------------------------------------------------------------------------
// Service interfaces
// ---------------------------------------------------------------------------

export interface HandoffService {
  activateHandoff(handoffId: string): Promise<HandoffActivationResult>;
  getQueuedHandoffs(): Promise<HandoffPackageSummary[]>;
  getHandoffVersion(handoffId: string): Promise<number>;
}

export interface GitService {
  createERDBranch(featureSlug: string, erdId: string, handoffVersion: number): Promise<void>;
  commitHandoffFiles(handoffId: string, files: HandoffFile[]): Promise<string>;
  getCurrentBranchStatus(): Promise<BranchStatus>;
  detectDivergence(): Promise<DivergenceReport>;
}

export interface GateContext {
  hasApprovedDocuments?: boolean;
  isDiverged?: boolean;
}

export interface PolicyEngine {
  evaluateGate(transition: PolicyTransition, profile: PolicyProfile, context?: GateContext): PolicyGateResult;
  classifyActionTier(actionType: string): ConsentTier;
  isHardBlocked(state: DashboardState, profile: PolicyProfile): boolean;
  resolveConsentDecision(tier: ConsentTier, profile: PolicyProfile): ConsentDecision;
  resolveHighestTier(blocks: EditBlock[]): ConsentTier;
}

export interface AIRouter {
  call(persona: AIPersona, prompt: string, context: AIContext): Promise<AIResponse>;
  getProviderForPersona(persona: AIPersona): AIProvider;
}

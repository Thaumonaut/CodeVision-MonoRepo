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

// ---------------------------------------------------------------------------
// Branch lifecycle + governed naming (T15)
// ---------------------------------------------------------------------------

export type BranchLifecycleState =
  | "pending"
  | "activating"
  | "active"
  | "reconciling"
  | "merged"
  | "failed";

export interface BranchStateFile {
  featureId: string;
  branchName: string;
  state: BranchLifecycleState;
  updatedAt: string;
}

export interface CommitTraceMetadata {
  chronicleId: string;
  prdId: string;
  erdId: string;
  specId: string;
  taskId: string;
  engineerId: string;
  policyProfile: PolicyProfile;
  /** Internal only — not emitted as git trailer */
  orgId?: string;
  /** Internal only — not emitted as git trailer */
  projectId?: string;
}

export interface RebaseProposal {
  summary: string;
  conflictingCommits: string[];
  proposedSteps: string[];
}

export interface BranchNameContext {
  engineer?: string;
  feature?: string;
  erdId?: string;
  specId?: string;
  ticket?: string;
  type?: string;
  date?: string;
}

export interface BranchNameResolution {
  resolved: string;
  missingTokens: string[];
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
  /** When set, LLM calls can be aborted (e.g. for timeouts). */
  signal?: AbortSignal;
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
  /** Full new file content or patch; set by Implementer persona output. */
  content?: string;
}

export interface ImplementerOutput {
  summary: string;
  editBlocks: EditBlock[];
}

export interface EditBlockWithTier extends EditBlock {
  tier: ConsentTier;
  consentDecision: ConsentDecision;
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
  activateHandoff(handoffId: string, engineerName?: string): Promise<HandoffActivationResult>;
  getQueuedHandoffs(): Promise<HandoffPackageSummary[]>;
  getHandoffVersion(handoffId: string): Promise<number>;
}

export interface GitService {
  createERDBranch(featureSlug: string, erdId: string, handoffVersion: number): Promise<string>;
  commitHandoffFiles(handoffId: string, files: HandoffFile[]): Promise<string>;
  commitFiles(files: Array<{ path: string; content: string }>, message: string): Promise<string>;
  branchExists(branchName: string): Promise<boolean>;
  getCurrentBranch(): Promise<string>;
  getCurrentBranchStatus(): Promise<BranchStatus>;
  detectDivergence(): Promise<DivergenceReport>;
  transitionBranchState(
    featureId: string,
    newState: BranchLifecycleState,
    branchNameOverride?: string,
  ): Promise<void>;
  checkDivergence(featureId: string): Promise<DivergenceReport>;
  commitTaskFiles(
    files: Array<{ path: string; content: string }>,
    message: string,
    trace: CommitTraceMetadata,
  ): Promise<string>;
  updateTaskStatus(taskId: string): Promise<void>;
  applyRebase(featureId: string): Promise<void>;
  writeDecisionLog(featureId: string, entry: string): Promise<void>;
  createGovernedBranch(
    featureId: string,
    context: BranchNameContext,
    orgTemplate: string,
    enforcePattern: boolean,
  ): Promise<string>;
}

export interface GateContext {
  hasApprovedDocuments?: boolean;
  isDiverged?: boolean;
  checklistComplete?: boolean;
  aiReady?: boolean;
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
  stream(persona: AIPersona, prompt: string, context: AIContext): AsyncIterable<import("../engine/providers/types.js").LLMStreamChunk>;
  getProviderForPersona(persona: AIPersona): Promise<AIProvider>;
  invalidateCache(documentId?: string): void;
}

// ---------------------------------------------------------------------------
// Planner / DPL types
// ---------------------------------------------------------------------------

export interface PlannerOutput {
  text_response: string;
  checklist_updates: { item: string; complete: boolean }[];
  readiness_state: "not_ready" | "ready";
  unresolved_assumptions: string[];
  artifact_proposal?: { erds: ERDProposal[]; specs: SpecProposal[] };
}

export interface ERDProposal {
  title: string;
  purpose?: string;
  entities: string;
  relationships: string;
  constraints: string;
}

export interface SpecProposal {
  title: string;
  intent: string;
  constraints: string;
  tasks: string[];
  acceptance: string[];
}

export interface PlanningSession {
  sessionId: string;
  handoffId: string;
  chronicleId: string;
  prdId: string;
  handoffVersion: string;
  phase: DPLPhase;
  messages: import("./rpc.js").ChatMessage[];
  checklistItems: DPLChecklistItem[];
  isReady: boolean;
  unresolvedAssumptions: string[];
  chronicleContent: string;
  prdContent: string;
}

// ---------------------------------------------------------------------------
// Feature Session types
// ---------------------------------------------------------------------------

export type FeatureStage = "chronicle" | "prd" | "erd" | "spec" | "tasks";

export type StageStatus = "locked" | "active" | "approved";

export type StageStatuses = Record<FeatureStage, StageStatus>;

export type PolicyProfileSnapshot = string;

/** Lifecycle state of the active task within the "tasks" stage. */
export type TaskLifecycleState = "idle" | "implementing" | "review_ready";

/**
 * Remote Supabase row IDs for each artifact type associated with this feature
 * session. Persisted in meta.json so SyncService can look up the correct row
 * without relying on a non-existent `feature_id` column.
 */
export interface FeatureRemoteIds {
  chronicleId?: string;
  prdId?: string;
  erdId?: string;
  /** handoff_id needed when creating a new ERD row */
  handoffId?: string;
  /** Maps local spec filename (without .md) → remote specs.id UUID */
  specIds?: Record<string, string>;
}

export interface FeatureSession {
  sessionId: string;
  featureId: string;
  projectId: string;
  orgId: string;
  /** Display name (e.g. from conversion wizard). */
  name?: string;
  /** Description (e.g. from conversion wizard). */
  description?: string;
  currentStage: FeatureStage;
  stageStatuses: StageStatuses;
  policyProfileSnapshot: PolicyProfile;
  messages: import("./rpc.js").ChatMessage[];
  createdAt: string;
  /** Remote Supabase row IDs — populated progressively as artifacts are synced. */
  remoteIds?: FeatureRemoteIds;
  /** Granular lifecycle state for the current task; only meaningful when currentStage === "tasks". */
  taskLifecycleState?: TaskLifecycleState;
}

export interface StageTransitionResult {
  allowed: boolean;
  blockedReason?: string;
}

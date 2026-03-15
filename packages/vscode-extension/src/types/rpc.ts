// ---------------------------------------------------------------------------
// Shared RPC message types — Extension Host ↔ Webview
// Every message carries a requestId and timestamp per the architecture spec.
// ---------------------------------------------------------------------------

import type { EditBlock, EditBlockWithTier, ConsentTier, ConsentDecision, PolicyProfile } from "./engine.js";

// ---------------------------------------------------------------------------
// Shared payload types
// ---------------------------------------------------------------------------

export interface ChecklistItem {
  id: string;
  label: string;
  complete: boolean;
  required: boolean;
}

export interface ChatMessage {
  role: "ai" | "user";
  content: string;
  timestamp: string;
}

export interface DslBlocksCommon {
  intent?: string;
  constraints?: string;
  tasks?: string;
  acceptance?: string;
}

export interface ERDSummary {
  erdId: string;
  title: string;
  filePath: string;
  status?: "draft" | "approved";
  dslBlocks?: DslBlocksCommon & {
    purpose?: string;
    entities?: string;
    relationships?: string;
  };
}

export interface SpecSummary {
  specId: string;
  title: string;
  filePath: string;
  status: "draft" | "approved";
  dslBlocks?: DslBlocksCommon;
}

export interface DashboardState {
  initialized: boolean;
  activeHandoffId: string | null;
  taskListSummary: TaskSummary[];
  branchStatus?: { isReconciling: boolean; isDiverged: boolean };
  activeHandoffStatus?: "queued" | "activating" | "active" | "reconciling" | "archived" | "failed";
  featureList?: FeatureListRow[];
  activeFeatureSessionId?: string | null;
}

export interface TaskSummary {
  id: string;
  title: string;
  status: "pending" | "in_progress" | "completed" | "blocked";
  specId?: string;
  specTitle?: string;
  assignee_type?: "ai" | "human";
  consent_tier?: "green" | "yellow" | "red";
}

export interface HandoffPackageSummary {
  id: string;
  featureSlug: string;
  prdVersion: string;
  handoffVersion: number;
  pmName: string;
  status: "queued" | "active" | "reconciling" | "complete";
  createdAt: string;
}

export interface BaselineFeature {
  id: string;
  name: string;
  files: string[];
  directory: string;
  language: string;
  entryPoints: string[];
}

export interface FeatureListRow {
  featureSessionId: string;
  /** Handoff ID for this feature session; used to key reconciliation state per feature. */
  handoffId?: string | null;
  featureName: string;
  currentStage: string;
  tasksDone: number;
  tasksTotal: number;
  branchName: string;
  hasReconciliationPending: boolean;
  hasDivergence: boolean;
}

export interface AISummaryItem {
  impact: "high" | "medium" | "low";
  description: string;
}

export interface ReconciliationDiffPayload {
  reconciliationEventId: string;
  oldVersion: string;
  newVersion: string;
  oldMarkdown: string;
  newMarkdown: string;
  aiSummary: AISummaryItem[] | null;
}

// ---------------------------------------------------------------------------
// Sync / offline payload types
// ---------------------------------------------------------------------------

export interface SyncConflictArtifact {
  artifactId: string;
  artifactType: "chronicle" | "prd" | "erd" | "spec";
  featureId: string;
  /** Local spec filename (without .md) — only set when artifactType === "spec". */
  specId?: string;
  localContent: string;
  remoteContent: string;
  localHash: string;
  remoteHash: string;
}

// ---------------------------------------------------------------------------
// Host → Webview messages
// ---------------------------------------------------------------------------

export interface HostMessageBase {
  requestId: string;
  timestamp: number;
}

export interface StateUpdateMessage extends HostMessageBase {
  type: "STATE_UPDATE";
  dashboardState: DashboardState;
}

export interface HandoffQueueUpdateMessage extends HostMessageBase {
  type: "HANDOFF_QUEUE_UPDATE";
  packages: HandoffPackageSummary[];
}

export interface ReconciliationRequiredMessage extends HostMessageBase {
  type: "RECONCILIATION_REQUIRED";
  handoffId: string;
  affectedTaskIds: string[];
  reason: string;
  reconciliationEventId?: string;
}

export interface ReconciliationDiffUpdateMessage extends HostMessageBase {
  type: "RECONCILIATION_DIFF_UPDATE";
  payload: ReconciliationDiffPayload;
  error?: string;
}

export interface AuthRevokedMessage extends HostMessageBase {
  type: "AUTH_REVOKED";
  reason: string;
}

export interface HandoffActivatedMessage extends HostMessageBase {
  type: "HANDOFF_ACTIVATED";
  packageId: string;
  branchName: string;
}

export interface HandoffActivationFailedMessage extends HostMessageBase {
  type: "HANDOFF_ACTIVATION_FAILED";
  packageId: string;
  error: string;
}

export interface AiConfigUpdateMessage extends HostMessageBase {
  type: "AI_CONFIG_UPDATE";
  provider: string;
  model: string;
  hasKey: boolean;
  baseUrl?: string;
  personaOverrides: Record<string, { provider: string; model: string }>;
}

export interface AiConfigSavedMessage extends HostMessageBase {
  type: "AI_CONFIG_SAVED";
  success: boolean;
  error?: string;
}

export interface PlanningSessionStartedMessage extends HostMessageBase {
  type: "PLANNING_SESSION_STARTED";
  sessionId: string;
  handoffId: string;
  handoffTitle: string;
  chronicleTitle: string;
  prdTitle: string;
  prdVersion: string;
  checklistItems: ChecklistItem[];
}

export interface PlanningMessageMessage extends HostMessageBase {
  type: "PLANNING_MESSAGE";
  role: "ai" | "user";
  content: string;
  checklistUpdates?: ChecklistItem[];
  readinessState?: "ready" | "not_ready";
  unresolvedAssumptions?: string[];
}

export interface SpecsGeneratedMessage extends HostMessageBase {
  type: "SPECS_GENERATED";
  erds: ERDSummary[];
  specs: SpecSummary[];
}

export interface DplGateStateMessage extends HostMessageBase {
  type: "DPL_GATE_STATE";
  canGenerate: boolean;
  blockedReason?: string;
  requiresAcknowledgment: boolean;
}

export interface StageLockInfo {
  stage: "chronicle" | "prd" | "erd" | "spec" | "tasks";
  status: "locked" | "active" | "approved";
  blockedReason?: string;
}

export interface FeatureSessionStartedMessage extends HostMessageBase {
  type: "FEATURE_SESSION_STARTED";
  sessionId: string;
  featureId: string;
  stages: StageLockInfo[];
  currentStage: string;
}

export interface StageLockStateMessage extends HostMessageBase {
  type: "STAGE_LOCK_STATE";
  stages: StageLockInfo[];
  currentStage: string;
  blocked: boolean;
  blockedReason?: string;
}

export interface StageTransitionMessage extends HostMessageBase {
  type: "STAGE_TRANSITION";
  fromStage: string;
  toStage: string;
  stages: StageLockInfo[];
}

export interface SyncConflictMessage extends HostMessageBase {
  type: "SYNC_CONFLICT";
  artifact: SyncConflictArtifact;
}

export interface OfflineModeChangedMessage extends HostMessageBase {
  type: "OFFLINE_MODE_CHANGED";
  isOffline: boolean;
}

export interface SyncStartedMessage extends HostMessageBase {
  type: "SYNC_STARTED";
}

export interface SyncCompletedMessage extends HostMessageBase {
  type: "SYNC_COMPLETED";
  conflictCount: number;
}

export interface SoftClaim {
  engineerId: string;
  engineerName: string;
  status: "active" | "cleared";
}

export interface WebActivityFeature {
  chronicleId: string;
  chronicleTitle: string;
  status: "Drafting" | "Awaiting Review" | "Returned" | "Syncing to Google Docs" | "Approved" | "Handoff Queued" | "Activated";
  softClaims: SoftClaim[];
}

export interface OpenRouterModel {
  id: string;
  name: string;
  context_length: number;
}

export interface WebActivityUpdateMessage extends HostMessageBase {
  type: "WEB_ACTIVITY_UPDATE";
  projectId: string;
  features: WebActivityFeature[];
}

export interface SoftClaimConfirmedMessage extends HostMessageBase {
  type: "SOFT_CLAIM_CONFIRMED";
  featureId: string;
  success: boolean;
  error?: string;
}

export interface OpenRouterModelsUpdateMessage extends HostMessageBase {
  type: "OPENROUTER_MODELS_UPDATE";
  models: OpenRouterModel[];
  error?: string;
}

export interface RebaseProposal {
  summary: string;
  conflictingCommits: string[];
  proposedSteps: string[];
}

export interface BranchNameProposalMessage extends HostMessageBase {
  type: "BRANCH_NAME_PROPOSAL";
  proposed: string;
  missingTokens: string[];
  enforcePattern: boolean;
  enforcementError?: string;
}

export interface RequestBranchTokensMessage extends HostMessageBase {
  type: "REQUEST_BRANCH_TOKENS";
  missingTokens: string[];
}

export interface RebaseRequiredMessage extends HostMessageBase {
  type: "REBASE_REQUIRED";
  featureId: string;
  divergedCommitCount: number;
  divergedFiles: string[];
}

export interface RebaseProposalMessage extends HostMessageBase {
  type: "REBASE_PROPOSAL";
  featureId: string;
  proposal: RebaseProposal;
}

export interface BranchStatusUpdateMessage extends HostMessageBase {
  type: "BRANCH_STATUS_UPDATE";
  branchStatus: { isReconciling: boolean; isDiverged: boolean };
  error?: string;
}

export interface SpecStatusUpdateMessage extends HostMessageBase {
  type: "SPEC_STATUS_UPDATE";
  specId: string;
  status: "draft" | "approved";
}

export interface ErdStatusUpdateMessage extends HostMessageBase {
  type: "ERD_STATUS_UPDATE";
  erdId: string;
  status: "draft" | "approved";
}

export interface ShowWelcomeStateMessage extends HostMessageBase {
  type: "SHOW_WELCOME_STATE";
}

export interface ScanProgressMessage extends HostMessageBase {
  type: "SCAN_PROGRESS";
  filesIndexed: number;
  featuresDetected: number;
}

export interface ScanCompleteMessage extends HostMessageBase {
  type: "SCAN_COMPLETE";
  features: BaselineFeature[];
}

export interface ScaffoldCompleteMessage extends HostMessageBase {
  type: "SCAFFOLD_COMPLETE";
  featureId?: string;
}

export interface FeatureListUpdateMessage extends HostMessageBase {
  type: "FEATURE_LIST_UPDATE";
  rows: FeatureListRow[];
}

export interface TaskRunningMessage extends HostMessageBase {
  type: "TASK_RUNNING";
  taskId: string;
}

export interface TaskResultMessage extends HostMessageBase {
  type: "TASK_RESULT";
  taskId: string;
  summary: string;
  editBlocks: EditBlockWithTier[];
  tierResolution: ConsentTier;
  policyProfile: PolicyProfile;
}

export interface TaskCommittedMessage extends HostMessageBase {
  type: "TASK_COMMITTED";
  taskId: string;
  commitSha: string;
}

export interface TaskErrorMessage extends HostMessageBase {
  type: "TASK_ERROR";
  taskId: string;
  error: string;
}

export interface TaskDeletedMessage extends HostMessageBase {
  type: "TASK_DELETED";
  taskId: string;
}

export interface TaskDeleteErrorMessage extends HostMessageBase {
  type: "TASK_DELETE_ERROR";
  taskId: string;
  error: string;
}

export interface TasksGeneratedMessage extends HostMessageBase {
  type: "TASKS_GENERATED";
  tasks: TaskSummary[];
}

export type HostToWebviewMessage =
  | StateUpdateMessage
  | HandoffQueueUpdateMessage
  | ReconciliationRequiredMessage
  | ReconciliationDiffUpdateMessage
  | AuthRevokedMessage
  | HandoffActivatedMessage
  | HandoffActivationFailedMessage
  | AiConfigUpdateMessage
  | AiConfigSavedMessage
  | PlanningSessionStartedMessage
  | PlanningMessageMessage
  | SpecsGeneratedMessage
  | DplGateStateMessage
  | FeatureSessionStartedMessage
  | StageLockStateMessage
  | StageTransitionMessage
  | SyncConflictMessage
  | OfflineModeChangedMessage
  | SyncStartedMessage
  | SyncCompletedMessage
  | WebActivityUpdateMessage
  | SoftClaimConfirmedMessage
  | OpenRouterModelsUpdateMessage
  | BranchNameProposalMessage
  | RequestBranchTokensMessage
  | RebaseRequiredMessage
  | RebaseProposalMessage
  | BranchStatusUpdateMessage
  | SpecStatusUpdateMessage
  | ErdStatusUpdateMessage
  | ShowWelcomeStateMessage
  | ScanProgressMessage
  | ScanCompleteMessage
  | ScaffoldCompleteMessage
  | FeatureListUpdateMessage
  | TaskRunningMessage
  | TaskResultMessage
  | TaskCommittedMessage
  | TaskErrorMessage
  | TaskDeletedMessage
  | TaskDeleteErrorMessage
  | TasksGeneratedMessage;

// ---------------------------------------------------------------------------
// Webview → Host messages
// ---------------------------------------------------------------------------

export interface WebviewMessageBase {
  requestId: string;
  timestamp: number;
}

export interface ActivateHandoffMessage extends WebviewMessageBase {
  type: "ACTIVATE_HANDOFF";
  handoffId: string;
}

export interface ConfirmReconciliationMessage extends WebviewMessageBase {
  type: "CONFIRM_RECONCILIATION";
  handoffId: string;
  taskIds: string[];
}

export interface SyncHandoffsMessage extends WebviewMessageBase {
  type: "SYNC_HANDOFFS";
}

export interface RequestSignInMessage extends WebviewMessageBase {
  type: "REQUEST_SIGN_IN";
}

export interface GetAiConfigMessage extends WebviewMessageBase {
  type: "GET_AI_CONFIG";
}

export interface SaveAiConfigMessage extends WebviewMessageBase {
  type: "SAVE_AI_CONFIG";
  provider: string;
  model: string;
  apiKey?: string;
  baseUrl?: string;
  personaOverrides: Record<string, { provider: string; model: string }>;
}

export interface PlanningMessageSendMessage extends WebviewMessageBase {
  type: "PLANNING_MESSAGE_SEND";
  sessionId: string;
  message: string;
}

export interface GenerateArtifactsMessage extends WebviewMessageBase {
  type: "GENERATE_ARTIFACTS";
  sessionId: string;
  acknowledgedAssumptions?: string[];
}

export interface ApproveSpecMessage extends WebviewMessageBase {
  type: "APPROVE_SPEC";
  specId: string;
}

export interface ReturnToPlanningMessage extends WebviewMessageBase {
  type: "RETURN_TO_PLANNING";
  specId: string;
  reason: string;
}

export interface RequestSpecChangesMessage extends WebviewMessageBase {
  type: "REQUEST_SPEC_CHANGES";
  specId: string;
  reason: string;
}

export interface ApproveErdMessage extends WebviewMessageBase {
  type: "APPROVE_ERD";
  erdId: string;
}

export interface RequestErdChangesMessage extends WebviewMessageBase {
  type: "REQUEST_ERD_CHANGES";
  erdId: string;
  reason: string;
}

export interface NewFeatureRequestedMessage extends WebviewMessageBase {
  type: "NEW_FEATURE_REQUESTED";
}

export interface AdvanceStageMessage extends WebviewMessageBase {
  type: "ADVANCE_STAGE";
  sessionId: string;
}

export interface SelectStageMessage extends WebviewMessageBase {
  type: "SELECT_STAGE";
  sessionId: string;
  targetStage: string;
}

export interface SelectStageSubthreadMessage extends WebviewMessageBase {
  type: "SELECT_STAGE_SUBTHREAD";
  sessionId: string;
  stage: string;
}

export interface ResolveSyncConflictMessage extends WebviewMessageBase {
  type: "RESOLVE_SYNC_CONFLICT";
  artifactId: string;
  resolution: "local" | "remote" | "merge";
  mergedContent?: string;
}

export interface TriggerSyncMessage extends WebviewMessageBase {
  type: "TRIGGER_SYNC";
}

export interface SoftClaimFeatureMessage extends WebviewMessageBase {
  type: "SOFT_CLAIM_FEATURE";
  featureId: string;
  action: "claim" | "clear";
}

export interface GetOpenRouterModelsMessage extends WebviewMessageBase {
  type: "GET_OPENROUTER_MODELS";
}

export interface OpenProviderKeyPageMessage extends WebviewMessageBase {
  type: "OPEN_PROVIDER_KEY_PAGE";
  provider: "anthropic" | "openai" | "openrouter";
}

export interface BranchTokenValuesMessage extends WebviewMessageBase {
  type: "BRANCH_TOKEN_VALUES";
  values: Record<string, string>;
}

export interface ConfirmBranchNameMessage extends WebviewMessageBase {
  type: "CONFIRM_BRANCH_NAME";
  confirmedName: string;
}

export interface CancelBranchNameConfirmationMessage extends WebviewMessageBase {
  type: "CANCEL_BRANCH_NAME_CONFIRMATION";
}

export interface ResolveRebaseMessage extends WebviewMessageBase {
  type: "RESOLVE_REBASE";
  featureId: string;
}

export interface ApplyRebaseMessage extends WebviewMessageBase {
  type: "APPLY_REBASE";
  featureId: string;
}

export interface InitGreenfieldMessage extends WebviewMessageBase {
  type: "INIT_GREENFIELD";
}

export interface StartRepoScanMessage extends WebviewMessageBase {
  type: "START_REPO_SCAN";
}

export interface ConvertToManagedMessage extends WebviewMessageBase {
  type: "CONVERT_TO_MANAGED";
  featureId: string;
  name: string;
  description: string;
  policyProfile: "strict" | "balanced" | "relaxed";
}

export interface CommitApprovedTaskMessage extends WebviewMessageBase {
  type: "COMMIT_APPROVED_TASK";
  sessionId: string;
  specId: string;
  taskId: string;
  files: Array<{ path: string; content: string }>;
  baseMessage: string;
}

export interface SelectActiveFeatureMessage extends WebviewMessageBase {
  type: "SELECT_ACTIVE_FEATURE";
  featureSessionId: string;
}

export interface GetReconciliationDiffMessage extends WebviewMessageBase {
  type: "GET_RECONCILIATION_DIFF";
  reconciliationEventId: string;
}

export interface RunTaskMessage extends WebviewMessageBase {
  type: "RUN_TASK";
  taskId: string;
  sessionId: string;
}

export interface ApproveTaskMessage extends WebviewMessageBase {
  type: "APPROVE_TASK";
  taskId: string;
  editBlocks: EditBlockWithTier[];
  sessionId: string;
  /** Concrete spec ID for the approved task (required for commit trace). */
  specId: string;
}

export interface RequestTaskChangesMessage extends WebviewMessageBase {
  type: "REQUEST_TASK_CHANGES";
  taskId: string;
  feedback: string;
  sessionId: string;
}

export interface DeleteTaskMessage extends WebviewMessageBase {
  type: "DELETE_TASK";
  taskId: string;
}

export interface GenerateTasksMessage extends WebviewMessageBase {
  type: "GENERATE_TASKS";
  featureSessionId: string;
  handoffId: string;
  specIds: string[];
}

export type WebviewToHostMessage =
  | ActivateHandoffMessage
  | ConfirmReconciliationMessage
  | SyncHandoffsMessage
  | RequestSignInMessage
  | GetAiConfigMessage
  | SaveAiConfigMessage
  | PlanningMessageSendMessage
  | GenerateArtifactsMessage
  | ApproveSpecMessage
  | ReturnToPlanningMessage
  | RequestSpecChangesMessage
  | ApproveErdMessage
  | RequestErdChangesMessage
  | NewFeatureRequestedMessage
  | AdvanceStageMessage
  | SelectStageMessage
  | SelectStageSubthreadMessage
  | ResolveSyncConflictMessage
  | TriggerSyncMessage
  | SoftClaimFeatureMessage
  | GetOpenRouterModelsMessage
  | OpenProviderKeyPageMessage
  | BranchTokenValuesMessage
  | ConfirmBranchNameMessage
  | CancelBranchNameConfirmationMessage
  | ResolveRebaseMessage
  | ApplyRebaseMessage
  | InitGreenfieldMessage
  | StartRepoScanMessage
  | ConvertToManagedMessage
  | CommitApprovedTaskMessage
  | SelectActiveFeatureMessage
  | GetReconciliationDiffMessage
  | RunTaskMessage
  | ApproveTaskMessage
  | RequestTaskChangesMessage
  | DeleteTaskMessage
  | GenerateTasksMessage;

// Re-export engine types used by task RPC payloads
export type { EditBlock, EditBlockWithTier, ConsentTier, ConsentDecision, PolicyProfile };

// ---------------------------------------------------------------------------
// Type guards
// ---------------------------------------------------------------------------

export function isWebviewToHostMessage(msg: unknown): msg is WebviewToHostMessage {
  if (typeof msg !== "object" || msg === null) return false;
  const t = (msg as Record<string, unknown>)["type"];
  return (
    t === "ACTIVATE_HANDOFF" ||
    t === "CONFIRM_RECONCILIATION" ||
    t === "SYNC_HANDOFFS" ||
    t === "REQUEST_SIGN_IN" ||
    t === "GET_AI_CONFIG" ||
    t === "SAVE_AI_CONFIG" ||
    t === "PLANNING_MESSAGE_SEND" ||
    t === "GENERATE_ARTIFACTS" ||
    t === "APPROVE_SPEC" ||
    t === "RETURN_TO_PLANNING" ||
    t === "REQUEST_SPEC_CHANGES" ||
    t === "APPROVE_ERD" ||
    t === "REQUEST_ERD_CHANGES" ||
    t === "NEW_FEATURE_REQUESTED" ||
    t === "ADVANCE_STAGE" ||
    t === "SELECT_STAGE" ||
    t === "SELECT_STAGE_SUBTHREAD" ||
    t === "RESOLVE_SYNC_CONFLICT" ||
    t === "TRIGGER_SYNC" ||
    t === "SOFT_CLAIM_FEATURE" ||
    t === "GET_OPENROUTER_MODELS" ||
    t === "OPEN_PROVIDER_KEY_PAGE" ||
    t === "BRANCH_TOKEN_VALUES" ||
    t === "CONFIRM_BRANCH_NAME" ||
    t === "CANCEL_BRANCH_NAME_CONFIRMATION" ||
    t === "RESOLVE_REBASE" ||
    t === "APPLY_REBASE" ||
    t === "INIT_GREENFIELD" ||
    t === "START_REPO_SCAN" ||
    t === "CONVERT_TO_MANAGED" ||
    t === "COMMIT_APPROVED_TASK" ||
    t === "SELECT_ACTIVE_FEATURE" ||
    t === "GET_RECONCILIATION_DIFF" ||
    t === "RUN_TASK" ||
    t === "APPROVE_TASK" ||
    t === "REQUEST_TASK_CHANGES" ||
    t === "DELETE_TASK" ||
    t === "GENERATE_TASKS"
  );
}

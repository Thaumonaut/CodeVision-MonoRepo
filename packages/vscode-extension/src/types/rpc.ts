// ---------------------------------------------------------------------------
// Shared RPC message types — Extension Host ↔ Webview
// Every message carries a requestId and timestamp per the architecture spec.
// ---------------------------------------------------------------------------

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

export interface ERDSummary {
  erdId: string;
  title: string;
  filePath: string;
}

export interface SpecSummary {
  specId: string;
  title: string;
  filePath: string;
  status: "draft" | "approved";
}

export interface DashboardState {
  initialized: boolean;
  activeHandoffId: string | null;
  taskListSummary: TaskSummary[];
  branchStatus?: { isReconciling: boolean; isDiverged: boolean };
  activeHandoffStatus?: "queued" | "activating" | "active" | "reconciling" | "archived" | "failed";
}

export interface TaskSummary {
  id: string;
  title: string;
  status: "pending" | "in_progress" | "completed" | "blocked";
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
  status: "Drafting" | "Awaiting Review" | "Approving/Syncing" | "Approved" | "Handoff Queued" | "Activated";
  softClaims: SoftClaim[];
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

export type HostToWebviewMessage =
  | StateUpdateMessage
  | HandoffQueueUpdateMessage
  | ReconciliationRequiredMessage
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
  | SoftClaimConfirmedMessage;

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
  | NewFeatureRequestedMessage
  | AdvanceStageMessage
  | SelectStageMessage
  | SelectStageSubthreadMessage
  | ResolveSyncConflictMessage
  | TriggerSyncMessage
  | SoftClaimFeatureMessage;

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
    t === "NEW_FEATURE_REQUESTED" ||
    t === "ADVANCE_STAGE" ||
    t === "SELECT_STAGE" ||
    t === "SELECT_STAGE_SUBTHREAD" ||
    t === "RESOLVE_SYNC_CONFLICT" ||
    t === "TRIGGER_SYNC" ||
    t === "SOFT_CLAIM_FEATURE"
  );
}

// ---------------------------------------------------------------------------
// Shared RPC message types — Extension Host ↔ Webview
// Every message carries a requestId and timestamp per the architecture spec.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Shared payload types
// ---------------------------------------------------------------------------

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

export type HostToWebviewMessage =
  | StateUpdateMessage
  | HandoffQueueUpdateMessage
  | ReconciliationRequiredMessage
  | AuthRevokedMessage;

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

export type WebviewToHostMessage =
  | ActivateHandoffMessage
  | ConfirmReconciliationMessage
  | SyncHandoffsMessage
  | RequestSignInMessage;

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
    t === "REQUEST_SIGN_IN"
  );
}

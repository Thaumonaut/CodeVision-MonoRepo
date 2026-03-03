// ---------------------------------------------------------------------------
// Webview-side RPC types — mirrored from src/types/rpc.ts
// The webview is a separate Vite build context with no access to the Node
// extension source at build time; this file is kept in sync manually for MVP.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Shared payload types
// ---------------------------------------------------------------------------

export interface DashboardState {
  initialized: boolean;
  activeHandoffId: string | null;
  taskListSummary: TaskSummary[];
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

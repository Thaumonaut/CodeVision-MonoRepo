import { useEffect, useState } from "react";
import type {
  DashboardState,
  HandoffPackageSummary,
  HostToWebviewMessage,
  RequestSignInMessage,
  ActivateHandoffMessage,
  PlanningMessageSendMessage,
  GenerateArtifactsMessage,
  ApproveSpecMessage,
  ReturnToPlanningMessage,
  NewFeatureRequestedMessage,
  AdvanceStageMessage,
  SelectStageMessage,
  ResolveSyncConflictMessage,
  TriggerSyncMessage,
  SoftClaimFeatureMessage,
  ChatMessage,
  ChecklistItem,
  ERDSummary,
  SpecSummary,
  StageLockInfo,
  SyncConflictArtifact,
  WebActivityFeature,
} from "./types/rpc.js";
import { WelcomeState } from "./components/WelcomeState.js";
import { DashboardShell } from "./components/DashboardShell.js";
import { vscodeApi } from "./vscodeApi.js";

const defaultState: DashboardState = {
  initialized: false,
  activeHandoffId: null,
  taskListSummary: [],
};

interface PlanningSessionState {
  sessionId: string;
  handoffTitle: string;
  chronicleTitle: string;
  prdTitle: string;
  prdVersion: string;
  messages: ChatMessage[];
  checklistItems: ChecklistItem[];
  canGenerate: boolean;
  blockedReason?: string;
  requiresAcknowledgment: boolean;
}

interface FeatureSessionState {
  sessionId: string;
  featureId: string;
  stages: StageLockInfo[];
  currentStage: string;
  stageLockState?: { blocked: boolean; blockedReason?: string };
}

export function App() {
  const [dashboardState, setDashboardState] = useState<DashboardState>(defaultState);
  const [authRevoked, setAuthRevoked] = useState(false);
  const [handoffPackages, setHandoffPackages] = useState<HandoffPackageSummary[]>([]);
  const [activatingId, setActivatingId] = useState<string | null>(null);
  const [failedActivations, setFailedActivations] = useState<Record<string, string>>({});
  const [planningSession, setPlanningSession] = useState<PlanningSessionState | null>(null);
  const [featureSession, setFeatureSession] = useState<FeatureSessionState | null>(null);
  const [specsGenerated, setSpecsGenerated] = useState<{ erds: ERDSummary[]; specs: SpecSummary[] } | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [syncConflicts, setSyncConflicts] = useState<SyncConflictArtifact[]>([]);
  const [webActivityFeatures, setWebActivityFeatures] = useState<WebActivityFeature[]>([]);

  useEffect(() => {
    const handler = (event: MessageEvent<HostToWebviewMessage>) => {
      const msg = event.data;
      switch (msg.type) {
        case "STATE_UPDATE":
          setDashboardState(msg.dashboardState);
          break;
        case "HANDOFF_QUEUE_UPDATE":
          setHandoffPackages(msg.packages);
          break;
        case "HANDOFF_ACTIVATED":
          setActivatingId(null);
          setFailedActivations((prev) => {
            const next = { ...prev };
            delete next[msg.packageId];
            return next;
          });
          break;
        case "HANDOFF_ACTIVATION_FAILED":
          setActivatingId(null);
          setFailedActivations((prev) => ({ ...prev, [msg.packageId]: msg.error }));
          break;
        case "RECONCILIATION_REQUIRED":
          break;
        case "AUTH_REVOKED":
          setAuthRevoked(true);
          break;
        case "PLANNING_SESSION_STARTED":
          setPlanningSession({
            sessionId: msg.sessionId,
            handoffTitle: msg.handoffTitle,
            chronicleTitle: msg.chronicleTitle,
            prdTitle: msg.prdTitle,
            prdVersion: msg.prdVersion,
            messages: [],
            checklistItems: msg.checklistItems,
            canGenerate: false,
            requiresAcknowledgment: false,
          });
          setSpecsGenerated(null);
          break;
        case "PLANNING_MESSAGE":
          setPlanningSession(prev => {
            if (!prev) return prev;
            const newMsg: ChatMessage = {
              role: msg.role,
              content: msg.content,
              timestamp: new Date().toISOString(),
            };
            const updatedMessages = (() => {
              if (msg.role === "ai" && prev.messages.length > 0) {
                const last = prev.messages[prev.messages.length - 1];
                if (last.role === "ai") {
                  return [...prev.messages.slice(0, -1), newMsg];
                }
              }
              return [...prev.messages, newMsg];
            })();

            let checklistItems = prev.checklistItems;
            if (msg.checklistUpdates) {
              checklistItems = msg.checklistUpdates;
            }

            return {
              ...prev,
              messages: updatedMessages,
              checklistItems,
            };
          });
          break;
        case "DPL_GATE_STATE":
          setPlanningSession(prev => {
            if (!prev) return prev;
            return {
              ...prev,
              canGenerate: msg.canGenerate,
              blockedReason: msg.blockedReason,
              requiresAcknowledgment: msg.requiresAcknowledgment,
            };
          });
          break;
        case "SPECS_GENERATED":
          setSpecsGenerated({ erds: msg.erds, specs: msg.specs });
          setPlanningSession(prev =>
            prev ? { ...prev, messages: [...prev.messages, {
              role: "ai",
              content: "Specs generated. Review and approve each spec to continue.",
              timestamp: new Date().toISOString(),
            }] } : prev
          );
          break;
        case "FEATURE_SESSION_STARTED":
          setFeatureSession({
            sessionId: msg.sessionId,
            featureId: msg.featureId,
            stages: msg.stages,
            currentStage: msg.currentStage,
          });
          setPlanningSession(null);
          setSpecsGenerated(null);
          break;
        case "STAGE_LOCK_STATE":
          setFeatureSession(prev => {
            if (!prev) return prev;
            return {
              ...prev,
              stages: msg.stages,
              currentStage: msg.currentStage,
              stageLockState: { blocked: msg.blocked, blockedReason: msg.blockedReason },
            };
          });
          break;
        case "STAGE_TRANSITION":
          setFeatureSession(prev => {
            if (!prev) return prev;
            return {
              ...prev,
              stages: msg.stages,
              currentStage: msg.toStage,
              stageLockState: undefined,
            };
          });
          break;
        case "OFFLINE_MODE_CHANGED":
          setIsOffline(msg.isOffline);
          break;
        case "SYNC_CONFLICT":
          setSyncConflicts(prev => [...prev, msg.artifact]);
          break;
        case "SYNC_COMPLETED":
          if (msg.conflictCount === 0) {
            setSyncConflicts([]);
          }
          break;
        case "SYNC_STARTED":
          break;
        case "WEB_ACTIVITY_UPDATE":
          setWebActivityFeatures(msg.features);
          break;
        case "SOFT_CLAIM_CONFIRMED":
          break;
      }
    };

    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  function handleActivate(id: string): void {
    setActivatingId(id);
    vscodeApi.postMessage({
      type: "ACTIVATE_HANDOFF",
      handoffId: id,
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies ActivateHandoffMessage);
  }

  function handleSendMessage(sessionId: string, message: string): void {
    vscodeApi.postMessage({
      type: "PLANNING_MESSAGE_SEND",
      sessionId,
      message,
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies PlanningMessageSendMessage);
  }

  function handleGenerateArtifacts(sessionId: string, acknowledgedAssumptions?: string[]): void {
    vscodeApi.postMessage({
      type: "GENERATE_ARTIFACTS",
      sessionId,
      acknowledgedAssumptions,
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies GenerateArtifactsMessage);
  }

  function handleApproveSpec(specId: string): void {
    setSpecsGenerated(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        specs: prev.specs.map(s => s.specId === specId ? { ...s, status: "approved" as const } : s),
      };
    });
    vscodeApi.postMessage({
      type: "APPROVE_SPEC",
      specId,
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies ApproveSpecMessage);
  }

  function handleReturnToPlanning(specId: string, reason: string): void {
    setSpecsGenerated(null);
    vscodeApi.postMessage({
      type: "RETURN_TO_PLANNING",
      specId,
      reason,
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies ReturnToPlanningMessage);
  }

  function handleNewFeature(): void {
    vscodeApi.postMessage({
      type: "NEW_FEATURE_REQUESTED",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies NewFeatureRequestedMessage);
  }

  function handleSelectStage(sessionId: string, stage: string): void {
    vscodeApi.postMessage({
      type: "SELECT_STAGE",
      sessionId,
      targetStage: stage,
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies SelectStageMessage);
  }

  function handleAdvanceStage(sessionId: string): void {
    vscodeApi.postMessage({
      type: "ADVANCE_STAGE",
      sessionId,
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies AdvanceStageMessage);
  }

  function handleTriggerSync(): void {
    vscodeApi.postMessage({
      type: "TRIGGER_SYNC",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies TriggerSyncMessage);
  }

  function handleKeepLocal(artifactId: string): void {
    setSyncConflicts(prev => prev.filter(c => c.artifactId !== artifactId));
    vscodeApi.postMessage({
      type: "RESOLVE_SYNC_CONFLICT",
      artifactId,
      resolution: "local",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies ResolveSyncConflictMessage);
  }

  function handleKeepRemote(artifactId: string): void {
    setSyncConflicts(prev => prev.filter(c => c.artifactId !== artifactId));
    vscodeApi.postMessage({
      type: "RESOLVE_SYNC_CONFLICT",
      artifactId,
      resolution: "remote",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies ResolveSyncConflictMessage);
  }

  function handleSoftClaim(featureId: string, action: "claim" | "clear"): void {
    vscodeApi.postMessage({
      type: "SOFT_CLAIM_FEATURE",
      featureId,
      action,
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies SoftClaimFeatureMessage);
  }

  function handleMerge(artifactId: string): void {
    // The conflict stays in the list until the host resolves it. The host will
    // attempt a section-aware auto-merge; if ambiguous, it opens the VS Code
    // diff editor. Either way, SYNC_COMPLETED with conflictCount 0 will clear
    // the conflict from state only after successful persisted resolution.
    vscodeApi.postMessage({
      type: "RESOLVE_SYNC_CONFLICT",
      artifactId,
      resolution: "merge",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies ResolveSyncConflictMessage);
  }

  if (authRevoked) {
    return (
      <div style={revokedStyles.root}>
        <div style={revokedStyles.card}>
          <p style={revokedStyles.message}>
            Your session was revoked. Please sign in again to continue.
          </p>
          <button
            style={revokedStyles.button}
            onClick={() =>
              vscodeApi.postMessage({
                type: "REQUEST_SIGN_IN",
                requestId: crypto.randomUUID(),
                timestamp: Date.now(),
              } satisfies RequestSignInMessage)
            }
          >
            Sign In
          </button>
        </div>
      </div>
    );
  }

  if (!dashboardState.initialized) {
    return <WelcomeState />;
  }

  return (
    <DashboardShell
      dashboardState={dashboardState}
      handoffPackages={handoffPackages}
      activatingId={activatingId}
      failedActivations={failedActivations}
      onActivate={handleActivate}
      planningSession={planningSession ?? undefined}
      featureSession={featureSession ?? undefined}
      specsGenerated={specsGenerated ?? undefined}
      onSendMessage={handleSendMessage}
      onGenerateArtifacts={handleGenerateArtifacts}
      onApproveSpec={handleApproveSpec}
      onReturnToPlanning={handleReturnToPlanning}
      onNewFeature={handleNewFeature}
      onSelectStage={handleSelectStage}
      onAdvanceStage={handleAdvanceStage}
      isOffline={isOffline}
      syncConflicts={syncConflicts}
      onTriggerSync={handleTriggerSync}
      onKeepLocal={handleKeepLocal}
      onKeepRemote={handleKeepRemote}
      onMerge={handleMerge}
      webActivityFeatures={webActivityFeatures}
      onSoftClaim={handleSoftClaim}
    />
  );
}

const revokedStyles: Record<string, React.CSSProperties> = {
  root: {
    backgroundColor: "#1e1e1e",
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    color: "#e0e0e0",
  },
  card: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "16px",
    backgroundColor: "#2a2a2a",
    border: "1px solid #3a3a3a",
    borderRadius: "10px",
    padding: "32px 24px",
    maxWidth: "360px",
    width: "100%",
  },
  message: {
    margin: 0,
    fontSize: "13px",
    color: "#e0a040",
    textAlign: "center",
    lineHeight: "1.5",
  },
  button: {
    padding: "8px 24px",
    backgroundColor: "#7C6AF7",
    color: "#ffffff",
    border: "none",
    borderRadius: "6px",
    cursor: "pointer",
    fontSize: "13px",
    fontWeight: 600,
  },
};

import { useEffect, useState } from "react";
import type {
  BaselineFeature,
  DashboardState,
  HandoffPackageSummary,
  HostToWebviewMessage,
  RequestSignInMessage,
  ActivateHandoffMessage,
  PlanningMessageSendMessage,
  GenerateArtifactsMessage,
  ApproveSpecMessage,
  ReturnToPlanningMessage,
  RequestSpecChangesMessage,
  ApproveErdMessage,
  RequestErdChangesMessage,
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
  BranchTokenValuesMessage,
  ConfirmBranchNameMessage,
  ResolveRebaseMessage,
  ApplyRebaseMessage,
} from "./types/rpc.js";
import type { ConvertToManagedMessage } from "./types/rpc.js";
import { WelcomeState } from "./components/WelcomeState.js";
import { ScanProgressView } from "./components/ScanProgressView.js";
import { BaselineFeatureList } from "./components/BaselineFeatureList.js";
import { ConversionWizard } from "./components/ConversionWizard.js";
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
  const [branchNameProposal, setBranchNameProposal] = useState<{
    proposed: string;
    missingTokens: string[];
    enforcePattern: boolean;
    enforcementError?: string;
  } | null>(null);
  const [rebaseRequired, setRebaseRequired] = useState<{
    featureId: string;
    divergedCommitCount: number;
    divergedFiles: string[];
  } | null>(null);
  const [rebaseProposal, setRebaseProposal] = useState<import("./types/rpc.js").RebaseProposal | null>(null);
  const [scanProgress, setScanProgress] = useState<{ filesIndexed: number; featuresDetected: number } | null>(null);
  const [baselineFeatures, setBaselineFeatures] = useState<BaselineFeature[] | null>(null);
  const [selectedFeatureForConversion, setSelectedFeatureForConversion] = useState<BaselineFeature | null>(null);
  const [showWelcome, setShowWelcome] = useState(false);

  useEffect(() => {
    const handler = (event: MessageEvent<HostToWebviewMessage>) => {
      const msg = event.data;
      switch (msg.type) {
        case "STATE_UPDATE":
          setDashboardState(msg.dashboardState);
          if (msg.dashboardState.initialized) setShowWelcome(false);
          break;
        case "SHOW_WELCOME_STATE":
          setShowWelcome(true);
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
            const next = {
              ...prev,
              canGenerate: msg.canGenerate,
              requiresAcknowledgment: msg.requiresAcknowledgment,
            };
            if (msg.blockedReason !== undefined) next.blockedReason = msg.blockedReason;
            else delete next.blockedReason;
            return next;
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
        case "SCAN_PROGRESS":
          setScanProgress({ filesIndexed: msg.filesIndexed, featuresDetected: msg.featuresDetected });
          break;
        case "SCAN_COMPLETE":
          setBaselineFeatures(msg.features);
          setScanProgress(null);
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
          setBaselineFeatures(null);
          setScanProgress(null);
          break;
        case "STAGE_LOCK_STATE":
          setFeatureSession(prev => {
            if (!prev) return prev;
            const lockState: { blocked: boolean; blockedReason?: string } = { blocked: msg.blocked };
            if (msg.blockedReason !== undefined) lockState.blockedReason = msg.blockedReason;
            return { ...prev, stages: msg.stages, currentStage: msg.currentStage, stageLockState: lockState };
          });
          break;
        case "STAGE_TRANSITION":
          setFeatureSession(prev => {
            if (!prev) return prev;
            const { stageLockState: _removed, ...rest } = prev;
            void _removed;
            return { ...rest, stages: msg.stages, currentStage: msg.toStage };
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
        case "BRANCH_NAME_PROPOSAL":
          setBranchNameProposal({
            proposed: msg.proposed,
            missingTokens: msg.missingTokens,
            enforcePattern: msg.enforcePattern,
            enforcementError: msg.enforcementError,
          });
          break;
        case "REQUEST_BRANCH_TOKENS":
          setBranchNameProposal((prev) =>
            prev ? { ...prev, missingTokens: msg.missingTokens } : null,
          );
          break;
        case "REBASE_REQUIRED":
          setRebaseRequired({
            featureId: msg.featureId,
            divergedCommitCount: msg.divergedCommitCount,
            divergedFiles: msg.divergedFiles,
          });
          break;
        case "REBASE_PROPOSAL":
          setRebaseProposal(msg.proposal);
          break;
        case "BRANCH_STATUS_UPDATE":
          setDashboardState((prev) => ({
            ...prev,
            branchStatus: msg.branchStatus,
          }));
          break;
        case "ERD_STATUS_UPDATE":
          setSpecsGenerated(prev => {
            if (!prev) return prev;
            return {
              ...prev,
              erds: prev.erds.map(e =>
                e.erdId === msg.erdId ? { ...e, status: msg.status } : e,
              ),
            };
          });
          break;
        case "SPEC_STATUS_UPDATE":
          setSpecsGenerated(prev => {
            if (!prev) return prev;
            return {
              ...prev,
              specs: prev.specs.map(s =>
                s.specId === msg.specId ? { ...s, status: msg.status } : s,
              ),
            };
          });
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
      ...(acknowledgedAssumptions !== undefined ? { acknowledgedAssumptions } : {}),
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
      type: "REQUEST_SPEC_CHANGES",
      specId,
      reason,
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies RequestSpecChangesMessage);
  }

  function handleApproveErd(erdId: string): void {
    setSpecsGenerated(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        erds: prev.erds.map(e =>
          e.erdId === erdId ? { ...e, status: "approved" as const } : e,
        ),
      };
    });
    vscodeApi.postMessage({
      type: "APPROVE_ERD",
      erdId,
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies ApproveErdMessage);
  }

  function handleRequestErdChanges(erdId: string, reason: string): void {
    setSpecsGenerated(null);
    vscodeApi.postMessage({
      type: "REQUEST_ERD_CHANGES",
      erdId,
      reason,
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies RequestErdChangesMessage);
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

  function handleConfirmBranchName(name: string): void {
    setBranchNameProposal(null);
    vscodeApi.postMessage({
      type: "CONFIRM_BRANCH_NAME",
      confirmedName: name,
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies ConfirmBranchNameMessage);
  }

  function handleSubmitBranchTokenValues(values: Record<string, string>): void {
    vscodeApi.postMessage({
      type: "BRANCH_TOKEN_VALUES",
      values,
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies BranchTokenValuesMessage);
  }

  function handleCancelBranchName(): void {
    setBranchNameProposal(null);
    vscodeApi.postMessage({
      type: "CANCEL_BRANCH_NAME_CONFIRMATION",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    });
  }

  function handleResolveRebase(featureId: string): void {
    vscodeApi.postMessage({
      type: "RESOLVE_REBASE",
      featureId,
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies ResolveRebaseMessage);
  }

  function handleApplyRebase(featureId: string): void {
    vscodeApi.postMessage({
      type: "APPLY_REBASE",
      featureId,
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies ApplyRebaseMessage);
  }

  function handleConvertToManaged(
    featureId: string,
    name: string,
    description: string,
    policyProfile: "strict" | "balanced" | "relaxed",
  ): void {
    setSelectedFeatureForConversion(null);
    vscodeApi.postMessage({
      type: "CONVERT_TO_MANAGED",
      featureId,
      name,
      description,
      policyProfile,
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies ConvertToManagedMessage);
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

  if (selectedFeatureForConversion) {
    return (
      <ConversionWizard
        feature={selectedFeatureForConversion}
        onConfirm={handleConvertToManaged}
        onCancel={() => setSelectedFeatureForConversion(null)}
      />
    );
  }

  if (scanProgress && !baselineFeatures) {
    return (
      <ScanProgressView
        filesIndexed={scanProgress.filesIndexed}
        featuresDetected={scanProgress.featuresDetected}
        isComplete={false}
      />
    );
  }

  if (baselineFeatures && !selectedFeatureForConversion) {
    const totalFiles = baselineFeatures.reduce((s, f) => s + f.files.length, 0);
    return (
      <>
        <ScanProgressView
          filesIndexed={totalFiles}
          featuresDetected={baselineFeatures.length}
          isComplete={true}
        />
        <BaselineFeatureList
          features={baselineFeatures}
          onConvert={setSelectedFeatureForConversion}
        />
      </>
    );
  }

  if (showWelcome || (!dashboardState.initialized && !scanProgress && !baselineFeatures)) {
    return <WelcomeState />;
  }

  return (
    <DashboardShell
      dashboardState={dashboardState}
      handoffPackages={handoffPackages}
      activatingId={activatingId}
      failedActivations={failedActivations}
      onActivate={handleActivate}
      {...(planningSession !== null ? { planningSession } : {})}
      {...(featureSession !== null ? { featureSession } : {})}
      {...(specsGenerated !== null ? { specsGenerated } : {})}
      onSendMessage={handleSendMessage}
      onGenerateArtifacts={handleGenerateArtifacts}
      onApproveSpec={handleApproveSpec}
      onReturnToPlanning={handleReturnToPlanning}
      onApproveErd={handleApproveErd}
      onRequestErdChanges={handleRequestErdChanges}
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
      {...(branchNameProposal !== null ? { branchNameProposal } : {})}
      {...(rebaseRequired !== null ? { rebaseRequired } : {})}
      {...(rebaseProposal !== null ? { rebaseProposal } : {})}
      onConfirmBranchName={handleConfirmBranchName}
      onSubmitBranchTokenValues={handleSubmitBranchTokenValues}
      onCancelBranchName={handleCancelBranchName}
      onResolveRebase={handleResolveRebase}
      onApplyRebase={handleApplyRebase}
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

import { useState } from "react";
import type { DashboardState, FeatureListRow, HandoffPackageSummary, ChatMessage, ChecklistItem, ERDSummary, SpecSummary, StageLockInfo, SyncConflictArtifact, WebActivityFeature, RebaseProposal, TaskResultMessage, EditBlockWithTier } from "../types/rpc.js";
import { HandoffQueue } from "./HandoffQueue.js";
import { AIProviderSettings } from "./AIProviderSettings.js";
import { PlanningSession } from "./PlanningSession.js";
import { SpecReview } from "./SpecReview.js";
import { StageIndicator } from "./StageIndicator.js";
import { FeaturePipelineView } from "./FeaturePipelineView.js";
import { TaskResultPanel } from "./TaskResultPanel.js";
import { ConflictResolver } from "./ConflictResolver.js";
import { BranchConfirmationPanel } from "./BranchConfirmationPanel.js";
import { RebaseResolutionPanel } from "./RebaseResolutionPanel.js";
import { ReconciliationDiffPanel } from "./ReconciliationDiffPanel.js";

type ActiveTab = "dashboard" | "settings";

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

interface Props {
  dashboardState: DashboardState;
  featureList?: FeatureListRow[];
  activeFeatureSessionId?: string | null;
  onSelectActiveFeature?: (id: string) => void;
  handoffPackages: HandoffPackageSummary[];
  activatingId: string | null;
  failedActivations: Record<string, string>;
  onActivate: (id: string) => void;
  planningSession?: PlanningSessionState;
  featureSession?: FeatureSessionState;
  specsGenerated?: { erds: ERDSummary[]; specs: SpecSummary[] };
  onSendMessage: (sessionId: string, message: string) => void;
  onGenerateArtifacts: (sessionId: string, acknowledgedAssumptions?: string[]) => void;
  onApproveSpec: (specId: string) => void;
  onReturnToPlanning: (specId: string, reason: string) => void;
  onApproveErd: (erdId: string) => void;
  onRequestErdChanges: (erdId: string, reason: string) => void;
  onNewFeature: () => void;
  onSelectStage: (sessionId: string, stage: string) => void;
  onAdvanceStage: (sessionId: string) => void;
  isOffline?: boolean;
  syncConflicts?: SyncConflictArtifact[];
  onTriggerSync?: () => void;
  onKeepLocal?: (artifactId: string) => void;
  onKeepRemote?: (artifactId: string) => void;
  onMerge?: (artifactId: string) => void;
  webActivityFeatures?: WebActivityFeature[];
  currentEngineerId?: string;
  onSoftClaim?: (featureId: string, action: "claim" | "clear") => void;
  branchNameProposal?: { proposed: string; missingTokens: string[]; enforcePattern: boolean; enforcementError?: string };
  rebaseRequired?: { featureId: string; divergedCommitCount: number; divergedFiles: string[] };
  rebaseProposal?: RebaseProposal;
  onConfirmBranchName?: (name: string) => void;
  onSubmitBranchTokenValues?: (values: Record<string, string>) => void;
  onCancelBranchName?: () => void;
  onResolveRebase?: (featureId: string) => void;
  onApplyRebase?: (featureId: string) => void;
  reconciliationPending?: { handoffId: string; affectedTaskIds: string[]; reason: string; reconciliationEventId?: string } | null;
  reconciliationDiff?: import("../types/rpc.js").ReconciliationDiffPayload | null;
  reconciliationDiffLoading?: boolean;
  reconciliationDiffError?: string | null;
  onViewDiff?: (reconciliationEventId: string) => void;
  onDismissDiff?: () => void;
  onStartReconciliation?: () => void;
  taskResult?: TaskResultMessage | null;
  taskRunning?: string | null;
  onRunTask?: (taskId: string, sessionId: string) => void;
  onApproveTask?: (taskId: string, editBlocks: EditBlockWithTier[], specId: string) => void;
  onRequestTaskChanges?: (taskId: string, feedback: string) => void;
  onEscalateTier?: (blockId: string, newTier: import("../types/rpc.js").ConsentTier) => void;
  onDeleteTask?: (taskId: string) => void;
  taskDeleteError?: string;
  onGenerateTasks?: (featureSessionId: string, handoffId: string, specIds: string[]) => void;
}

function getStatusColor(status: WebActivityFeature["status"]): string {
  switch (status) {
    case "Drafting": return "#666";
    case "Awaiting Review": return "#d4a017";
    case "Returned": return "#e0a040";
    case "Syncing to Google Docs": return "#4a9eff";
    case "Approved": return "#4caf50";
    case "Handoff Queued": return "#4a9eff";
    case "Activated": return "#9c6bf7";
    default: return "#666";
  }
}

function getInitials(name: string): string {
  return name
    .split(" ")
    .map(w => w[0] ?? "")
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

interface WebActivitySectionProps {
  features: WebActivityFeature[];
  currentEngineerId?: string;
  onSoftClaim?: (featureId: string, action: "claim" | "clear") => void;
  isDiverged?: boolean;
}

function WebActivitySection({ features, currentEngineerId, onSoftClaim, isDiverged }: WebActivitySectionProps) {
  const [optimisticClaims, setOptimisticClaims] = useState<Record<string, boolean>>({});

  function isClaimed(feature: WebActivityFeature): boolean {
    if (optimisticClaims[feature.chronicleId] !== undefined) {
      return optimisticClaims[feature.chronicleId];
    }
    return feature.softClaims.some(c => c.engineerId === currentEngineerId && c.status === "active");
  }

  function handleToggle(feature: WebActivityFeature) {
    if (!onSoftClaim) return;
    const claimed = isClaimed(feature);
    setOptimisticClaims(prev => ({ ...prev, [feature.chronicleId]: !claimed }));
    onSoftClaim(feature.chronicleId, claimed ? "clear" : "claim");
  }

  return (
    <div style={webActivityStyles.section}>
      <p style={webActivityStyles.sectionHeader}>Web Activity</p>
      {features.map(feature => (
        <div key={feature.chronicleId} style={webActivityStyles.card}>
          <div style={webActivityStyles.cardHeader}>
            <span style={webActivityStyles.featureTitle} title={feature.chronicleTitle}>
              {feature.chronicleTitle}
            </span>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              {isDiverged && (
                <span
                  style={{
                    ...webActivityStyles.statusBadge,
                    backgroundColor: "rgba(224, 160, 64, 0.2)",
                    color: "#e0a040",
                    borderColor: "rgba(224, 160, 64, 0.5)",
                  }}
                >
                  ⚠ Diverged
                </span>
              )}
              <span
                style={{
                  ...webActivityStyles.statusBadge,
                  backgroundColor: `${getStatusColor(feature.status)}22`,
                  color: getStatusColor(feature.status),
                  borderColor: `${getStatusColor(feature.status)}55`,
                }}
              >
                {feature.status}
              </span>
            </div>
          </div>
          <div style={webActivityStyles.cardFooter}>
            <div style={webActivityStyles.avatarRow}>
              {feature.softClaims.filter(c => c.status === "active").map(claim => (
                <span
                  key={claim.engineerId}
                  style={webActivityStyles.avatar}
                  title={claim.engineerName}
                >
                  {getInitials(claim.engineerName)}
                </span>
              ))}
            </div>
            {onSoftClaim && (
              <button
                style={{
                  ...webActivityStyles.claimBtn,
                  ...(isClaimed(feature) ? webActivityStyles.claimBtnActive : {}),
                }}
                onClick={() => handleToggle(feature)}
              >
                {isClaimed(feature) ? "Unclaim" : "Claim"}
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function FeatureListSidebar({
  featureList,
  activeFeatureSessionId,
  onSelect,
}: {
  featureList: FeatureListRow[];
  activeFeatureSessionId: string | null;
  onSelect: (id: string) => void;
}) {
  if (featureList.length === 0) {
    return (
      <div style={featureListSidebarStyles.empty}>
        <p style={featureListSidebarStyles.emptyText}>No features yet</p>
        <p style={featureListSidebarStyles.emptySub}>Activate a handoff to see features here.</p>
      </div>
    );
  }
  return (
    <div style={featureListSidebarStyles.list}>
      {featureList.map((row) => {
        const isActive = row.featureSessionId === activeFeatureSessionId;
        const progress = row.tasksTotal > 0 ? `${row.tasksDone}/${row.tasksTotal}` : "—";
        return (
          <button
            key={row.featureSessionId}
            type="button"
            style={{
              ...featureListSidebarStyles.row,
              ...(isActive ? featureListSidebarStyles.rowActive : {}),
            }}
            onClick={() => onSelect(row.featureSessionId)}
          >
            <div style={featureListSidebarStyles.rowName} title={row.featureName}>
              {row.featureName}
            </div>
            <div style={featureListSidebarStyles.rowMeta}>
              <span style={featureListSidebarStyles.stage}>{row.currentStage}</span>
              <span style={featureListSidebarStyles.progress}>{progress}</span>
              {row.branchName && (
                <span style={featureListSidebarStyles.branch} title={row.branchName}>
                  {row.branchName}
                </span>
              )}
            </div>
            <div style={featureListSidebarStyles.badges}>
              {row.hasReconciliationPending && (
                <span style={featureListSidebarStyles.badgeRecon}>Recon</span>
              )}
              {row.hasDivergence && (
                <span style={featureListSidebarStyles.badgeDiverged}>Diverged</span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}

export function DashboardShell({
  dashboardState,
  featureList = [],
  activeFeatureSessionId = null,
  onSelectActiveFeature,
  handoffPackages,
  activatingId,
  failedActivations,
  onActivate,
  planningSession,
  featureSession,
  specsGenerated,
  onSendMessage,
  onGenerateArtifacts,
  onApproveSpec,
  onReturnToPlanning,
  onApproveErd,
  onRequestErdChanges,
  onNewFeature,
  onSelectStage,
  onAdvanceStage,
  isOffline = false,
  syncConflicts = [],
  onTriggerSync,
  onKeepLocal,
  onKeepRemote,
  onMerge,
  webActivityFeatures = [],
  currentEngineerId,
  onSoftClaim,
  branchNameProposal,
  rebaseRequired,
  rebaseProposal,
  onConfirmBranchName,
  onSubmitBranchTokenValues,
  onCancelBranchName,
  onResolveRebase,
  onApplyRebase,
  reconciliationPending,
  reconciliationDiff,
  reconciliationDiffLoading,
  reconciliationDiffError,
  onViewDiff,
  onDismissDiff,
  onStartReconciliation,
  taskResult,
  taskRunning,
  onRunTask,
  onApproveTask,
  onRequestTaskChanges,
  onEscalateTier,
  onDeleteTask,
  taskDeleteError,
  onGenerateTasks,
}: Props) {
  const [activeTab, setActiveTab] = useState<ActiveTab>("dashboard");
  const [showRebasePanel, setShowRebasePanel] = useState(false);
  const [pendingDeleteTaskId, setPendingDeleteTaskId] = useState<string | null>(null);
  const [showReconciliationWarning, setShowReconciliationWarning] = useState(false);
  const hasActiveHandoff = Boolean(dashboardState.activeHandoffId);
  const hasQueue = handoffPackages.length > 0;
  const isDiverged = Boolean(dashboardState.branchStatus?.isDiverged);

  const allSpecsApproved =
    Boolean(specsGenerated) &&
    specsGenerated!.specs.length > 0 &&
    specsGenerated!.specs.every(s => s.status === "approved") &&
    (specsGenerated!.erds.length === 0 || specsGenerated!.erds.every(e => (e.status ?? "draft") === "approved"));

  const sidebarTitle = planningSession ? "Planning Session" : featureSession ? "Feature Pipeline" : "Chat";

  return (
    <div style={styles.root}>
      {/* Left sidebar */}
      <aside style={styles.sidebar}>
        <div style={styles.sidebarHeader}>
          <span style={styles.sidebarTitle}>{sidebarTitle}</span>
        </div>

        <FeatureListSidebar
          featureList={featureList}
          activeFeatureSessionId={activeFeatureSessionId ?? null}
          onSelect={onSelectActiveFeature ?? (() => undefined)}
        />

        {featureSession && !planningSession ? (
          <>
            <StageIndicator
              stages={featureSession.stages}
              currentStage={featureSession.currentStage}
              onSelectStage={stage => onSelectStage(featureSession.sessionId, stage)}
            />
            {featureSession.stageLockState?.blocked && (
              <div style={styles.stageLockError}>
                <p style={styles.stageLockErrorText}>
                  {featureSession.stageLockState.blockedReason ?? "Stage is locked"}
                </p>
              </div>
            )}
            {rebaseRequired && (
              <div style={styles.stageLockError}>
                <p style={styles.stageLockErrorText}>
                  ⚠ Branch is behind upstream by {rebaseRequired.divergedCommitCount} commits. Resolve before continuing.
                </p>
                <button
                  style={styles.offlineBannerBtn}
                  onClick={() => {
                    onResolveRebase?.(rebaseRequired.featureId);
                    setShowRebasePanel(true);
                  }}
                >
                  Resolve Rebase
                </button>
              </div>
            )}
            <div style={styles.advanceStageContainer}>
              <button
                style={{
                  ...styles.advanceStageBtn,
                  ...(featureSession.currentStage === "tasks" ? styles.advanceStageBtnDisabled : {}),
                }}
                disabled={featureSession.currentStage === "tasks"}
                onClick={() => onAdvanceStage(featureSession.sessionId)}
              >
                Advance Stage →
              </button>
            </div>
            <div style={styles.sidebarPlaceholder}>
              <p style={styles.placeholderText}>Chat will appear here when feature AI is active.</p>
            </div>
          </>
        ) : planningSession ? (
          <PlanningSession
            sessionId={planningSession.sessionId}
            handoffTitle={planningSession.handoffTitle}
            messages={planningSession.messages}
            checklistItems={planningSession.checklistItems}
            canGenerate={planningSession.canGenerate}
            {...(planningSession.blockedReason !== undefined ? { blockedReason: planningSession.blockedReason } : {})}
            requiresAcknowledgment={planningSession.requiresAcknowledgment}
            reconciliationPending={reconciliationPending ?? undefined}
            showReconciliationWarning={showReconciliationWarning}
            onViewDiff={onViewDiff}
            onStartReconciliation={onStartReconciliation}
            onSendMessage={msg => onSendMessage(planningSession.sessionId, msg)}
            onGenerateArtifacts={ack => onGenerateArtifacts(planningSession.sessionId, ack)}
          />
        ) : (
          <div style={styles.sidebarPlaceholder}>
            <p style={styles.placeholderText}>Chat sidebar coming in a future task.</p>
          </div>
        )}
      </aside>

      {/* Main content area */}
      <div style={styles.contentArea}>
        {/* Offline banner */}
        {isOffline && (
          <div style={styles.offlineBanner}>
            <span style={styles.offlineBannerText}>⚠ Working in local-only mode.</span>
            <button style={styles.offlineBannerBtn} onClick={onTriggerSync}>
              Connect to sync
            </button>
          </div>
        )}

        {/* Tab bar */}
        <div style={styles.tabBar}>
          <button
            style={{ ...styles.tab, ...(activeTab === "dashboard" ? styles.tabActive : {}) }}
            onClick={() => setActiveTab("dashboard")}
          >
            Dashboard
          </button>
          <button
            style={{ ...styles.tab, ...(activeTab === "settings" ? styles.tabActive : {}) }}
            onClick={() => setActiveTab("settings")}
          >
            Settings
          </button>
          {specsGenerated && !allSpecsApproved ? (
            <span style={styles.policyGateHint} title="Approve all ERDs and specs to unlock task generation">
              Approve all to generate tasks
            </span>
          ) : (
            <button
              style={styles.newFeatureBtn}
              onClick={onNewFeature}
            >
              + New Feature
            </button>
          )}
        </div>

        <main style={activeTab === "settings" ? styles.main : styles.mainFill}>
          {activeTab === "settings" ? (
            <AIProviderSettings />
          ) : reconciliationDiff ? (
            <ReconciliationDiffPanel
              payload={reconciliationDiff}
              isLoading={reconciliationDiffLoading}
              error={reconciliationDiffError}
              onStartReconciliation={onStartReconciliation ?? (() => undefined)}
              onDismiss={onDismissDiff ?? (() => undefined)}
              onRetryGenerateSummary={id => onViewDiff?.(id)}
            />
          ) : branchNameProposal ? (
            <BranchConfirmationPanel
              proposed={branchNameProposal.proposed}
              missingTokens={branchNameProposal.missingTokens}
              enforcePattern={branchNameProposal.enforcePattern}
              enforcementError={branchNameProposal.enforcementError}
              onConfirm={name => onConfirmBranchName?.(name)}
              onCancel={() => onCancelBranchName?.()}
              onSubmitTokenValues={vals => onSubmitBranchTokenValues?.(vals)}
            />
          ) : rebaseRequired && showRebasePanel ? (
            <RebaseResolutionPanel
              featureId={rebaseRequired.featureId}
              divergedCommitCount={rebaseRequired.divergedCommitCount}
              divergedFiles={rebaseRequired.divergedFiles}
              proposal={rebaseProposal}
              onApplyRebase={fid => onApplyRebase?.(fid)}
              onDismiss={() => setShowRebasePanel(false)}
            />
          ) : syncConflicts.length > 0 ? (
            <ConflictResolver
              conflicts={syncConflicts}
              onKeepLocal={onKeepLocal ?? (() => undefined)}
              onKeepRemote={onKeepRemote ?? (() => undefined)}
              onMerge={onMerge ?? (() => undefined)}
            />
          ) : taskResult ? (
            <TaskResultPanel
              taskId={taskResult.taskId}
              taskTitle={dashboardState.taskListSummary.find(t => t.id === taskResult!.taskId)?.title ?? taskResult.taskId.slice(0, 8)}
              summary={taskResult.summary}
              editBlocks={taskResult.editBlocks}
              tierResolution={taskResult.tierResolution}
              policyProfile={taskResult.policyProfile}
              onApprove={(tid, blocks) => {
                const specId = dashboardState.taskListSummary.find(t => t.id === tid)?.specId ?? "";
                onApproveTask?.(tid, blocks, specId);
              }}
              onRequestChanges={(tid, feedback) => onRequestTaskChanges?.(tid, feedback)}
              onEscalateTier={onEscalateTier}
            />
          ) : featureSession && !specsGenerated ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "24px", flex: 1 }}>
              <FeaturePipelineView
                featureId={featureSession.featureId}
                stages={featureSession.stages}
                currentStage={featureSession.currentStage}
                onSelectStage={stage => onSelectStage(featureSession.sessionId, stage)}
              />
              {featureSession.currentStage === "tasks" && dashboardState.taskListSummary.length === 0 && onGenerateTasks && (
                <div style={taskListStyles.section}>
                  <div style={taskListStyles.sectionLabel}>Tasks</div>
                  <button
                    type="button"
                    style={taskListStyles.runBtn}
                    onClick={() => {
                      const handoffId = dashboardState.activeHandoffId ?? "";
                      onGenerateTasks(featureSession.sessionId, handoffId, []);
                    }}
                  >
                    Generate Tasks
                  </button>
                </div>
              )}
              {featureSession.currentStage === "tasks" && dashboardState.taskListSummary.length > 0 && (
                <div style={taskListStyles.section}>
                  <div style={taskListStyles.sectionLabel}>Tasks</div>
                  {taskDeleteError && (
                    <div style={taskListStyles.deleteErrorBanner}>{taskDeleteError}</div>
                  )}
                  <div style={taskListStyles.list}>
                    {(() => {
                      const tasks = dashboardState.taskListSummary;
                      const specIds = Array.from(
                        new Set(tasks.map(t => t.specId ?? "__ungrouped__")),
                      );
                      return specIds.map(sid => (
                        <div key={sid}>
                          <div style={taskListStyles.specGroupLabel}>
                            {sid === "__ungrouped__" ? "Ungrouped" : `SPEC: ${sid}`}
                          </div>
                          {tasks
                            .filter(t => (t.specId ?? "__ungrouped__") === sid)
                            .map((task) => {
                              const isRunning = taskRunning === task.id;
                              const isDisabled = isRunning || task.status === "completed" || task.status === "blocked";
                              const isPendingDelete = pendingDeleteTaskId === task.id;
                              return (
                                <div key={task.id} style={taskListStyles.row}>
                                  <span style={taskListStyles.taskTitle}>{task.title}</span>
                                  {task.assignee_type === "human" && (
                                    <span style={taskListStyles.manualBadge}>Manual</span>
                                  )}
                                  {isPendingDelete ? (
                                    <div style={taskListStyles.confirmRow}>
                                      <span style={taskListStyles.deleteLabel}>Delete?</span>
                                      <button
                                        type="button"
                                        style={taskListStyles.confirmDeleteBtn}
                                        onClick={() => {
                                          onDeleteTask?.(task.id);
                                          setPendingDeleteTaskId(null);
                                        }}
                                      >
                                        Confirm
                                      </button>
                                      <button
                                        type="button"
                                        style={taskListStyles.cancelDeleteBtn}
                                        onClick={() => setPendingDeleteTaskId(null)}
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <>
                                      <span style={taskListStyles.taskStatus}>{task.status}</span>
                                      {!isDisabled && (
                                        <button
                                          type="button"
                                          style={{
                                            ...taskListStyles.runBtn,
                                            ...(isDisabled ? taskListStyles.runBtnDisabled : {}),
                                          }}
                                          disabled={isDisabled}
                                          onClick={() => {
                                            if (reconciliationPending) {
                                              setShowReconciliationWarning(true);
                                              return;
                                            }
                                            onRunTask?.(task.id, featureSession.sessionId);
                                          }}
                                        >
                                          {isRunning ? "Running…" : "Run Task"}
                                        </button>
                                      )}
                                      {onDeleteTask && (
                                        <button
                                          type="button"
                                          style={taskListStyles.deleteBtn}
                                          onClick={() => setPendingDeleteTaskId(task.id)}
                                          title="Delete task"
                                        >
                                          ×
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>
                              );
                            })}
                        </div>
                      ));
                    })()}
                  </div>
                </div>
              )}
            </div>
          ) : specsGenerated ? (
            <SpecReview
              erds={specsGenerated.erds}
              specs={specsGenerated.specs}
              onApproveSpec={onApproveSpec}
              onReturnToPlanning={onReturnToPlanning}
              onApproveErd={onApproveErd}
              onRequestErdChanges={onRequestErdChanges}
            />
          ) : hasActiveHandoff && planningSession ? (
            <div style={{ ...styles.activeHandoff, opacity: 0.3 }}>
              <p style={styles.activeLabel}>Active Handoff</p>
              <p style={styles.activeId}>{dashboardState.activeHandoffId}</p>
              {planningSession && (
                <>
                  <p style={{ ...styles.activeLabel, marginTop: 12 }}>
                    {planningSession.chronicleTitle}
                  </p>
                  <p style={{ fontSize: 13, color: "#aaa", margin: "4px 0 0" }}>
                    {planningSession.prdTitle} · v{planningSession.prdVersion}
                  </p>
                </>
              )}
            </div>
          ) : hasActiveHandoff ? (
            <div style={styles.activeHandoff}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <p style={styles.activeLabel}>Active Handoff</p>
                {isDiverged && (
                  <span
                    style={{
                      fontSize: "10px",
                      fontWeight: 600,
                      padding: "2px 6px",
                      borderRadius: "4px",
                      backgroundColor: "rgba(224, 160, 64, 0.2)",
                      color: "#e0a040",
                      border: "1px solid rgba(224, 160, 64, 0.5)",
                    }}
                  >
                    ⚠ Diverged
                  </span>
                )}
              </div>
              <p style={styles.activeId}>{dashboardState.activeHandoffId}</p>
            </div>
          ) : hasQueue || webActivityFeatures.length > 0 ? (
            <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "auto" }}>
              {webActivityFeatures.length > 0 && (
                <WebActivitySection
                  features={webActivityFeatures}
                  {...(currentEngineerId !== undefined ? { currentEngineerId } : {})}
                  {...(onSoftClaim !== undefined ? { onSoftClaim } : {})}
                  isDiverged={isDiverged}
                />
              )}
              {hasQueue && (
                <HandoffQueue
                  packages={handoffPackages}
                  activatingId={activatingId}
                  failedActivations={failedActivations}
                  onActivate={onActivate}
                />
              )}
            </div>
          ) : (
            <div style={styles.emptyState}>
              <svg width="40" height="40" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path
                  d="M20 4L34 12V28L20 36L6 28V12L20 4Z"
                  stroke="#444"
                  strokeWidth="1.5"
                  fill="none"
                />
              </svg>
              <p style={styles.emptyTitle}>No active handoff</p>
              <p style={styles.emptyDesc}>Activate a handoff package to begin coordinating.</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

const taskListStyles: Record<string, React.CSSProperties> = {
  section: { display: "flex", flexDirection: "column", gap: "8px", padding: "0 32px 32px" },
  sectionLabel: { fontSize: "12px", fontWeight: 600, color: "#888", textTransform: "uppercase" as const },
  list: { display: "flex", flexDirection: "column", gap: "8px" },
  row: { display: "flex", alignItems: "center", gap: "12px", padding: "10px 12px", backgroundColor: "#252526", borderRadius: "6px", border: "1px solid #3a3a3a" },
  taskTitle: { flex: 1, fontSize: "13px", color: "#e0e0e0" },
  taskStatus: { fontSize: "11px", color: "#888", textTransform: "capitalize" as const },
  runBtn: { padding: "6px 14px", fontSize: "12px", fontWeight: 600, backgroundColor: "#7C6AF7", color: "#fff", border: "none", borderRadius: "4px", cursor: "pointer", fontFamily: "inherit" },
  runBtnDisabled: { opacity: 0.5, cursor: "not-allowed" },
  deleteBtn: { padding: "2px 8px", fontSize: "16px", lineHeight: 1, fontWeight: 400, backgroundColor: "transparent", color: "#c44", border: "1px solid rgba(204, 68, 68, 0.5)", borderRadius: "4px", cursor: "pointer", fontFamily: "inherit" },
  confirmDeleteBtn: { padding: "6px 12px", fontSize: "12px", fontWeight: 600, backgroundColor: "#c44", color: "#fff", border: "none", borderRadius: "4px", cursor: "pointer", fontFamily: "inherit" },
  cancelDeleteBtn: { padding: "6px 12px", fontSize: "12px", fontWeight: 600, backgroundColor: "transparent", color: "#888", border: "1px solid #555", borderRadius: "4px", cursor: "pointer", fontFamily: "inherit" },
  confirmRow: { display: "flex", alignItems: "center", gap: "8px" },
  deleteLabel: { fontSize: "12px", color: "#c44" },
  deleteErrorBanner: { fontSize: "12px", color: "#e0a040", backgroundColor: "rgba(224, 160, 64, 0.15)", padding: "8px 12px", borderRadius: "4px", border: "1px solid rgba(224, 160, 64, 0.4)" },
  specGroupLabel: { fontSize: "10px", fontWeight: 700, color: "#666", textTransform: "uppercase" as const, letterSpacing: "0.08em", padding: "8px 0 4px", marginTop: "4px" },
  manualBadge: { fontSize: "10px", color: "#e0a040", backgroundColor: "rgba(224,160,64,0.15)", border: "1px solid rgba(224,160,64,0.4)", borderRadius: "4px", padding: "2px 6px", flexShrink: 0 },
};

const styles: Record<string, React.CSSProperties> = {
  root: {
    display: "flex",
    height: "100vh",
    backgroundColor: "#1e1e1e",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    color: "#e0e0e0",
    overflow: "hidden",
  },
  sidebar: {
    width: "260px",
    flexShrink: 0,
    backgroundColor: "#161616",
    borderRight: "1px solid #2a2a2a",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
  sidebarHeader: {
    padding: "16px 18px 12px",
    borderBottom: "1px solid #2a2a2a",
    flexShrink: 0,
  },
  sidebarTitle: {
    fontSize: "11px",
    fontWeight: 600,
    letterSpacing: "0.08em",
    textTransform: "uppercase" as const,
    color: "#666",
  },
  sidebarPlaceholder: {
    flex: 1,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "24px",
  },
  placeholderText: {
    fontSize: "12px",
    color: "#555",
    textAlign: "center" as const,
    lineHeight: "1.5",
    margin: 0,
  },
  contentArea: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
  tabBar: {
    display: "flex",
    alignItems: "center",
    borderBottom: "1px solid #2a2a2a",
    padding: "0 16px",
    flexShrink: 0,
  },
  policyGateHint: {
    marginLeft: "auto",
    fontSize: 11,
    color: "#888",
    fontStyle: "italic",
  },
  newFeatureBtn: {
    marginLeft: "auto",
    background: "#7C6AF7",
    border: "none",
    borderRadius: "5px",
    color: "#fff",
    cursor: "pointer",
    fontSize: "11px",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    fontWeight: 600,
    padding: "4px 10px",
    letterSpacing: "0.02em",
  },
  advanceStageContainer: {
    padding: "8px 12px",
    flexShrink: 0,
  },
  advanceStageBtn: {
    width: "100%",
    background: "#7C6AF7",
    border: "none",
    borderRadius: "5px",
    color: "#fff",
    cursor: "pointer",
    fontSize: "11px",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    fontWeight: 600,
    padding: "6px 10px",
    letterSpacing: "0.02em",
    textAlign: "center" as const,
  },
  advanceStageBtnDisabled: {
    opacity: 0.35,
    cursor: "not-allowed",
  },
  stageLockError: {
    padding: "8px 12px",
    margin: "0 12px 4px",
    backgroundColor: "rgba(224, 100, 64, 0.12)",
    border: "1px solid rgba(224, 100, 64, 0.3)",
    borderRadius: "6px",
    flexShrink: 0,
  },
  stageLockErrorText: {
    margin: 0,
    fontSize: "11px",
    color: "#e06440",
    lineHeight: "1.4",
  },
  tab: {
    background: "none",
    border: "none",
    borderBottom: "2px solid transparent",
    color: "#888",
    cursor: "pointer",
    fontSize: "12px",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    fontWeight: 500,
    padding: "10px 12px",
    marginBottom: "-1px",
  },
  tabActive: {
    borderBottomColor: "#7C6AF7",
    color: "#e0e0e0",
  },
  main: {
    flex: 1,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "32px",
    overflow: "auto",
  },
  mainFill: {
    flex: 1,
    display: "flex",
    overflow: "hidden",
  },
  emptyState: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "12px",
  },
  emptyTitle: {
    margin: 0,
    fontSize: "16px",
    fontWeight: 600,
    color: "#888",
  },
  emptyDesc: {
    margin: 0,
    fontSize: "13px",
    color: "#555",
    textAlign: "center" as const,
    maxWidth: "260px",
    lineHeight: "1.6",
  },
  activeHandoff: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    padding: "32px",
    alignSelf: "center",
    margin: "auto",
  },
  activeLabel: {
    margin: 0,
    fontSize: "11px",
    fontWeight: 600,
    letterSpacing: "0.08em",
    textTransform: "uppercase" as const,
    color: "#7C6AF7",
  },
  activeId: {
    margin: 0,
    fontSize: "18px",
    fontWeight: 600,
    color: "#ffffff",
  },
  offlineBanner: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    padding: "8px 12px",
    margin: "0 12px 0",
    marginTop: "8px",
    backgroundColor: "rgba(224, 160, 64, 0.12)",
    border: "1px solid rgba(224, 160, 64, 0.3)",
    borderRadius: "6px",
    flexShrink: 0,
  },
  offlineBannerText: {
    fontSize: "12px",
    color: "#e0a040",
    flex: 1,
  },
  offlineBannerBtn: {
    background: "none",
    border: "1px solid rgba(224, 160, 64, 0.5)",
    borderRadius: "4px",
    color: "#e0a040",
    cursor: "pointer",
    fontSize: "11px",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    fontWeight: 600,
    padding: "3px 10px",
    letterSpacing: "0.02em",
  },
};

const webActivityStyles: Record<string, React.CSSProperties> = {
  section: {
    padding: "12px 16px",
    borderBottom: "1px solid #2a2a2a",
  },
  sectionHeader: {
    margin: "0 0 8px",
    fontSize: "10px",
    fontWeight: 700,
    letterSpacing: "0.1em",
    textTransform: "uppercase" as const,
    color: "#555",
  },
  card: {
    backgroundColor: "#1a1a1a",
    border: "1px solid #2a2a2a",
    borderRadius: "6px",
    padding: "8px 10px",
    marginBottom: "6px",
  },
  cardHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    marginBottom: "6px",
  },
  featureTitle: {
    fontSize: "12px",
    fontWeight: 600,
    color: "#e0e0e0",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
    flex: 1,
  },
  statusBadge: {
    fontSize: "10px",
    fontWeight: 600,
    padding: "1px 6px",
    borderRadius: "4px",
    border: "1px solid",
    flexShrink: 0,
    whiteSpace: "nowrap" as const,
  },
  cardFooter: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "6px",
  },
  avatarRow: {
    display: "flex",
    gap: "4px",
    flex: 1,
  },
  avatar: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "20px",
    height: "20px",
    borderRadius: "50%",
    backgroundColor: "#3a3a5c",
    color: "#9c8af7",
    fontSize: "9px",
    fontWeight: 700,
  },
  claimBtn: {
    background: "none",
    border: "1px solid #3a3a3a",
    borderRadius: "4px",
    color: "#777",
    cursor: "pointer",
    fontSize: "10px",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    fontWeight: 600,
    padding: "2px 8px",
    flexShrink: 0,
  },
  claimBtnActive: {
    borderColor: "#7C6AF7",
    color: "#9c8af7",
    backgroundColor: "rgba(124, 106, 247, 0.1)",
  },
};

const featureListSidebarStyles: Record<string, React.CSSProperties> = {
  empty: {
    padding: "12px 18px",
    borderBottom: "1px solid #2a2a2a",
  },
  emptyText: {
    margin: 0,
    fontSize: "12px",
    fontWeight: 600,
    color: "#666",
  },
  emptySub: {
    margin: "4px 0 0",
    fontSize: "11px",
    color: "#555",
    lineHeight: 1.4,
  },
  list: {
    borderBottom: "1px solid #2a2a2a",
    overflowY: "auto" as const,
    maxHeight: "200px",
  },
  row: {
    display: "block",
    width: "100%",
    textAlign: "left" as const,
    padding: "8px 18px",
    border: "none",
    borderBottom: "1px solid #252525",
    background: "none",
    color: "#e0e0e0",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    cursor: "pointer",
  },
  rowActive: {
    backgroundColor: "rgba(124, 106, 247, 0.15)",
    borderLeft: "3px solid #7C6AF7",
    paddingLeft: "15px",
  },
  rowName: {
    fontSize: "12px",
    fontWeight: 600,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  rowMeta: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    marginTop: "4px",
    fontSize: "10px",
    color: "#888",
  },
  stage: {
    textTransform: "capitalize" as const,
  },
  progress: {
    color: "#777",
  },
  branch: {
    maxWidth: "80px",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  badges: {
    display: "flex",
    gap: "4px",
    marginTop: "4px",
  },
  badgeRecon: {
    fontSize: "9px",
    fontWeight: 600,
    padding: "1px 4px",
    borderRadius: "3px",
    backgroundColor: "rgba(212, 160, 23, 0.2)",
    color: "#d4a017",
  },
  badgeDiverged: {
    fontSize: "9px",
    fontWeight: 600,
    padding: "1px 4px",
    borderRadius: "3px",
    backgroundColor: "rgba(224, 160, 64, 0.2)",
    color: "#e0a040",
  },
};

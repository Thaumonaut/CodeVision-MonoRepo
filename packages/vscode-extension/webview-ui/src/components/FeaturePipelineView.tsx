import type { StageLockInfo } from "../types/rpc.js";

interface Props {
  featureId: string;
  stages: StageLockInfo[];
  currentStage: string;
  onSelectStage: (stage: string) => void;
}

const STAGE_LABELS: Record<string, string> = {
  chronicle: "Chronicle",
  prd: "PRD",
  erd: "ERD",
  spec: "Spec",
  tasks: "Tasks",
};

export function FeaturePipelineView({ featureId, stages, currentStage, onSelectStage }: Props) {
  return (
    <div style={styles.root}>
      <div style={styles.header}>
        <p style={styles.title}>Feature Pipeline</p>
        <p style={styles.featureId}>{featureId.slice(0, 8)}</p>
      </div>

      <div style={styles.stagesRow}>
        {stages.map((stageInfo, index) => {
          const isActive = stageInfo.stage === currentStage || stageInfo.status === "active";
          const isApproved = stageInfo.status === "approved";
          const isLocked = stageInfo.status === "locked" && !isActive;

          return (
            <div key={stageInfo.stage} style={styles.stageWrapper}>
              {index > 0 && (
                <div style={{
                  ...styles.arrow,
                  ...(isApproved ? styles.arrowApproved : {}),
                }} />
              )}
              <button
                style={{
                  ...styles.chip,
                  ...(isActive ? styles.chipActive : {}),
                  ...(isApproved ? styles.chipApproved : {}),
                  ...(isLocked ? styles.chipLocked : {}),
                  cursor: "pointer",
                }}
                onClick={() => onSelectStage(stageInfo.stage)}
              >
                <span style={styles.chipIcon}>
                  {isApproved ? "✓" : isLocked ? "🔒" : "●"}
                </span>
                <span style={styles.chipLabel}>
                  {STAGE_LABELS[stageInfo.stage] ?? stageInfo.stage}
                </span>
                <span style={{
                  ...styles.chipStatus,
                  ...(isActive ? styles.chipStatusActive : {}),
                  ...(isApproved ? styles.chipStatusApproved : {}),
                  ...(isLocked ? styles.chipStatusLocked : {}),
                }}>
                  {isApproved ? "Approved" : isActive ? "In Progress" : "Locked"}
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    padding: "32px",
    display: "flex",
    flexDirection: "column",
    gap: "24px",
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  header: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "4px",
  },
  title: {
    margin: 0,
    fontSize: "18px",
    fontWeight: 600,
    color: "#e0e0e0",
  },
  featureId: {
    margin: 0,
    fontSize: "11px",
    color: "#555",
    fontFamily: "monospace",
  },
  stagesRow: {
    display: "flex",
    alignItems: "center",
    gap: 0,
    flexWrap: "wrap",
    justifyContent: "center",
  },
  stageWrapper: {
    display: "flex",
    alignItems: "center",
  },
  arrow: {
    width: "24px",
    height: "1px",
    backgroundColor: "#3a3a3a",
    flexShrink: 0,
  },
  arrowApproved: {
    backgroundColor: "#5fba7d",
  },
  chip: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "4px",
    backgroundColor: "#2a2a2a",
    border: "1px solid #3a3a3a",
    borderRadius: "8px",
    padding: "12px 16px",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    minWidth: "80px",
  },
  chipActive: {
    backgroundColor: "rgba(124, 106, 247, 0.15)",
    borderColor: "#7C6AF7",
  },
  chipApproved: {
    backgroundColor: "rgba(95, 186, 125, 0.1)",
    borderColor: "#5fba7d",
  },
  chipLocked: {
    opacity: 0.45,
  },
  chipIcon: {
    fontSize: "14px",
  },
  chipLabel: {
    fontSize: "12px",
    fontWeight: 600,
    color: "#e0e0e0",
  },
  chipStatus: {
    fontSize: "10px",
    fontWeight: 500,
    color: "#666",
    backgroundColor: "#1e1e1e",
    borderRadius: "4px",
    padding: "1px 6px",
  },
  chipStatusActive: {
    color: "#7C6AF7",
    backgroundColor: "rgba(124, 106, 247, 0.15)",
  },
  chipStatusApproved: {
    color: "#5fba7d",
    backgroundColor: "rgba(95, 186, 125, 0.12)",
  },
  chipStatusLocked: {
    color: "#555",
  },
};

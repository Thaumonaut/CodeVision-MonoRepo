import type { StageLockInfo } from "../types/rpc.js";

interface Props {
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

export function StageIndicator({ stages, currentStage, onSelectStage }: Props) {
  return (
    <div style={styles.root}>
      <p style={styles.heading}>PIPELINE</p>
      <div style={styles.list}>
        {stages.map((stageInfo, index) => {
          const isActive = stageInfo.stage === currentStage || stageInfo.status === "active";
          const isApproved = stageInfo.status === "approved";
          const isLocked = stageInfo.status === "locked" && !isActive;

          return (
            <div key={stageInfo.stage} style={styles.row}>
              {index > 0 && <div style={styles.connector} />}
              <button
                style={{
                  ...styles.node,
                  ...(isActive ? styles.nodeActive : {}),
                  ...(isApproved ? styles.nodeApproved : {}),
                  ...(isLocked ? styles.nodeLocked : {}),
                  cursor: isLocked ? "not-allowed" : "pointer",
                }}
                onClick={() => onSelectStage(stageInfo.stage)}
                title={isLocked ? `${STAGE_LABELS[stageInfo.stage]} — locked` : STAGE_LABELS[stageInfo.stage]}
              >
                <span style={styles.icon}>
                  {isApproved ? "✓" : isLocked ? "🔒" : "●"}
                </span>
                <span style={{
                  ...styles.label,
                  ...(isActive ? styles.labelActive : {}),
                  ...(isApproved ? styles.labelApproved : {}),
                  ...(isLocked ? styles.labelLocked : {}),
                }}>
                  {STAGE_LABELS[stageInfo.stage] ?? stageInfo.stage}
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
    padding: "12px 0",
    borderBottom: "1px solid #2a2a2a",
    flexShrink: 0,
  },
  heading: {
    margin: "0 0 8px 18px",
    fontSize: "10px",
    fontWeight: 600,
    letterSpacing: "0.1em",
    color: "#555",
    textTransform: "uppercase",
  },
  list: {
    display: "flex",
    flexDirection: "column",
    gap: 0,
    padding: "0 12px",
  },
  row: {
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
  },
  connector: {
    width: "1px",
    height: "8px",
    backgroundColor: "#333",
    marginLeft: "22px",
  },
  node: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    background: "none",
    border: "none",
    borderRadius: "6px",
    padding: "5px 6px",
    textAlign: "left",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    fontSize: "12px",
    color: "#888",
    width: "100%",
    transition: "background 0.1s",
  },
  nodeActive: {
    backgroundColor: "rgba(124, 106, 247, 0.12)",
    color: "#7C6AF7",
  },
  nodeApproved: {
    color: "#5fba7d",
  },
  nodeLocked: {
    opacity: 0.5,
  },
  icon: {
    fontSize: "10px",
    width: "16px",
    textAlign: "center",
    flexShrink: 0,
  },
  label: {
    fontWeight: 500,
    color: "#888",
  },
  labelActive: {
    fontWeight: 700,
    color: "#7C6AF7",
  },
  labelApproved: {
    color: "#5fba7d",
  },
  labelLocked: {
    color: "#555",
  },
};

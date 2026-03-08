import type { RebaseProposal } from "../types/rpc.js";

interface Props {
  featureId: string;
  divergedCommitCount: number;
  divergedFiles: string[];
  proposal?: RebaseProposal;
  onApplyRebase: (featureId: string) => void;
  onDismiss: () => void;
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    padding: "16px",
    backgroundColor: "#1e1e1e",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    color: "#e0e0e0",
    borderRadius: "8px",
    border: "1px solid rgba(224, 160, 64, 0.3)",
    maxWidth: "420px",
  },
  title: {
    margin: "0 0 12px",
    fontSize: "13px",
    fontWeight: 600,
    color: "#e0a040",
  },
  summary: {
    margin: "0 0 8px",
    fontSize: "12px",
    color: "#ccc",
    lineHeight: 1.5,
  },
  fileList: {
    margin: "8px 0",
    paddingLeft: "18px",
    fontSize: "11px",
    color: "#888",
    maxHeight: "80px",
    overflow: "auto",
  },
  stepsList: {
    margin: "12px 0",
    paddingLeft: "18px",
    fontSize: "12px",
    color: "#ccc",
    lineHeight: 1.6,
  },
  row: {
    display: "flex",
    gap: "8px",
    marginTop: "12px",
  },
  button: {
    padding: "6px 14px",
    fontSize: "12px",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    fontWeight: 600,
    borderRadius: "4px",
    border: "none",
    cursor: "pointer",
  },
  applyBtn: {
    background: "#e0a040",
    color: "#1e1e1e",
  },
  applyBtnDisabled: {
    opacity: 0.5,
    cursor: "not-allowed",
  },
  dismissBtn: {
    background: "transparent",
    color: "#888",
    border: "1px solid #3a3a3a",
  },
};

export function RebaseResolutionPanel({
  featureId,
  divergedCommitCount,
  divergedFiles,
  proposal,
  onApplyRebase,
  onDismiss,
}: Props) {
  return (
    <div style={styles.root}>
      <h3 style={styles.title}>⚠ Branch divergence</h3>
      <p style={styles.summary}>
        Branch is behind upstream by {divergedCommitCount} commit{divergedCommitCount !== 1 ? "s" : ""}. Resolve before
        continuing.
      </p>
      {divergedFiles.length > 0 && (
        <ul style={styles.fileList}>
          {divergedFiles.slice(0, 10).map((f) => (
            <li key={f}>{f}</li>
          ))}
          {divergedFiles.length > 10 && <li>… and {divergedFiles.length - 10} more</li>}
        </ul>
      )}
      {proposal?.summary && <p style={styles.summary}>{proposal.summary}</p>}
      {proposal?.proposedSteps && proposal.proposedSteps.length > 0 && (
        <ol style={styles.stepsList}>
          {proposal.proposedSteps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      )}
      <div style={styles.row}>
        <button
          style={{
            ...styles.button,
            ...styles.applyBtn,
            ...(proposal ? {} : styles.applyBtnDisabled),
          }}
          onClick={() => onApplyRebase(featureId)}
          disabled={!proposal}
        >
          Apply Rebase
        </button>
        <button style={{ ...styles.button, ...styles.dismissBtn }} onClick={onDismiss}>
          Dismiss
        </button>
      </div>
    </div>
  );
}

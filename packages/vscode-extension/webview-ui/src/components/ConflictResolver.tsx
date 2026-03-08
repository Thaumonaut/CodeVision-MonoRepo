import type { SyncConflictArtifact } from "../types/rpc.js";

interface Props {
  conflicts: SyncConflictArtifact[];
  onKeepLocal: (artifactId: string) => void;
  onKeepRemote: (artifactId: string) => void;
  onMerge: (artifactId: string) => void;
}

export function ConflictResolver({ conflicts, onKeepLocal, onKeepRemote, onMerge }: Props) {
  if (conflicts.length === 0) return null;

  return (
    <div style={styles.root}>
      <p style={styles.header}>
        {conflicts.length} sync conflict{conflicts.length > 1 ? "s" : ""} — resolve before continuing.
      </p>
      {conflicts.map((conflict) => (
        <div key={conflict.artifactId} style={styles.card}>
          <div style={styles.cardHeader}>
            <span style={styles.conflictLabel}>SYNC CONFLICT</span>
            <span style={styles.artifactMeta}>
              {conflict.artifactType} · {conflict.featureId.slice(0, 8)}…
            </span>
          </div>

          <div style={styles.diffRow}>
            <div style={styles.pane}>
              <p style={styles.paneLabel}>LOCAL</p>
              <pre style={styles.previewPre}>{conflict.localContent}</pre>
              <p style={styles.hashLabel}>Hash: {conflict.localHash.slice(0, 8)}…</p>
            </div>
            <div style={styles.divider} />
            <div style={styles.pane}>
              <p style={styles.paneLabel}>REMOTE</p>
              <pre style={styles.previewPre}>{conflict.remoteContent}</pre>
              <p style={styles.hashLabel}>Hash: {conflict.remoteHash.slice(0, 8)}…</p>
            </div>
          </div>

          <div style={styles.actions}>
            <button
              style={{ ...styles.btn, ...styles.btnLocal }}
              onClick={() => onKeepLocal(conflict.artifactId)}
            >
              Keep Local
            </button>
            <button
              style={{ ...styles.btn, ...styles.btnRemote }}
              onClick={() => onKeepRemote(conflict.artifactId)}
            >
              Keep Remote
            </button>
            <button
              style={{ ...styles.btn, ...styles.btnMerge }}
              onClick={() => onMerge(conflict.artifactId)}
            >
              Merge
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    display: "flex",
    flexDirection: "column",
    gap: "16px",
    padding: "16px",
    overflowY: "auto",
    flex: 1,
  },
  header: {
    margin: 0,
    fontSize: "12px",
    fontWeight: 600,
    color: "#e0a040",
    letterSpacing: "0.02em",
  },
  card: {
    border: "1px solid rgba(224, 160, 64, 0.3)",
    borderRadius: "6px",
    overflow: "hidden",
    backgroundColor: "rgba(224, 160, 64, 0.04)",
  },
  cardHeader: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "8px 12px",
    borderBottom: "1px solid rgba(224, 160, 64, 0.2)",
    backgroundColor: "rgba(224, 160, 64, 0.08)",
  },
  conflictLabel: {
    fontSize: "10px",
    fontWeight: 700,
    letterSpacing: "0.1em",
    color: "#e0a040",
    textTransform: "uppercase" as const,
  },
  artifactMeta: {
    fontSize: "11px",
    color: "#888",
  },
  diffRow: {
    display: "flex",
    borderBottom: "1px solid rgba(224, 160, 64, 0.2)",
  },
  pane: {
    flex: 1,
    padding: "10px 12px",
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    minWidth: 0,
  },
  paneLabel: {
    margin: 0,
    fontSize: "10px",
    fontWeight: 700,
    letterSpacing: "0.08em",
    color: "#666",
    textTransform: "uppercase" as const,
  },
  previewPre: {
    margin: 0,
    padding: "8px",
    backgroundColor: "#161616",
    border: "1px solid #2a2a2a",
    borderRadius: "4px",
    fontSize: "11px",
    color: "#c8c8c8",
    overflow: "auto",
    maxHeight: "200px",
    whiteSpace: "pre-wrap" as const,
    wordBreak: "break-word" as const,
    fontFamily: "var(--vscode-editor-font-family, monospace)",
    lineHeight: "1.5",
    flex: 1,
  },
  hashLabel: {
    margin: 0,
    fontSize: "10px",
    color: "#555",
    fontFamily: "var(--vscode-editor-font-family, monospace)",
  },
  divider: {
    width: "1px",
    backgroundColor: "rgba(224, 160, 64, 0.2)",
    flexShrink: 0,
  },
  actions: {
    display: "flex",
    gap: "8px",
    padding: "10px 12px",
  },
  btn: {
    border: "none",
    borderRadius: "4px",
    cursor: "pointer",
    fontSize: "11px",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    fontWeight: 600,
    padding: "5px 12px",
    letterSpacing: "0.02em",
  },
  btnLocal: {
    backgroundColor: "rgba(124, 106, 247, 0.15)",
    color: "#7C6AF7",
    border: "1px solid rgba(124, 106, 247, 0.3)",
  },
  btnRemote: {
    backgroundColor: "rgba(100, 180, 100, 0.1)",
    color: "#6db96d",
    border: "1px solid rgba(100, 180, 100, 0.25)",
  },
  btnMerge: {
    backgroundColor: "rgba(224, 160, 64, 0.12)",
    color: "#e0a040",
    border: "1px solid rgba(224, 160, 64, 0.3)",
  },
};

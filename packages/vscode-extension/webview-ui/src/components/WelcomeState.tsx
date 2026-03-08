import type { InitGreenfieldMessage, StartRepoScanMessage } from "../types/rpc.js";
import { vscodeApi } from "../vscodeApi.js";

export function WelcomeState() {
  return (
    <div style={styles.root}>
      <div style={styles.center}>
        <div style={styles.logoWrap}>
          {/* Hexagon logo mark */}
          <svg width="48" height="48" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path
              d="M24 4L42 14V34L24 44L6 34V14L24 4Z"
              stroke="#7C6AF7"
              strokeWidth="2"
              fill="none"
            />
            <path
              d="M24 12L36 19V33L24 40L12 33V19L24 12Z"
              fill="#7C6AF7"
              fillOpacity="0.15"
            />
          </svg>
        </div>
        <h1 style={styles.title}>CodeVision</h1>
        <p style={styles.tagline}>AI-powered project handoff &amp; coordination</p>

        <div style={styles.cardRow}>
          <button
            style={styles.card}
            onClick={() =>
              vscodeApi.postMessage({
                type: "INIT_GREENFIELD",
                requestId: crypto.randomUUID(),
                timestamp: Date.now(),
              } satisfies InitGreenfieldMessage)
            }
          >
            <span style={styles.cardIcon}>✦</span>
            <span style={styles.cardTitle}>Start a New Project</span>
            <span style={styles.cardDesc}>Create a new CodeVision workspace and begin the AI-assisted planning pipeline</span>
          </button>

          <button
            style={styles.card}
            onClick={() =>
              vscodeApi.postMessage({
                type: "START_REPO_SCAN",
                requestId: crypto.randomUUID(),
                timestamp: Date.now(),
              } satisfies StartRepoScanMessage)
            }
          >
            <span style={styles.cardIcon}>⬡</span>
            <span style={styles.cardTitle}>Attach to Existing Repo</span>
            <span style={styles.cardDesc}>Scan the repository and convert detected feature groups to managed features</span>
          </button>
        </div>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    backgroundColor: "#1e1e1e",
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    color: "#e0e0e0",
  },
  center: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "12px",
    maxWidth: "480px",
    width: "100%",
    padding: "32px 24px",
  },
  logoWrap: {
    marginBottom: "8px",
  },
  title: {
    margin: 0,
    fontSize: "24px",
    fontWeight: 600,
    letterSpacing: "-0.3px",
    color: "#ffffff",
  },
  tagline: {
    margin: 0,
    fontSize: "13px",
    color: "#888",
    marginBottom: "24px",
  },
  cardRow: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    width: "100%",
  },
  card: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: "6px",
    backgroundColor: "#2a2a2a",
    border: "1px solid #3a3a3a",
    borderRadius: "10px",
    padding: "18px 20px",
    cursor: "pointer",
    textAlign: "left",
    transition: "border-color 0.15s, background-color 0.15s",
    color: "inherit",
    width: "100%",
  },
  cardIcon: {
    fontSize: "18px",
    color: "#7C6AF7",
  },
  cardTitle: {
    fontSize: "14px",
    fontWeight: 600,
    color: "#ffffff",
  },
  cardDesc: {
    fontSize: "12px",
    color: "#888",
    lineHeight: "1.5",
  },
};

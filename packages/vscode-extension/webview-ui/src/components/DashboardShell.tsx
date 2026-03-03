import type { DashboardState } from "../types/rpc.js";

interface Props {
  dashboardState: DashboardState;
}

export function DashboardShell({ dashboardState }: Props) {
  return (
    <div style={styles.root}>
      {/* Left sidebar — Chat / navigation */}
      <aside style={styles.sidebar}>
        <div style={styles.sidebarHeader}>
          <span style={styles.sidebarTitle}>Chat</span>
        </div>
        <div style={styles.sidebarPlaceholder}>
          <p style={styles.placeholderText}>Chat sidebar coming in a future task.</p>
        </div>
      </aside>

      {/* Main content area */}
      <main style={styles.main}>
        {dashboardState.activeHandoffId ? (
          <div style={styles.activeHandoff}>
            <p style={styles.activeLabel}>Active Handoff</p>
            <p style={styles.activeId}>{dashboardState.activeHandoffId}</p>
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
  );
}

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
  },
  sidebarHeader: {
    padding: "16px 18px 12px",
    borderBottom: "1px solid #2a2a2a",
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
  main: {
    flex: 1,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "32px",
    overflow: "auto",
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
};

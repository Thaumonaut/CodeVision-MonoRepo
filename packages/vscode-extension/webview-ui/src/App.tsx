import { useEffect, useState } from "react";
import type { DashboardState, HostToWebviewMessage, RequestSignInMessage } from "./types/rpc.js";
import { WelcomeState } from "./components/WelcomeState.js";
import { DashboardShell } from "./components/DashboardShell.js";
import { vscodeApi } from "./vscodeApi.js";

const defaultState: DashboardState = {
  initialized: false,
  activeHandoffId: null,
  taskListSummary: [],
};

export function App() {
  const [dashboardState, setDashboardState] = useState<DashboardState>(defaultState);
  const [authRevoked, setAuthRevoked] = useState(false);

  useEffect(() => {
    const handler = (event: MessageEvent<HostToWebviewMessage>) => {
      const msg = event.data;
      switch (msg.type) {
        case "STATE_UPDATE":
          setDashboardState(msg.dashboardState);
          break;
        case "HANDOFF_QUEUE_UPDATE":
          // Future: update handoff queue in state
          break;
        case "RECONCILIATION_REQUIRED":
          // Future: surface reconciliation prompt
          break;
        case "AUTH_REVOKED":
          setAuthRevoked(true);
          break;
      }
    };

    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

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

  return <DashboardShell dashboardState={dashboardState} />;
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

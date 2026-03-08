interface ScanProgressViewProps {
  filesIndexed: number;
  featuresDetected: number;
  isComplete: boolean;
}

export function ScanProgressView({ filesIndexed, featuresDetected, isComplete }: ScanProgressViewProps) {
  return (
    <div style={styles.root}>
      <style>{`
        @keyframes scanIndeterminate {
          0% { width: 0%; margin-left: 0%; }
          50% { width: 60%; margin-left: 20%; }
          100% { width: 0%; margin-left: 100%; }
        }
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
        .scan-progress-fill {
          animation: scanIndeterminate 1.5s ease-in-out infinite;
        }
        .scan-pulse {
          animation: pulse 1.2s ease-in-out infinite;
        }
      `}</style>
      <div style={styles.card}>
        <h2 style={styles.header}>{isComplete ? "Repo Scan Complete" : "Scanning Repo…"}</h2>
        <p style={styles.subtitle}>
          {featuresDetected} feature groups detected · {filesIndexed} files indexed
        </p>
        <div style={styles.track}>
          <div
            className={isComplete ? "" : "scan-progress-fill"}
            style={{
              ...styles.fill,
              width: isComplete ? "100%" : "0%",
              marginLeft: isComplete ? "0" : undefined,
              backgroundColor: isComplete ? "#4a9eff" : "#4a9eff",
            }}
          />
        </div>
        {!isComplete && (
          <div className="scan-pulse" style={styles.indicator}>
            <span style={styles.dot}>●</span>
          </div>
        )}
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
  card: {
    backgroundColor: "#2a2a2a",
    border: "1px solid #3a3a3a",
    borderRadius: "10px",
    padding: "24px 28px",
    minWidth: "320px",
    maxWidth: "420px",
  },
  header: {
    margin: 0,
    fontSize: "18px",
    fontWeight: 600,
    color: "#ffffff",
    marginBottom: "8px",
  },
  subtitle: {
    margin: 0,
    fontSize: "13px",
    color: "#888",
    marginBottom: "16px",
  },
  track: {
    height: "8px",
    backgroundColor: "#333",
    borderRadius: "4px",
    overflow: "hidden",
    marginBottom: "12px",
  },
  fill: {
    height: "100%",
    borderRadius: "4px",
  },
  indicator: {
    display: "flex",
    justifyContent: "center",
  },
  dot: {
    fontSize: "10px",
    color: "#4a9eff",
  },
};

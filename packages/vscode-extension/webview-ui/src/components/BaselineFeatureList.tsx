import type { BaselineFeature } from "../types/rpc.js";

interface BaselineFeatureListProps {
  features: BaselineFeature[];
  onConvert: (feature: BaselineFeature) => void;
}

export function BaselineFeatureList({ features, onConvert }: BaselineFeatureListProps) {
  return (
    <div style={styles.root}>
      <div style={styles.grid}>
        {features.map((feature) => (
          <div key={feature.id} style={styles.card}>
            <div style={styles.cardHeader}>
              <span style={styles.name}>{feature.name}</span>
              <span style={styles.badge}>Baseline</span>
            </div>
            <p style={styles.directory}>{feature.directory || "(root)"}</p>
            <p style={styles.meta}>
              {feature.language} · {feature.files.length} files · {feature.entryPoints.length} entry points
            </p>
            <button
              type="button"
              style={styles.convertBtn}
              onClick={() => onConvert(feature)}
            >
              Convert to Managed
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    padding: "24px",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    color: "#e0e0e0",
    backgroundColor: "#1e1e1e",
    minHeight: "100vh",
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
    gap: "16px",
    maxWidth: "900px",
    margin: "0 auto",
  },
  card: {
    backgroundColor: "#2a2a2a",
    border: "1px solid #3a3a3a",
    borderRadius: "10px",
    padding: "16px",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  cardHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
  },
  name: {
    fontSize: "14px",
    fontWeight: 600,
    color: "#ffffff",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  badge: {
    fontSize: "10px",
    padding: "2px 6px",
    borderRadius: "4px",
    background: "#333",
    border: "1px solid #444",
    color: "#aaa",
    flexShrink: 0,
  },
  directory: {
    margin: 0,
    fontSize: "12px",
    color: "#888",
    fontFamily: "var(--vscode-editor-font-family, monospace)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  meta: {
    margin: 0,
    fontSize: "12px",
    color: "#888",
  },
  convertBtn: {
    marginTop: "4px",
    padding: "8px 12px",
    fontSize: "12px",
    fontWeight: 500,
    background: "#2d4a2d",
    border: "1px solid #3d6b3d",
    color: "#7dcc7d",
    borderRadius: "6px",
    cursor: "pointer",
    alignSelf: "flex-start",
  },
};

import type { AISummaryItem, ReconciliationDiffPayload } from "../types/rpc.js";

interface Props {
  payload: ReconciliationDiffPayload;
  isLoading?: boolean;
  error?: string | null;
  onStartReconciliation: () => void;
  onDismiss: () => void;
  onRetryGenerateSummary?: (reconciliationEventId: string) => void;
}

type LineKind = "removed" | "added" | "same";

interface DiffLine {
  kind: LineKind;
  oldLine: string;
  newLine: string;
}

function computeLineDiff(oldMarkdown: string, newMarkdown: string): DiffLine[] {
  const oldLines = oldMarkdown.split("\n");
  const newLines = newMarkdown.split("\n");
  const result: DiffLine[] = [];
  const n = oldLines.length;
  const m = newLines.length;
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    const oldLine = i < n ? oldLines[i]! : "";
    const newLine = j < m ? newLines[j]! : "";
    if (i < n && j < m && oldLine === newLine) {
      result.push({ kind: "same", oldLine, newLine });
      i++;
      j++;
    } else if (i < n && j < m && i + 1 < n && oldLines[i + 1] === newLine) {
      result.push({ kind: "removed", oldLine, newLine: "" });
      i++;
    } else if (i < n && j < m && j + 1 < m && oldLine === newLines[j + 1]) {
      result.push({ kind: "added", oldLine: "", newLine });
      j++;
    } else if (i < n && j >= m) {
      result.push({ kind: "removed", oldLine, newLine: "" });
      i++;
    } else if (j < m) {
      result.push({ kind: "added", oldLine: "", newLine });
      j++;
    } else {
      result.push({ kind: "removed", oldLine, newLine: "" });
      i++;
    }
  }
  return result;
}

function getImpactBadgeStyle(impact: "high" | "medium" | "low"): React.CSSProperties {
  switch (impact) {
    case "high":
      return { backgroundColor: "#3a1a1a", color: "#ff7777", borderColor: "#6a2a2a" };
    case "medium":
      return { backgroundColor: "#2a2a0a", color: "#ccaa44", borderColor: "#5a4a0a" };
    case "low":
      return { backgroundColor: "#1a2a1a", color: "#7dcc7d", borderColor: "#3a5a3a" };
    default:
      return { backgroundColor: "#2a2a2a", color: "#888", borderColor: "#4a4a4a" };
  }
}

function getImpactLabel(impact: string): string {
  switch (impact) {
    case "high": return "HIGH";
    case "medium": return "MED";
    case "low": return "LOW";
    default: return impact.toUpperCase();
  }
}

export function ReconciliationDiffPanel({
  payload,
  isLoading = false,
  error = null,
  onStartReconciliation,
  onDismiss,
  onRetryGenerateSummary,
}: Props) {
  const diffLines = computeLineDiff(payload.oldMarkdown, payload.newMarkdown);

  return (
    <div style={styles.root}>
      <header style={styles.header}>
        <h2 style={styles.title}>
          Handoff Diff — {payload.oldVersion} → {payload.newVersion}
        </h2>
        <p style={styles.subtitle}>Feature / timestamp placeholder</p>
      </header>

      {error && (
        <div style={styles.errorBanner}>
          <span style={styles.errorText}>{error}</span>
        </div>
      )}

      <section style={styles.section}>
        <div style={styles.sectionLabel}>✨ AI CHANGE SUMMARY</div>
        {payload.aiSummary && payload.aiSummary.length > 0 ? (
          <div style={styles.summaryCard}>
            {payload.aiSummary.map((item: AISummaryItem, idx: number) => (
              <div key={idx} style={styles.summaryItem}>
                <span
                  style={{
                    ...styles.impactBadge,
                    ...getImpactBadgeStyle(item.impact),
                  }}
                >
                  [{getImpactLabel(item.impact)}]
                </span>
                <span style={styles.summaryDesc}>{item.description}</span>
              </div>
            ))}
          </div>
        ) : isLoading ? (
          <div style={styles.loadingRow}>
            <span style={styles.loadingText}>Generating summary…</span>
          </div>
        ) : onRetryGenerateSummary ? (
          <button
            style={styles.generateSummaryBtn}
            onClick={() => onRetryGenerateSummary(payload.reconciliationEventId)}
          >
            Generate Summary
          </button>
        ) : null}
      </section>

      <section style={styles.diffSection}>
        <div style={styles.diffHeader}>
          <span style={styles.diffHeaderLeft}>{payload.oldVersion} (previous)</span>
          <span style={styles.diffHeaderRight}>{payload.newVersion} (new)</span>
        </div>
        <div style={styles.diffColumns}>
          <div style={styles.diffCol}>
            {diffLines.map((line, i) => (
              <div
                key={`old-${i}`}
                style={{
                  ...styles.diffLine,
                  ...(line.kind === "removed" ? styles.diffLineRemoved : line.kind === "same" ? styles.diffLineSame : styles.diffLineBlank),
                }}
              >
                {line.oldLine || "\u00a0"}
              </div>
            ))}
          </div>
          <div style={styles.diffCol}>
            {diffLines.map((line, i) => (
              <div
                key={`new-${i}`}
                style={{
                  ...styles.diffLine,
                  ...(line.kind === "added" ? styles.diffLineAdded : line.kind === "same" ? styles.diffLineSame : styles.diffLineBlank),
                }}
              >
                {line.newLine || "\u00a0"}
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer style={styles.footer}>
        <button style={styles.btnReconcile} onClick={onStartReconciliation}>
          Start Reconciliation
        </button>
        <button style={styles.btnDismiss} onClick={onDismiss}>
          Dismiss
        </button>
      </footer>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    display: "flex",
    flexDirection: "column",
    height: "100%",
    backgroundColor: "#1e1e1e",
    overflow: "hidden",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    color: "#e0e0e0",
  },
  header: {
    padding: "16px 20px",
    borderBottom: "1px solid #2a2a2a",
    backgroundColor: "#161616",
    flexShrink: 0,
  },
  title: {
    margin: 0,
    fontSize: "14px",
    fontWeight: 600,
    color: "#e0e0e0",
  },
  subtitle: {
    margin: "4px 0 0",
    fontSize: "11px",
    color: "#666",
  },
  errorBanner: {
    padding: "8px 20px",
    backgroundColor: "rgba(224, 160, 64, 0.15)",
    borderBottom: "1px solid rgba(224, 160, 64, 0.4)",
    flexShrink: 0,
  },
  errorText: {
    fontSize: "12px",
    color: "#e0a040",
  },
  section: {
    padding: "12px 20px",
    backgroundColor: "#1a2a3a",
    borderBottom: "1px solid #2a2a2a",
    flexShrink: 0,
  },
  sectionLabel: {
    fontSize: "10px",
    fontWeight: 700,
    letterSpacing: "0.08em",
    color: "#4a9eff",
    marginBottom: "8px",
  },
  summaryCard: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
  },
  summaryItem: {
    display: "flex",
    alignItems: "flex-start",
    gap: "8px",
    fontSize: "12px",
  },
  impactBadge: {
    padding: "2px 6px",
    borderRadius: "4px",
    border: "1px solid",
    fontSize: "10px",
    fontWeight: 600,
    flexShrink: 0,
  },
  summaryDesc: {
    color: "#ccc",
    lineHeight: 1.4,
  },
  loadingRow: {
    padding: "8px 0",
  },
  loadingText: {
    fontSize: "12px",
    color: "#888",
  },
  generateSummaryBtn: {
    padding: "6px 12px",
    backgroundColor: "#2a3a5a",
    border: "1px solid #4a9eff",
    borderRadius: "6px",
    color: "#4a9eff",
    fontSize: "12px",
    fontWeight: 500,
    cursor: "pointer",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
  },
  diffSection: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    minHeight: 0,
    backgroundColor: "#1a1a1a",
  },
  diffHeader: {
    display: "flex",
    padding: "8px 16px",
    backgroundColor: "#161616",
    borderBottom: "1px solid #2a2a2a",
    fontSize: "11px",
    fontWeight: 600,
    color: "#888",
  },
  diffHeaderLeft: {
    flex: 1,
  },
  diffHeaderRight: {
    flex: 1,
  },
  diffColumns: {
    flex: 1,
    display: "flex",
    overflow: "auto",
    minHeight: 0,
  },
  diffCol: {
    flex: 1,
    overflow: "auto",
    fontFamily: "monospace",
    fontSize: "11px",
  },
  diffLine: {
    padding: "2px 12px",
    whiteSpace: "pre",
    wordBreak: "break-all",
  },
  diffLineSame: {
    color: "#555",
    backgroundColor: "transparent",
  },
  diffLineRemoved: {
    color: "#cc7777",
    backgroundColor: "#2a1a1a",
  },
  diffLineAdded: {
    color: "#7dcc7d",
    backgroundColor: "#1a2a1a",
  },
  diffLineBlank: {
    color: "#333",
    backgroundColor: "transparent",
  },
  footer: {
    display: "flex",
    gap: "12px",
    padding: "12px 20px",
    borderTop: "1px solid #2a2a2a",
    backgroundColor: "#161616",
    flexShrink: 0,
  },
  btnReconcile: {
    padding: "8px 16px",
    backgroundColor: "#1a3a1a",
    border: "1px solid #3a6a3a",
    borderRadius: "6px",
    color: "#7dcc7d",
    fontSize: "12px",
    fontWeight: 500,
    cursor: "pointer",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
  },
  btnDismiss: {
    padding: "8px 16px",
    backgroundColor: "#2a2a2a",
    border: "1px solid #4a4a4a",
    borderRadius: "6px",
    color: "#888",
    fontSize: "12px",
    cursor: "pointer",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
  },
};

import type { HandoffPackageSummary } from "../types/rpc.js";

interface Props {
  packages: HandoffPackageSummary[];
  activatingId: string | null;
  failedActivations: Record<string, string>;
  onActivate: (id: string) => void;
}

function toTitleCase(slug: string): string {
  return slug
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function formatDate(isoString: string): string {
  try {
    return new Date(isoString).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return isoString;
  }
}

export function HandoffQueue({ packages, activatingId, failedActivations, onActivate }: Props) {
  if (packages.length === 0) return null;

  return (
    <div style={styles.root}>
      <p style={styles.sectionLabel}>Queued Handoffs</p>
      <div style={styles.list}>
        {packages.map((pkg) => {
          const isActivating = activatingId === pkg.id;
          const errorMsg = failedActivations[pkg.id];
          const featureDisplay = toTitleCase(pkg.featureSlug);
          const statusColor = pkg.status === "active" ? "#4caf88" : "#7C6AF7";

          return (
            <div key={pkg.id} style={styles.card}>
              <div style={styles.cardHeader}>
                <div style={styles.cardMeta}>
                  <span style={styles.featureName}>{featureDisplay}</span>
                  <div style={styles.badges}>
                    <span style={styles.versionBadge}>{pkg.prdVersion}</span>
                    <span style={styles.sequenceBadge}>H{pkg.handoffVersion}</span>
                    <span style={{ ...styles.statusBadge, backgroundColor: statusColor }}>
                      {pkg.status.charAt(0).toUpperCase() + pkg.status.slice(1)}
                    </span>
                  </div>
                </div>
                <span style={styles.createdDate}>{formatDate(pkg.createdAt)}</span>
              </div>

              <div style={styles.cardFooter}>
                <button
                  style={isActivating ? { ...styles.activateBtn, ...styles.activateBtnDisabled } : styles.activateBtn}
                  disabled={isActivating}
                  onClick={() => {
                    if (!isActivating) onActivate(pkg.id);
                  }}
                >
                  {isActivating ? (
                    <span style={styles.spinnerRow}>
                      <span style={styles.spinner} />
                      Activating…
                    </span>
                  ) : (
                    "Activate"
                  )}
                </button>
              </div>

              {errorMsg && (
                <div style={styles.errorRow}>
                  <span style={styles.errorText}>{errorMsg}</span>
                  <button
                    style={styles.retryBtn}
                    onClick={() => onActivate(pkg.id)}
                  >
                    Retry
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    width: "100%",
    maxWidth: "560px",
  },
  sectionLabel: {
    margin: "0 0 12px 0",
    fontSize: "11px",
    fontWeight: 600,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: "#666",
  },
  list: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  card: {
    backgroundColor: "#2a2a2a",
    border: "1px solid #3a3a3a",
    borderRadius: "8px",
    padding: "14px 16px",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  cardHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: "12px",
  },
  cardMeta: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
  },
  featureName: {
    fontSize: "14px",
    fontWeight: 600,
    color: "#e0e0e0",
  },
  badges: {
    display: "flex",
    gap: "6px",
    flexWrap: "wrap",
  },
  versionBadge: {
    fontSize: "11px",
    fontWeight: 500,
    color: "#aaa",
    backgroundColor: "#333",
    borderRadius: "4px",
    padding: "2px 6px",
  },
  sequenceBadge: {
    fontSize: "11px",
    fontWeight: 500,
    color: "#aaa",
    backgroundColor: "#333",
    borderRadius: "4px",
    padding: "2px 6px",
  },
  statusBadge: {
    fontSize: "11px",
    fontWeight: 600,
    color: "#fff",
    borderRadius: "4px",
    padding: "2px 7px",
  },
  createdDate: {
    fontSize: "11px",
    color: "#555",
    whiteSpace: "nowrap",
    flexShrink: 0,
  },
  cardFooter: {
    display: "flex",
    justifyContent: "flex-end",
  },
  activateBtn: {
    padding: "6px 18px",
    backgroundColor: "#7C6AF7",
    color: "#ffffff",
    border: "none",
    borderRadius: "5px",
    cursor: "pointer",
    fontSize: "12px",
    fontWeight: 600,
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
  },
  activateBtnDisabled: {
    opacity: 0.6,
    cursor: "not-allowed",
  },
  spinnerRow: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
  },
  spinner: {
    width: "10px",
    height: "10px",
    borderRadius: "50%",
    border: "2px solid rgba(255,255,255,0.3)",
    borderTopColor: "#fff",
    display: "inline-block",
    animation: "cv-spin 0.7s linear infinite",
  },
  errorRow: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexWrap: "wrap",
  },
  errorText: {
    fontSize: "12px",
    color: "#e07070",
    flex: 1,
    lineHeight: "1.4",
  },
  retryBtn: {
    padding: "4px 12px",
    backgroundColor: "transparent",
    color: "#e07070",
    border: "1px solid #e07070",
    borderRadius: "4px",
    cursor: "pointer",
    fontSize: "11px",
    fontWeight: 600,
    flexShrink: 0,
  },
};

import { useState } from "react";
import type { EditBlockWithTier, ConsentTier, PolicyProfile } from "../types/rpc.js";

interface TaskResultPanelProps {
  taskId: string;
  taskTitle?: string;
  summary: string;
  editBlocks: EditBlockWithTier[];
  tierResolution: ConsentTier;
  policyProfile: PolicyProfile;
  onApprove: (taskId: string, editBlocks: EditBlockWithTier[]) => void;
  onRequestChanges: (taskId: string, feedback: string) => void;
  onEscalateTier?: (blockId: string, newTier: ConsentTier) => void;
}

const TIER_BADGE: Record<ConsentTier, string> = {
  green: "🟢",
  yellow: "🟡",
  red: "🔴",
};

function getApproveButtonLabel(profile: PolicyProfile, tierResolution: ConsentTier, allGreen: boolean): string {
  if (profile === "relaxed" && allGreen) return "Auto-Apply";
  if (profile === "relaxed" && tierResolution === "yellow") return "One-Click Approve";
  if (profile === "strict") return "Approve Task (Reviewed)";
  return "Approve Task";
}

export function TaskResultPanel({
  taskId,
  taskTitle,
  summary,
  editBlocks,
  tierResolution,
  policyProfile,
  onApprove,
  onRequestChanges,
  onEscalateTier,
}: TaskResultPanelProps) {
  const [expandedBlockId, setExpandedBlockId] = useState<string | null>(null);
  const [requestChangesOpen, setRequestChangesOpen] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [escalatedTiers, setEscalatedTiers] = useState<Record<string, ConsentTier>>({});

  const displayTier = (block: EditBlockWithTier): ConsentTier => escalatedTiers[block.id] ?? block.tier;
  const allGreen = editBlocks.length > 0 && editBlocks.every((b) => (escalatedTiers[b.id] ?? b.tier) === "green");
  const greenBlocks = editBlocks.filter((b) => (escalatedTiers[b.id] ?? b.tier) === "green");
  const reviewBlocks = editBlocks.filter((b) => {
    const tier = displayTier(b);
    const decision = b.consentDecision;
    if (escalatedTiers[b.id] != null) {
      const escalatedDecision = { ...decision, tier };
      return escalatedDecision.requiresExplicitReview || !escalatedDecision.autoApply;
    }
    return decision.requiresExplicitReview || !decision.autoApply;
  });
  const batchedGreenBlocks = editBlocks.filter((b) => {
    const tier = displayTier(b);
    const decision = b.consentDecision;
    if (tier !== "green") return false;
    if (escalatedTiers[b.id] != null) return false;
    return decision.batchInPanel && !decision.requiresExplicitReview;
  });
  const autoApplyGreenBlocks = editBlocks.filter((b) => {
    const tier = displayTier(b);
    const decision = b.consentDecision;
    if (tier !== "green") return false;
    if (escalatedTiers[b.id] != null) return false;
    return decision.autoApply && !decision.requiresExplicitReview;
  });

  const handleEscalate = (blockId: string, current: ConsentTier) => {
    const next: ConsentTier = current === "green" ? "yellow" : "red";
    setEscalatedTiers((prev) => ({ ...prev, [blockId]: next }));
    onEscalateTier?.(blockId, next);
  };

  const handleRequestChanges = () => {
    if (feedback.trim()) {
      onRequestChanges(taskId, feedback.trim());
      setFeedback("");
      setRequestChangesOpen(false);
    }
  };

  const approveLabel = getApproveButtonLabel(policyProfile, tierResolution, allGreen);

  return (
    <div style={styles.panel}>
      <div style={styles.header}>
        <span style={styles.title}>Task Complete: {taskTitle ?? taskId.slice(0, 8)}</span>
        <span style={styles.tierBadge} title={`Highest tier: ${tierResolution}`}>
          {TIER_BADGE[tierResolution]}
        </span>
      </div>

      <div style={styles.section}>
        <div style={styles.sectionLabel}>Summary</div>
        <p style={styles.summary}>{summary}</p>
      </div>

      <div style={styles.section}>
        <div style={styles.sectionLabel}>Changed Files</div>

        {policyProfile === "relaxed" && autoApplyGreenBlocks.length > 0 && (
          <div style={styles.autoSection}>
            <details style={styles.details}>
              <summary style={styles.detailsSummary}>Auto-applied changes ({autoApplyGreenBlocks.length})</summary>
              {autoApplyGreenBlocks.map((block) => (
                <div key={block.id} style={styles.fileRow}>
                  <span style={styles.fileTier}>{TIER_BADGE[displayTier(block)]}</span>
                  <span style={styles.filePath}>{block.files[0] ?? block.id}</span>
                </div>
              ))}
            </details>
          </div>
        )}
        {policyProfile === "balanced" && batchedGreenBlocks.length > 0 && (
          <div style={styles.autoSection}>
            <details style={styles.details} open>
              <summary style={styles.detailsSummary}>Batched green changes ({batchedGreenBlocks.length})</summary>
              {batchedGreenBlocks.map((block) => (
                <div key={block.id} style={styles.fileRow}>
                  <span style={styles.fileTier}>{TIER_BADGE[displayTier(block)]}</span>
                  <span style={styles.filePath}>{block.files[0] ?? block.id}</span>
                </div>
              ))}
            </details>
          </div>
        )}

        {reviewBlocks.map((block) => {
          const tier = displayTier(block);
          const isExpanded = expandedBlockId === block.id;
          const canEscalate = tier !== "red" && onEscalateTier;

          return (
            <div key={block.id} style={styles.fileCard}>
              <button
                type="button"
                style={styles.fileRow}
                onClick={() => setExpandedBlockId(isExpanded ? null : block.id)}
              >
                <span style={styles.fileTier}>{TIER_BADGE[tier]}</span>
                <span style={styles.filePath}>{block.files[0] ?? block.id}</span>
                <span style={styles.expandIcon}>{isExpanded ? "▲" : "▼"}</span>
              </button>
              {isExpanded && (
                <>
                  <pre style={styles.diffBlock}>
                    {block.content != null && block.content !== "" ? (
                      block.content.split("\n").map((line, i) => {
                        const isAdd = line.startsWith("+") && !line.startsWith("+++");
                        const isRem = line.startsWith("-") && !line.startsWith("---");
                        return (
                          <div
                            key={i}
                            style={{
                              ...styles.diffLine,
                              ...(isAdd ? styles.diffAdd : {}),
                              ...(isRem ? styles.diffRem : {}),
                            }}
                          >
                            {line}
                          </div>
                        );
                      })
                    ) : (
                      <span style={styles.diffPlaceholder}>{block.description || "(no content)"}</span>
                    )}
                  </pre>
                  {tier === "red" && (
                    <div style={styles.rationaleHint}>Review required — red tier</div>
                  )}
                  {canEscalate && (
                    <button
                      type="button"
                      style={styles.escalateBtn}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleEscalate(block.id, tier);
                      }}
                    >
                      Escalate to {tier === "green" ? "🟡" : "🔴"}
                    </button>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>

      <div style={styles.actions}>
        <button
          type="button"
          style={styles.approveBtn}
          onClick={() => {
            const blocksWithEscalation = editBlocks.map((b) => {
              const escalated = escalatedTiers[b.id];
              if (escalated == null) return b;
              return { ...b, tier: escalated, consentDecision: { ...b.consentDecision, tier: escalated } };
            });
            onApprove(taskId, blocksWithEscalation);
          }}
        >
          {approveLabel}
        </button>
        {requestChangesOpen ? (
          <div style={styles.requestChangesInline}>
            <textarea
              style={styles.feedbackTextarea}
              placeholder="Describe the changes you want..."
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              rows={3}
            />
            <div style={styles.requestChangesActions}>
              <button type="button" style={styles.submitFeedbackBtn} onClick={handleRequestChanges}>
                Send feedback
              </button>
              <button type="button" style={styles.cancelBtn} onClick={() => { setRequestChangesOpen(false); setFeedback(""); }}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            style={styles.requestChangesBtn}
            onClick={() => setRequestChangesOpen(true)}
          >
            Request Changes
          </button>
        )}
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  panel: {
    padding: "20px",
    display: "flex",
    flexDirection: "column",
    gap: "16px",
    backgroundColor: "#252526",
    border: "1px solid #3a3a3a",
    borderRadius: "8px",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    color: "#e0e0e0",
    maxWidth: "100%",
  },
  header: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    flexWrap: "wrap",
  },
  title: {
    fontSize: "16px",
    fontWeight: 600,
    color: "#e0e0e0",
  },
  tierBadge: {
    fontSize: "18px",
  },
  section: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  sectionLabel: {
    fontSize: "12px",
    fontWeight: 600,
    color: "#888",
    textTransform: "uppercase",
    letterSpacing: "0.5px",
  },
  summary: {
    margin: 0,
    fontSize: "13px",
    lineHeight: 1.5,
    color: "#ccc",
  },
  autoSection: {
    marginBottom: "8px",
  },
  details: {
    fontSize: "13px",
  },
  detailsSummary: {
    cursor: "pointer",
    color: "#7dcc7d",
  },
  fileCard: {
    border: "1px solid #3a3a3a",
    borderRadius: "6px",
    overflow: "hidden",
    backgroundColor: "#1e1e1e",
  },
  fileRow: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "10px 12px",
    width: "100%",
    textAlign: "left",
    backgroundColor: "transparent",
    border: "none",
    color: "#e0e0e0",
    fontFamily: "inherit",
    fontSize: "13px",
    cursor: "pointer",
  },
  fileTier: {
    flexShrink: 0,
  },
  filePath: {
    flex: 1,
    fontFamily: "var(--vscode-editor-font-family, monospace)",
    fontSize: "12px",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  expandIcon: {
    fontSize: "10px",
    color: "#888",
  },
  diffBlock: {
    margin: 0,
    padding: "12px",
    fontSize: "12px",
    fontFamily: "var(--vscode-editor-font-family, monospace)",
    backgroundColor: "#1a1a1a",
    borderTop: "1px solid #3a3a3a",
    whiteSpace: "pre-wrap",
    wordBreak: "break-all",
    maxHeight: "300px",
    overflow: "auto",
  },
  diffLine: {
    padding: "0 4px",
  },
  diffAdd: {
    backgroundColor: "#7dcc7d22",
    color: "#7dcc7d",
  },
  diffRem: {
    backgroundColor: "#cc7d7d22",
    color: "#cc7d7d",
  },
  diffPlaceholder: {
    color: "#666",
  },
  rationaleHint: {
    padding: "8px 12px",
    fontSize: "12px",
    color: "#cc7d7d",
    borderTop: "1px solid #3a3a3a",
  },
  escalateBtn: {
    margin: "8px 12px 12px",
    padding: "6px 12px",
    fontSize: "12px",
    backgroundColor: "transparent",
    border: "1px solid #555",
    borderRadius: "4px",
    color: "#ccc",
    cursor: "pointer",
    fontFamily: "inherit",
  },
  actions: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "12px",
    marginTop: "8px",
  },
  approveBtn: {
    padding: "10px 20px",
    fontSize: "13px",
    fontWeight: 600,
    backgroundColor: "#5fba7d",
    color: "#fff",
    border: "none",
    borderRadius: "6px",
    cursor: "pointer",
    fontFamily: "inherit",
  },
  requestChangesBtn: {
    padding: "10px 20px",
    fontSize: "13px",
    backgroundColor: "transparent",
    color: "#ccc",
    border: "1px solid #555",
    borderRadius: "6px",
    cursor: "pointer",
    fontFamily: "inherit",
  },
  requestChangesInline: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    flex: 1,
    minWidth: "280px",
  },
  feedbackTextarea: {
    padding: "10px",
    fontSize: "13px",
    fontFamily: "inherit",
    backgroundColor: "#1e1e1e",
    border: "1px solid #3a3a3a",
    borderRadius: "6px",
    color: "#e0e0e0",
    resize: "vertical",
    minHeight: "60px",
  },
  requestChangesActions: {
    display: "flex",
    gap: "8px",
  },
  submitFeedbackBtn: {
    padding: "8px 16px",
    fontSize: "12px",
    backgroundColor: "#7C6AF7",
    color: "#fff",
    border: "none",
    borderRadius: "4px",
    cursor: "pointer",
    fontFamily: "inherit",
  },
  cancelBtn: {
    padding: "8px 16px",
    fontSize: "12px",
    backgroundColor: "transparent",
    color: "#888",
    border: "1px solid #555",
    borderRadius: "4px",
    cursor: "pointer",
    fontFamily: "inherit",
  },
};

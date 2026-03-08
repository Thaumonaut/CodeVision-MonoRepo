import { useState } from "react";
import type { ERDSummary, SpecSummary } from "../types/rpc.js";

interface Props {
  erds: ERDSummary[];
  specs: SpecSummary[];
  onApproveSpec: (specId: string) => void;
  onReturnToPlanning: (specId: string, reason: string) => void;
  onApproveErd: (erdId: string) => void;
  onRequestErdChanges: (erdId: string, reason: string) => void;
}

function firstLines(text: string, n: number): string {
  const lines = (text ?? "").trim().split("\n");
  return lines.slice(0, n).join("\n") + (lines.length > n ? "\n…" : "");
}

export function SpecReview({ erds, specs, onApproveSpec, onReturnToPlanning, onApproveErd, onRequestErdChanges }: Props) {
  const [returningId, setReturningId] = useState<string | null>(null);
  const [returnReasons, setReturnReasons] = useState<Record<string, string>>({});
  const [returningErdId, setReturningErdId] = useState<string | null>(null);
  const [erdReturnReasons, setErdReturnReasons] = useState<Record<string, string>>({});
  const [expandedBlocks, setExpandedBlocks] = useState<Record<string, boolean>>({});

  function handleReturnConfirm(specId: string) {
    const reason = returnReasons[specId]?.trim() ?? "";
    if (!reason) return;
    onReturnToPlanning(specId, reason);
    setReturningId(null);
    setReturnReasons(prev => {
      const next = { ...prev };
      delete next[specId];
      return next;
    });
  }

  function handleErdReturnConfirm(erdId: string) {
    const reason = erdReturnReasons[erdId]?.trim() ?? "";
    if (!reason) return;
    onRequestErdChanges(erdId, reason);
    setReturningErdId(null);
    setErdReturnReasons(prev => {
      const next = { ...prev };
      delete next[erdId];
      return next;
    });
  }

  function toggleBlock(key: string) {
    setExpandedBlocks(prev => ({ ...prev, [key]: !prev[key] }));
  }

  const approvedCount = specs.filter(s => s.status === "approved").length;

  return (
    <div style={styles.root}>
      {/* Header */}
      <div style={styles.header}>
        <h1 style={styles.heading}>Review Generated Specs</h1>
        <p style={styles.subheading}>
          {specs.length} spec{specs.length !== 1 ? "s" : ""} generated
          {approvedCount < specs.length ? " — Approve all to continue" : " — All approved ✓"}
        </p>
      </div>

      <div style={styles.content}>
        {/* ERD cards */}
        {erds.length > 0 && (
          <section style={styles.section}>
            <h2 style={styles.sectionLabel}>Entity Relationship Diagrams</h2>
            {erds.map(erd => {
              const erdApproved = erd.status === "approved";
              const isErdReturning = returningErdId === erd.erdId;
              return (
                <div
                  key={erd.erdId}
                  style={{
                    ...styles.erdCard,
                    borderColor: erdApproved ? "#3a6a3a" : "#3a3a3a",
                  }}
                >
                  <div style={styles.erdIdRow}>
                    <span style={styles.monoBadge}>@erd {erd.erdId.slice(0, 8)}…</span>
                    <span
                      style={{
                        ...styles.statusBadge,
                        color: erdApproved ? "#7dcc7d" : "#ccaa44",
                        background: erdApproved ? "#1a3a1a" : "#2a2a1a",
                      }}
                    >
                      {erdApproved ? "Approved" : "Needs Review"}
                    </span>
                  </div>
                  <p style={styles.erdTitle}>{erd.title}</p>
                  <p style={styles.monoPath}>{erd.filePath}</p>
                  {/* ERD DSL blocks */}
                  {erd.dslBlocks && (
                    <div style={styles.dslBlocks}>
                      {erd.dslBlocks.purpose != null && (
                        <div style={styles.dslBlock}>
                          <button
                            type="button"
                            style={styles.blockLabel}
                            onClick={() => toggleBlock(`erd-${erd.erdId}-purpose`)}
                          >
                            @purpose
                          </button>
                          <pre style={styles.blockContent}>
                            {expandedBlocks[`erd-${erd.erdId}-purpose`]
                              ? erd.dslBlocks.purpose
                              : firstLines(erd.dslBlocks.purpose, 2)}
                          </pre>
                        </div>
                      )}
                      {erd.dslBlocks.entities != null && (
                        <div style={styles.dslBlock}>
                          <button
                            type="button"
                            style={styles.blockLabel}
                            onClick={() => toggleBlock(`erd-${erd.erdId}-entities`)}
                          >
                            @entities
                          </button>
                          <pre style={styles.blockContent}>
                            {expandedBlocks[`erd-${erd.erdId}-entities`]
                              ? erd.dslBlocks.entities
                              : firstLines(erd.dslBlocks.entities, 2)}
                          </pre>
                        </div>
                      )}
                      {erd.dslBlocks.relationships != null && (
                        <div style={styles.dslBlock}>
                          <button
                            type="button"
                            style={styles.blockLabel}
                            onClick={() => toggleBlock(`erd-${erd.erdId}-relationships`)}
                          >
                            @relationships
                          </button>
                          <pre style={styles.blockContent}>
                            {expandedBlocks[`erd-${erd.erdId}-relationships`]
                              ? erd.dslBlocks.relationships
                              : firstLines(erd.dslBlocks.relationships, 2)}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                  {!erdApproved && (
                    <div style={styles.actionsRow}>
                      <button style={styles.approveBtn} onClick={() => onApproveErd(erd.erdId)}>
                        Approve ERD
                      </button>
                      <button
                        style={styles.returnBtn}
                        onClick={() => setReturningErdId(isErdReturning ? null : erd.erdId)}
                      >
                        Request Changes
                      </button>
                    </div>
                  )}
                  {erdApproved && <div style={styles.approvedConfirm}>✓ Approved</div>}
                  {isErdReturning && (
                    <div style={styles.returnBox}>
                      <textarea
                        value={erdReturnReasons[erd.erdId] ?? ""}
                        onChange={e =>
                          setErdReturnReasons(prev => ({ ...prev, [erd.erdId]: e.target.value }))
                        }
                        placeholder="Describe what needs revision…"
                        rows={3}
                        style={styles.returnTextarea}
                      />
                      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                        <button
                          style={styles.returnConfirmBtn}
                          disabled={!erdReturnReasons[erd.erdId]?.trim()}
                          onClick={() => handleErdReturnConfirm(erd.erdId)}
                        >
                          Confirm Return
                        </button>
                        <button style={styles.returnBtn} onClick={() => setReturningErdId(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        )}

        {/* Spec cards */}
        {specs.length > 0 && (
          <section style={styles.section}>
            <h2 style={styles.sectionLabel}>Specifications</h2>
            {specs.map(spec => {
              const isApproved = spec.status === "approved";
              const isReturning = returningId === spec.specId;

              return (
                <div
                  key={spec.specId}
                  style={{
                    ...styles.specCard,
                    borderColor: isApproved ? "#3a6a3a" : "#3a3a3a",
                  }}
                >
                  {/* Spec header row */}
                  <div style={styles.specHeaderRow}>
                    <span style={styles.specId}>@spec {spec.specId.slice(0, 8)}…</span>
                    <span style={styles.specTitle}>{spec.title}</span>
                    <span
                      style={{
                        ...styles.statusBadge,
                        color: isApproved ? "#7dcc7d" : "#ccaa44",
                        background: isApproved ? "#1a3a1a" : "#2a2a1a",
                      }}
                    >
                      {isApproved ? "Approved" : "Needs Review"}
                    </span>
                  </div>

                  {/* File path */}
                  <p style={styles.monoPath}>{spec.filePath}</p>

                  {/* Spec DSL blocks */}
                  {spec.dslBlocks && (
                    <div style={styles.dslBlocks}>
                      {spec.dslBlocks.intent != null && (
                        <div style={styles.dslBlock}>
                          <button
                            type="button"
                            style={styles.blockLabel}
                            onClick={() => toggleBlock(`spec-${spec.specId}-intent`)}
                          >
                            @intent
                          </button>
                          <pre style={styles.blockContent}>
                            {expandedBlocks[`spec-${spec.specId}-intent`]
                              ? spec.dslBlocks.intent
                              : firstLines(spec.dslBlocks.intent, 2)}
                          </pre>
                        </div>
                      )}
                      {spec.dslBlocks.constraints != null && (
                        <div style={styles.dslBlock}>
                          <button
                            type="button"
                            style={styles.blockLabel}
                            onClick={() => toggleBlock(`spec-${spec.specId}-constraints`)}
                          >
                            @constraints
                          </button>
                          <pre style={styles.blockContent}>
                            {expandedBlocks[`spec-${spec.specId}-constraints`]
                              ? spec.dslBlocks.constraints
                              : firstLines(spec.dslBlocks.constraints, 2)}
                          </pre>
                        </div>
                      )}
                      {spec.dslBlocks.tasks != null && (
                        <div style={styles.dslBlock}>
                          <button
                            type="button"
                            style={styles.blockLabel}
                            onClick={() => toggleBlock(`spec-${spec.specId}-tasks`)}
                          >
                            @tasks
                          </button>
                          <pre style={styles.blockContent}>
                            {expandedBlocks[`spec-${spec.specId}-tasks`]
                              ? spec.dslBlocks.tasks
                              : firstLines(spec.dslBlocks.tasks, 2)}
                          </pre>
                        </div>
                      )}
                      {spec.dslBlocks.acceptance != null && (
                        <div style={styles.dslBlock}>
                          <button
                            type="button"
                            style={styles.blockLabel}
                            onClick={() => toggleBlock(`spec-${spec.specId}-acceptance`)}
                          >
                            @acceptance
                          </button>
                          <pre style={styles.blockContent}>
                            {expandedBlocks[`spec-${spec.specId}-acceptance`]
                              ? spec.dslBlocks.acceptance
                              : firstLines(spec.dslBlocks.acceptance, 2)}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Actions */}
                  {!isApproved && (
                    <div style={styles.actionsRow}>
                      <button
                        style={styles.approveBtn}
                        onClick={() => onApproveSpec(spec.specId)}
                      >
                        Approve Spec
                      </button>
                      <button
                        style={styles.returnBtn}
                        onClick={() => setReturningId(isReturning ? null : spec.specId)}
                      >
                        Return to Planning
                      </button>
                    </div>
                  )}

                  {isApproved && (
                    <div style={styles.approvedConfirm}>✓ Approved</div>
                  )}

                  {/* Return reason textarea */}
                  {isReturning && (
                    <div style={styles.returnBox}>
                      <textarea
                        value={returnReasons[spec.specId] ?? ""}
                        onChange={e =>
                          setReturnReasons(prev => ({ ...prev, [spec.specId]: e.target.value }))
                        }
                        placeholder="Describe what needs revision…"
                        rows={3}
                        style={styles.returnTextarea}
                      />
                      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                        <button
                          style={styles.returnConfirmBtn}
                          disabled={!returnReasons[spec.specId]?.trim()}
                          onClick={() => handleReturnConfirm(spec.specId)}
                        >
                          Confirm Return
                        </button>
                        <button
                          style={styles.returnBtn}
                          onClick={() => setReturningId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        )}
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    display: "flex",
    flexDirection: "column",
    width: "100%",
    height: "100%",
    overflowY: "auto",
    backgroundColor: "#1e1e1e",
    color: "#e0e0e0",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
  },
  header: {
    padding: "28px 32px 16px",
    borderBottom: "1px solid #2a2a2a",
    flexShrink: 0,
  },
  heading: {
    margin: 0,
    fontSize: 18,
    fontWeight: 600,
    color: "#ffffff",
    marginBottom: 6,
  },
  subheading: {
    margin: 0,
    fontSize: 13,
    color: "#888",
  },
  content: {
    padding: "24px 32px",
    flex: 1,
    overflowY: "auto",
  },
  section: {
    marginBottom: 32,
  },
  sectionLabel: {
    margin: "0 0 12px",
    fontSize: 10,
    fontWeight: 600,
    letterSpacing: "0.1em",
    textTransform: "uppercase" as const,
    color: "#666",
  },
  erdCard: {
    background: "#2a2a2a",
    border: "1px solid #3a3a3a",
    borderRadius: 8,
    padding: "14px 16px",
    marginBottom: 10,
  },
  erdIdRow: {
    marginBottom: 6,
  },
  monoBadge: {
    fontFamily: "monospace",
    fontSize: 10,
    color: "#4a9eff",
    background: "#1a2a3a",
    padding: "2px 6px",
    borderRadius: 3,
  },
  erdTitle: {
    margin: "6px 0 4px",
    fontSize: 14,
    fontWeight: 600,
    color: "#ffffff",
  },
  monoPath: {
    margin: 0,
    fontFamily: "monospace",
    fontSize: 11,
    color: "#666",
  },
  specCard: {
    background: "#2a2a2a",
    border: "1px solid #3a3a3a",
    borderRadius: 8,
    padding: "20px",
    marginBottom: 14,
  },
  specHeaderRow: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap" as const,
    marginBottom: 8,
  },
  specId: {
    fontFamily: "monospace",
    fontSize: 10,
    color: "#4a9eff",
  },
  specTitle: {
    fontSize: 14,
    fontWeight: 600,
    color: "#ffffff",
    flex: 1,
  },
  statusBadge: {
    fontSize: 11,
    fontWeight: 500,
    padding: "2px 8px",
    borderRadius: 4,
  },
  actionsRow: {
    display: "flex",
    gap: 8,
    marginTop: 14,
  },
  approveBtn: {
    background: "#1a3a1a",
    border: "1px solid #3a6a3a",
    color: "#7dcc7d",
    borderRadius: 6,
    padding: "6px 14px",
    fontSize: 12,
    cursor: "pointer",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
  },
  returnBtn: {
    background: "#2a2a2a",
    border: "1px solid #4a4a4a",
    color: "#888",
    borderRadius: 6,
    padding: "6px 14px",
    fontSize: 12,
    cursor: "pointer",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
  },
  approvedConfirm: {
    marginTop: 12,
    fontSize: 12,
    color: "#7dcc7d",
    fontWeight: 500,
  },
  returnBox: {
    marginTop: 12,
    padding: "12px",
    background: "#1a1a1a",
    border: "1px solid #3a3a3a",
    borderRadius: 6,
  },
  returnTextarea: {
    width: "100%",
    background: "#222",
    border: "1px solid #3a3a3a",
    borderRadius: 4,
    color: "#e0e0e0",
    fontSize: 12,
    padding: "8px",
    resize: "none" as const,
    outline: "none",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    boxSizing: "border-box" as const,
  },
  returnConfirmBtn: {
    background: "#2a1a1a",
    border: "1px solid #6a3a3a",
    color: "#cc7d7d",
    borderRadius: 6,
    padding: "6px 14px",
    fontSize: 12,
    cursor: "pointer",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
  },
  dslBlocks: {
    marginTop: 12,
    display: "flex",
    flexDirection: "column" as const,
    gap: 8,
  },
  dslBlock: {
    display: "flex",
    flexDirection: "column" as const,
    gap: 4,
  },
  blockLabel: {
    fontFamily: "monospace",
    fontSize: 10,
    color: "#4a9eff",
    background: "none",
    border: "none",
    cursor: "pointer",
    padding: 0,
    textAlign: "left" as const,
  },
  blockContent: {
    margin: 0,
    padding: 8,
    background: "#222",
    borderRadius: 4,
    fontSize: 11,
    color: "#e0e0e0",
    whiteSpace: "pre-wrap" as const,
    wordBreak: "break-word" as const,
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
  },
};

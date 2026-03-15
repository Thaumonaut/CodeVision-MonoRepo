import { useEffect, useRef, useState } from "react";
import type { ChatMessage, ChecklistItem } from "../types/rpc.js";

interface Props {
  sessionId: string;
  handoffTitle: string;
  messages: ChatMessage[];
  checklistItems: ChecklistItem[];
  canGenerate: boolean;
  blockedReason?: string;
  requiresAcknowledgment: boolean;
  reconciliationPending?: { handoffId: string; reason: string; reconciliationEventId?: string } | null;
  showReconciliationWarning?: boolean;
  onViewDiff?: (reconciliationEventId: string) => void;
  onStartReconciliation?: () => void;
  onSendMessage: (text: string) => void;
  onGenerateArtifacts: (acknowledgedAssumptions?: string[]) => void;
}

export function PlanningSession({
  sessionId,
  handoffTitle,
  messages,
  checklistItems,
  canGenerate,
  blockedReason,
  requiresAcknowledgment,
  reconciliationPending,
  showReconciliationWarning,
  onViewDiff,
  onStartReconciliation,
  onSendMessage,
  onGenerateArtifacts,
}: Props) {
  const [inputText, setInputText] = useState("");
  const [showAcknowledge, setShowAcknowledge] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const hasReconciliationDiffAvailable =
    (reconciliationPending?.reconciliationEventId?.trim() ?? "") !== "";

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length]);

  function handleSend() {
    const trimmed = inputText.trim();
    if (!trimmed) return;
    onSendMessage(trimmed);
    setInputText("");
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  function handleGenerateClick() {
    if (reconciliationPending) return;
    if (canGenerate) {
      onGenerateArtifacts();
    } else if (requiresAcknowledgment) {
      setShowAcknowledge(true);
    }
  }

  return (
    <div style={styles.root}>
      {/* Header */}
      <div style={styles.header}>
        <span style={styles.title}>Planning Session</span>
        <div style={styles.personaTag}>Planner</div>
        <div style={styles.handoffSubtitle}>{handoffTitle}</div>
      </div>

      {/* Messages */}
      <div ref={scrollRef} style={styles.messagesArea}>
        {messages.length === 0 && (
          <p style={styles.emptyMsg}>Starting session…</p>
        )}
        {messages.map((msg, i) => (
          <div
            key={i}
            style={{
              ...styles.messageBubble,
              ...(msg.role === "user" ? styles.userBubble : styles.aiBubble),
            }}
          >
            {msg.content}
          </div>
        ))}
        {reconciliationPending && showReconciliationWarning && (
          <div style={warnStyles.warnCard}>
            <div style={warnStyles.warnTitle}>
              ⚠ New Handoff Version {reconciliationPending.reason ? `(${reconciliationPending.reason})` : ""}
            </div>
            <p style={warnStyles.warnText}>
              A new handoff version was sent. All remaining tasks are paused until you reconcile.
            </p>
            <div style={warnStyles.warnActions}>
              <button
                type="button"
                style={{
                  ...warnStyles.btnDiff,
                  ...(!hasReconciliationDiffAvailable ? { opacity: 0.4, cursor: "not-allowed" } : {}),
                }}
                disabled={!hasReconciliationDiffAvailable}
                title={
                  hasReconciliationDiffAvailable ? "View PRD diff" : "Diff unavailable until reconciliation event ID is present"
                }
                onClick={() => {
                  if (!hasReconciliationDiffAvailable) return;
                  onViewDiff?.(reconciliationPending.reconciliationEventId!);
                }}
              >
                View Diff
              </button>
              <button
                type="button"
                style={warnStyles.btnReconcile}
                onClick={() => onStartReconciliation?.()}
              >
                Start Reconciliation
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Readiness checklist */}
      {checklistItems.length > 0 && (
        <div style={styles.checklist}>
          <div style={styles.checklistLabel}>Readiness</div>
          {checklistItems.map(item => (
            <div key={item.id} style={styles.checklistItem}>
              <span style={{ color: item.complete ? "#7dcc7d" : "#888", marginRight: 4 }}>
                {item.complete ? "✓" : "✗"}
              </span>
              <span style={{ color: item.complete ? "#ccc" : "#888", fontSize: 11 }}>
                {item.label}
                {item.required && !item.complete && (
                  <span style={{ color: "#e87040", marginLeft: 4 }}>*</span>
                )}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Footer */}
      <div style={styles.footer}>
        <textarea
          value={inputText}
          onChange={e => setInputText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Reply to Planner… (Enter to send)"
          style={styles.chatInput}
          rows={2}
        />

        {showAcknowledge && !canGenerate && requiresAcknowledgment ? (
          <div style={styles.acknowledgeBox}>
            <p style={styles.acknowledgeText}>
              {blockedReason ?? "Checklist incomplete. Proceed anyway?"}
            </p>
            <div style={{ display: "flex", gap: 6 }}>
              <button
                style={{ ...styles.generateBtn, opacity: 1 }}
                onClick={() => {
                  setShowAcknowledge(false);
                  onGenerateArtifacts([]);
                }}
              >
                Proceed Anyway
              </button>
              <button
                style={styles.cancelBtn}
                onClick={() => setShowAcknowledge(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            style={{
              ...styles.generateBtn,
              opacity: reconciliationPending ? 0.35 : canGenerate ? 1 : requiresAcknowledgment ? 0.85 : 0.5,
              cursor: reconciliationPending ? "not-allowed" : canGenerate || requiresAcknowledgment ? "pointer" : "not-allowed",
            }}
            onClick={handleGenerateClick}
            disabled={!!reconciliationPending || (!canGenerate && !requiresAcknowledgment)}
            title={reconciliationPending ? "Reconcile first" : canGenerate ? "Generate ERD + Specs" : blockedReason}
          >
            Generate ERD + Specs
          </button>
        )}
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    display: "flex",
    flexDirection: "column",
    height: "100%",
    overflow: "hidden",
  },
  header: {
    padding: "16px 18px 10px",
    borderBottom: "1px solid #2a2a2a",
    flexShrink: 0,
  },
  title: {
    fontSize: 13,
    fontWeight: 600,
    color: "#ffffff",
    display: "block",
    marginBottom: 4,
  },
  personaTag: {
    display: "inline-block",
    fontSize: 10,
    color: "#4a9eff",
    backgroundColor: "#1a2a3a",
    borderRadius: 4,
    padding: "1px 6px",
    marginBottom: 4,
  },
  handoffSubtitle: {
    fontSize: 11,
    color: "#666",
  },
  messagesArea: {
    flex: 1,
    overflowY: "auto",
    padding: "16px",
    display: "flex",
    flexDirection: "column",
    gap: 12,
  },
  emptyMsg: {
    fontSize: 12,
    color: "#555",
    margin: 0,
  },
  messageBubble: {
    borderRadius: 8,
    padding: "10px 12px",
    fontSize: 13,
    lineHeight: "1.5",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  },
  aiBubble: {
    background: "#2a2a2a",
    color: "#ccc",
    alignSelf: "flex-start",
    maxWidth: "95%",
  },
  userBubble: {
    background: "#1a2a3a",
    color: "#aad4ff",
    alignSelf: "flex-end",
    maxWidth: "85%",
  },
  checklist: {
    borderTop: "1px solid #2a2a2a",
    backgroundColor: "#1a1a1a",
    padding: "12px 16px",
    flexShrink: 0,
  },
  checklistLabel: {
    fontSize: 10,
    fontWeight: 600,
    letterSpacing: "0.1em",
    textTransform: "uppercase" as const,
    color: "#666",
    marginBottom: 6,
  },
  checklistItem: {
    display: "flex",
    alignItems: "center",
    padding: "2px 0",
  },
  footer: {
    padding: "12px 16px",
    borderTop: "1px solid #2a2a2a",
    display: "flex",
    flexDirection: "column",
    gap: 8,
    flexShrink: 0,
  },
  chatInput: {
    width: "100%",
    background: "#222",
    border: "1px solid #3a3a3a",
    borderRadius: 6,
    color: "#e0e0e0",
    fontSize: 12,
    padding: "8px 10px",
    resize: "none" as const,
    outline: "none",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    boxSizing: "border-box" as const,
  },
  generateBtn: {
    background: "#1a2a1a",
    border: "1px solid #3a6a3a",
    color: "#7dcc7d",
    borderRadius: 6,
    padding: "7px 12px",
    fontSize: 12,
    fontWeight: 500,
    cursor: "pointer",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
  },
  cancelBtn: {
    background: "#2a2a2a",
    border: "1px solid #4a4a4a",
    color: "#888",
    borderRadius: 6,
    padding: "7px 12px",
    fontSize: 12,
    cursor: "pointer",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
  },
  acknowledgeBox: {
    background: "#1a1a1a",
    border: "1px solid #3a3a3a",
    borderRadius: 6,
    padding: "10px",
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },
  acknowledgeText: {
    margin: 0,
    fontSize: 11,
    color: "#e0a040",
    lineHeight: "1.5",
  },
};

const warnStyles: Record<string, React.CSSProperties> = {
  warnCard: {
    backgroundColor: "#2a1a0a",
    border: "1px solid #5a3a0a",
    borderRadius: 8,
    padding: "12px 16px",
    marginTop: 8,
  },
  warnTitle: {
    fontSize: 12,
    fontWeight: 600,
    color: "#ffbb55",
    marginBottom: 6,
  },
  warnText: {
    margin: "0 0 10px",
    fontSize: 11,
    color: "#ddaa66",
    lineHeight: 1.5,
  },
  warnActions: {
    display: "flex",
    gap: 8,
  },
  btnDiff: {
    padding: "6px 12px",
    backgroundColor: "#3a2a0a",
    border: "1px solid #5a4a0a",
    borderRadius: 6,
    color: "#ddaa66",
    fontSize: 11,
    fontWeight: 500,
    cursor: "pointer",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
  },
  btnReconcile: {
    padding: "6px 12px",
    backgroundColor: "#1a3a1a",
    border: "1px solid #3a6a3a",
    borderRadius: 6,
    color: "#7dcc7d",
    fontSize: 11,
    fontWeight: 500,
    cursor: "pointer",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
  },
};

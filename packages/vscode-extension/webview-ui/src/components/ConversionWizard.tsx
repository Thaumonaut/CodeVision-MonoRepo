import { useState } from "react";
import type { BaselineFeature } from "../types/rpc.js";

const MAX_FILES_PREVIEW = 8;

type PolicyOption = "strict" | "balanced" | "relaxed";

interface ConversionWizardProps {
  feature: BaselineFeature;
  onConfirm: (
    featureId: string,
    name: string,
    description: string,
    policyProfile: PolicyOption,
  ) => void;
  onCancel: () => void;
}

const POLICY_LABELS: Record<PolicyOption, string> = {
  strict: "Strict",
  balanced: "Balanced",
  relaxed: "Relaxed",
};

const POLICY_DESCRIPTIONS: Record<PolicyOption, string> = {
  strict: "Maximum guardrails: all edits require explicit review before apply.",
  balanced: "Recommended: important transitions require acknowledgment; routine edits can proceed.",
  relaxed: "Minimal friction: AI can apply most edits with minimal prompts.",
};

export function ConversionWizard({ feature, onConfirm, onCancel }: ConversionWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState(feature.name);
  const [description, setDescription] = useState("");
  const [policyProfile, setPolicyProfile] = useState<PolicyOption>("balanced");

  const previewFiles = feature.files.slice(0, MAX_FILES_PREVIEW);
  const remainingCount = Math.max(0, feature.files.length - MAX_FILES_PREVIEW);

  return (
    <div style={styles.root}>
      <div style={styles.card}>
        {step === 1 && (
          <>
            <h2 style={styles.title}>Confirm Scope</h2>
            <label style={styles.label}>Feature name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={styles.input}
            />
            <label style={styles.label}>Description (optional)</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              style={styles.textarea}
              rows={3}
            />
            <label style={styles.label}>Files in scope</label>
            <div style={styles.fileList}>
              {previewFiles.map((f) => (
                <div key={f} style={styles.fileItem}>
                  {f}
                </div>
              ))}
              {remainingCount > 0 && (
                <div style={styles.remaining}>
                  … and {remainingCount} more file{remainingCount !== 1 ? "s" : ""}
                </div>
              )}
            </div>
            <div style={styles.actions}>
              <button type="button" style={styles.primaryBtn} onClick={() => setStep(2)}>
                Next →
              </button>
            </div>
          </>
        )}
        {step === 2 && (
          <>
            <h2 style={styles.title}>Policy Profile</h2>
            <label style={styles.label}>Choose how CodeVision applies AI edits</label>
            <select
              value={policyProfile}
              onChange={(e) => setPolicyProfile(e.target.value as PolicyOption)}
              style={styles.select}
            >
              <option value="strict">Strict</option>
              <option value="balanced">Balanced</option>
              <option value="relaxed">Relaxed</option>
            </select>
            <p style={styles.policyDesc}>{POLICY_DESCRIPTIONS[policyProfile]}</p>
            <div style={styles.actions}>
              <button type="button" style={styles.secondaryBtn} onClick={() => setStep(1)}>
                ← Back
              </button>
              <button type="button" style={styles.primaryBtn} onClick={() => setStep(3)}>
                Next →
              </button>
            </div>
          </>
        )}
        {step === 3 && (
          <>
            <h2 style={styles.title}>Confirm</h2>
            <div style={styles.summary}>
              <p style={styles.summaryRow}>
                <span style={styles.summaryLabel}>Name:</span> {name}
              </p>
              <p style={styles.summaryRow}>
                <span style={styles.summaryLabel}>Policy:</span> {POLICY_LABELS[policyProfile]}
              </p>
              <p style={styles.summaryRow}>
                <span style={styles.summaryLabel}>Files:</span> {feature.files.length}
              </p>
            </div>
            <div style={styles.actions}>
              <button type="button" style={styles.secondaryBtn} onClick={() => setStep(2)}>
                ← Back
              </button>
              <button
                type="button"
                style={styles.convertBtn}
                onClick={() => onConfirm(feature.id, name, description, policyProfile)}
              >
                Convert Feature
              </button>
            </div>
            <button type="button" style={styles.cancelLink} onClick={onCancel}>
              Cancel
            </button>
          </>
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
    background: "#2a2a2a",
    border: "1px solid #3a3a3a",
    borderRadius: "10px",
    padding: "24px 28px",
    minWidth: "360px",
    maxWidth: "480px",
  },
  title: {
    margin: 0,
    marginBottom: "16px",
    fontSize: "18px",
    fontWeight: 600,
    color: "#ffffff",
  },
  label: {
    display: "block",
    fontSize: "12px",
    color: "#888",
    marginBottom: "6px",
  },
  input: {
    width: "100%",
    padding: "8px 12px",
    fontSize: "13px",
    backgroundColor: "#1e1e1e",
    border: "1px solid #3a3a3a",
    borderRadius: "6px",
    color: "#e0e0e0",
    marginBottom: "12px",
    boxSizing: "border-box",
  },
  textarea: {
    width: "100%",
    padding: "8px 12px",
    fontSize: "13px",
    backgroundColor: "#1e1e1e",
    border: "1px solid #3a3a3a",
    borderRadius: "6px",
    color: "#e0e0e0",
    marginBottom: "12px",
    resize: "vertical",
    boxSizing: "border-box",
  },
  fileList: {
    maxHeight: "120px",
    overflowY: "auto",
    backgroundColor: "#1e1e1e",
    border: "1px solid #3a3a3a",
    borderRadius: "6px",
    padding: "8px",
    marginBottom: "16px",
  },
  fileItem: {
    fontSize: "11px",
    fontFamily: "var(--vscode-editor-font-family, monospace)",
    color: "#aaa",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    padding: "2px 0",
  },
  remaining: {
    fontSize: "12px",
    color: "#666",
    padding: "4px 0",
  },
  select: {
    width: "100%",
    padding: "8px 12px",
    fontSize: "13px",
    backgroundColor: "#1e1e1e",
    border: "1px solid #3a3a3a",
    borderRadius: "6px",
    color: "#e0e0e0",
    marginBottom: "8px",
  },
  policyDesc: {
    margin: 0,
    fontSize: "12px",
    color: "#888",
    marginBottom: "16px",
  },
  actions: {
    display: "flex",
    gap: "12px",
    marginBottom: "12px",
  },
  primaryBtn: {
    padding: "8px 20px",
    fontSize: "13px",
    fontWeight: 600,
    background: "#7C6AF7",
    color: "#ffffff",
    border: "none",
    borderRadius: "6px",
    cursor: "pointer",
  },
  secondaryBtn: {
    padding: "8px 20px",
    fontSize: "13px",
    background: "transparent",
    color: "#aaa",
    border: "1px solid #444",
    borderRadius: "6px",
    cursor: "pointer",
  },
  convertBtn: {
    padding: "8px 20px",
    fontSize: "13px",
    fontWeight: 600,
    background: "#7C6AF7",
    color: "#ffffff",
    border: "none",
    borderRadius: "6px",
    cursor: "pointer",
  },
  cancelLink: {
    background: "none",
    border: "none",
    color: "#888",
    fontSize: "12px",
    cursor: "pointer",
    padding: 0,
    textDecoration: "underline",
  },
  summary: {
    backgroundColor: "#1e1e1e",
    border: "1px solid #3a3a3a",
    borderRadius: "6px",
    padding: "12px",
    marginBottom: "16px",
  },
  summaryRow: {
    margin: 0,
    fontSize: "13px",
    color: "#e0e0e0",
    marginBottom: "4px",
  },
  summaryLabel: {
    color: "#888",
    marginRight: "8px",
  },
};

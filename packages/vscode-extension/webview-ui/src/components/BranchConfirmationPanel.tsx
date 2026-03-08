import { useState } from "react";

interface Props {
  proposed: string;
  missingTokens: string[];
  enforcePattern: boolean;
  enforcementError?: string;
  onConfirm: (name: string) => void;
  onCancel: () => void;
  onSubmitTokenValues: (values: Record<string, string>) => void;
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    padding: "16px",
    backgroundColor: "#1e1e1e",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    color: "#e0e0e0",
    borderRadius: "8px",
    border: "1px solid #2a2a2a",
    maxWidth: "400px",
  },
  title: {
    margin: "0 0 12px",
    fontSize: "13px",
    fontWeight: 600,
    color: "#e0e0e0",
  },
  input: {
    width: "100%",
    boxSizing: "border-box" as const,
    padding: "8px 10px",
    fontSize: "12px",
    color: "#e0e0e0",
    backgroundColor: "#2a2a2a",
    border: "1px solid #3a3a3a",
    borderRadius: "4px",
    marginBottom: "8px",
  },
  label: {
    display: "block",
    marginBottom: "4px",
    fontSize: "11px",
    color: "#888",
  },
  errorBanner: {
    padding: "8px 12px",
    marginBottom: "12px",
    backgroundColor: "rgba(224, 100, 64, 0.12)",
    border: "1px solid rgba(224, 100, 64, 0.3)",
    borderRadius: "6px",
    fontSize: "11px",
    color: "#e06440",
    lineHeight: 1.4,
  },
  row: {
    display: "flex",
    gap: "8px",
    marginTop: "12px",
  },
  button: {
    padding: "6px 14px",
    fontSize: "12px",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    fontWeight: 600,
    borderRadius: "4px",
    border: "none",
    cursor: "pointer",
  },
  confirmBtn: {
    background: "#7C6AF7",
    color: "#fff",
  },
  cancelBtn: {
    background: "transparent",
    color: "#888",
    border: "1px solid #3a3a3a",
  },
};

export function BranchConfirmationPanel({
  proposed,
  missingTokens,
  enforcePattern,
  enforcementError,
  onConfirm,
  onCancel,
  onSubmitTokenValues,
}: Props) {
  const [editedName, setEditedName] = useState(proposed);
  const [tokenValues, setTokenValues] = useState<Record<string, string>>(
    missingTokens.reduce((acc, t) => ({ ...acc, [t]: "" }), {}),
  );

  const canSubmit = !(enforcePattern && !!enforcementError);

  function handleConfirm() {
    onConfirm(editedName);
  }

  function handleSubmitTokenValues() {
    onSubmitTokenValues(tokenValues);
  }

  return (
    <div style={styles.root}>
      <h3 style={styles.title}>Confirm branch name</h3>
      {enforcementError && (
        <div style={styles.errorBanner} role="alert">
          {enforcementError}
        </div>
      )}
      {missingTokens.map((token) => (
        <div key={token}>
          <label style={styles.label}>{token}</label>
          <input
            type="text"
            style={styles.input}
            value={tokenValues[token] ?? ""}
            onChange={(e) => setTokenValues((prev) => ({ ...prev, [token]: e.target.value }))}
            placeholder={`${token} value`}
          />
        </div>
      ))}
      <label style={styles.label}>Branch name</label>
      <input
        type="text"
        style={styles.input}
        value={editedName}
        onChange={(e) => setEditedName(e.target.value)}
      />
      <div style={styles.row}>
        {missingTokens.length > 0 && (
          <button
            style={{ ...styles.button, ...styles.cancelBtn }}
            onClick={handleSubmitTokenValues}
          >
            Submit token values
          </button>
        )}
        <button
          style={{ ...styles.button, ...styles.confirmBtn }}
          onClick={handleConfirm}
          disabled={!canSubmit}
        >
          Confirm
        </button>
        <button style={{ ...styles.button, ...styles.cancelBtn }} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

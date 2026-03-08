import { useEffect, useState } from "react";
import type {
  AiConfigUpdateMessage,
  AiConfigSavedMessage,
  GetAiConfigMessage,
  SaveAiConfigMessage,
} from "../types/rpc.js";
import { vscodeApi } from "../vscodeApi.js";

type Provider = "anthropic" | "openai" | "openrouter" | "ollama";

const PERSONA_LABELS: Record<string, string> = {
  planner: "Planner",
  implementer: "Implementer",
  reviewer: "Reviewer",
  git_steward: "Git Steward",
};

const MODEL_PLACEHOLDERS: Record<Provider, string> = {
  anthropic: "claude-3-5-sonnet-20241022",
  openai: "gpt-4o",
  openrouter: "anthropic/claude-3-5-sonnet",
  ollama: "llama3.2",
};

interface PersonaOverride {
  provider: string;
  model: string;
}

export function AIProviderSettings() {
  const [provider, setProvider] = useState<Provider>("openrouter");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [hasKey, setHasKey] = useState(false);
  const [personaOverrides, setPersonaOverrides] = useState<Record<string, PersonaOverride>>({});
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    vscodeApi.postMessage({
      type: "GET_AI_CONFIG",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    } satisfies GetAiConfigMessage);

    const handler = (event: MessageEvent) => {
      const msg = event.data as AiConfigUpdateMessage | AiConfigSavedMessage;
      if (msg.type === "AI_CONFIG_UPDATE") {
        setProvider((msg.provider as Provider) ?? "openrouter");
        setModel(msg.model ?? "");
        setBaseUrl(msg.baseUrl ?? "");
        setHasKey(msg.hasKey ?? false);
        setPersonaOverrides(msg.personaOverrides ?? {});
      } else if (msg.type === "AI_CONFIG_SAVED") {
        if (msg.success) {
          setApiKey("");
          setSaved(true);
          setSaveError(null);
          setTimeout(() => setSaved(false), 2000);
        } else {
          setSaveError(msg.error ?? "Unknown error");
        }
      }
    };

    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  function handleSave() {
    setSaveError(null);
    vscodeApi.postMessage({
      type: "SAVE_AI_CONFIG",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      provider,
      model,
      apiKey: apiKey || undefined,
      baseUrl: baseUrl || undefined,
      personaOverrides,
    } satisfies SaveAiConfigMessage);
  }

  function updatePersonaOverride(persona: string, field: "provider" | "model", value: string) {
    setPersonaOverrides(prev => ({
      ...prev,
      [persona]: {
        ...prev[persona] ?? { provider: "openrouter", model: "" },
        [field]: value,
      },
    }));
  }

  const showBaseUrl = provider === "openrouter" || provider === "ollama";

  return (
    <div style={s.root}>
      <p style={s.sectionTitle}>AI Provider</p>

      <div style={s.field}>
        <label style={s.label}>Provider</label>
        <select
          style={s.select}
          value={provider}
          onChange={e => setProvider(e.target.value as Provider)}
        >
          <option value="anthropic">Anthropic</option>
          <option value="openai">OpenAI</option>
          <option value="openrouter">OpenRouter</option>
          <option value="ollama">Ollama</option>
        </select>
      </div>

      <div style={s.field}>
        <label style={s.label}>Model</label>
        <input
          style={s.input}
          type="text"
          value={model}
          onChange={e => setModel(e.target.value)}
          placeholder={MODEL_PLACEHOLDERS[provider]}
        />
      </div>

      <div style={s.field}>
        <label style={s.label}>API Key</label>
        <input
          style={s.input}
          type="password"
          value={apiKey}
          onChange={e => setApiKey(e.target.value)}
          placeholder={hasKey ? "•••••• (saved)" : "Enter API key"}
        />
        {hasKey && (
          <p style={s.helperText}>A key is already saved. Leave blank to preserve it.</p>
        )}
      </div>

      {showBaseUrl && (
        <div style={s.field}>
          <label style={s.label}>Base URL</label>
          <input
            style={s.input}
            type="text"
            value={baseUrl}
            onChange={e => setBaseUrl(e.target.value)}
            placeholder={
              provider === "ollama"
                ? "http://localhost:11434"
                : "https://openrouter.ai/api/v1"
            }
          />
        </div>
      )}

      <details style={s.details}>
        <summary style={s.summary}>Per-persona overrides</summary>
        <div style={s.personaList}>
          {Object.entries(PERSONA_LABELS).map(([key, label]) => {
            const override = personaOverrides[key] ?? { provider: "", model: "" };
            return (
              <div key={key} style={s.personaRow}>
                <p style={s.personaLabel}>{label}</p>
                <div style={s.personaFields}>
                  <select
                    style={{ ...s.select, flex: 1 }}
                    value={override.provider}
                    onChange={e => updatePersonaOverride(key, "provider", e.target.value)}
                  >
                    <option value="">— inherit default —</option>
                    <option value="anthropic">Anthropic</option>
                    <option value="openai">OpenAI</option>
                    <option value="openrouter">OpenRouter</option>
                    <option value="ollama">Ollama</option>
                  </select>
                  <input
                    style={{ ...s.input, flex: 2 }}
                    type="text"
                    value={override.model}
                    onChange={e => updatePersonaOverride(key, "model", e.target.value)}
                    placeholder="model (inherit if blank)"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </details>

      {saveError && <p style={s.errorText}>{saveError}</p>}

      <button style={s.saveButton} onClick={handleSave} disabled={saved}>
        {saved ? "Saved!" : "Save"}
      </button>
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  root: {
    padding: "20px 24px",
    display: "flex",
    flexDirection: "column",
    gap: "16px",
    maxWidth: "480px",
    width: "100%",
  },
  sectionTitle: {
    margin: 0,
    fontSize: "11px",
    fontWeight: 600,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: "#7C6AF7",
  },
  field: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
  },
  label: {
    fontSize: "12px",
    color: "#aaa",
  },
  input: {
    backgroundColor: "#2a2a2a",
    border: "1px solid #3a3a3a",
    borderRadius: "6px",
    color: "#e0e0e0",
    fontSize: "13px",
    padding: "7px 10px",
    outline: "none",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
  },
  select: {
    backgroundColor: "#2a2a2a",
    border: "1px solid #3a3a3a",
    borderRadius: "6px",
    color: "#e0e0e0",
    fontSize: "13px",
    padding: "7px 10px",
    outline: "none",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
    cursor: "pointer",
  },
  helperText: {
    margin: 0,
    fontSize: "11px",
    color: "#666",
  },
  details: {
    borderTop: "1px solid #2a2a2a",
    paddingTop: "12px",
  },
  summary: {
    fontSize: "12px",
    color: "#999",
    cursor: "pointer",
    userSelect: "none",
  },
  personaList: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    marginTop: "12px",
  },
  personaRow: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
  },
  personaLabel: {
    margin: 0,
    fontSize: "12px",
    color: "#888",
  },
  personaFields: {
    display: "flex",
    gap: "8px",
  },
  saveButton: {
    alignSelf: "flex-start",
    padding: "8px 20px",
    backgroundColor: "#7C6AF7",
    color: "#ffffff",
    border: "none",
    borderRadius: "6px",
    cursor: "pointer",
    fontSize: "13px",
    fontWeight: 600,
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
  },
  errorText: {
    margin: 0,
    fontSize: "12px",
    color: "#e05c5c",
  },
};

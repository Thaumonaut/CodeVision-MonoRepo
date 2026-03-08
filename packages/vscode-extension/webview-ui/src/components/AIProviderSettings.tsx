import { useEffect, useRef, useState } from "react";
import type {
  AiConfigUpdateMessage,
  AiConfigSavedMessage,
  GetAiConfigMessage,
  SaveAiConfigMessage,
  GetOpenRouterModelsMessage,
  OpenRouterModelsUpdateMessage,
  OpenProviderKeyPageMessage,
  OpenRouterModel,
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
  openrouter: "anthropic/claude-sonnet-4-5",
  ollama: "llama3.2",
};

interface PersonaOverride {
  provider: string;
  model: string;
}

function ProviderHint({ provider }: { provider: Provider }) {
  function openKeyPage() {
    vscodeApi.postMessage({
      type: "OPEN_PROVIDER_KEY_PAGE",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      provider,
    } satisfies OpenProviderKeyPageMessage);
  }
  if (provider === "anthropic") {
    return (
      <p style={s.hintText}>
        API access requires a separate Anthropic account — claude.ai Pro/Max/Team subscriptions do not include API access. ~$3/MTok input, $15/MTok output (Sonnet).{" "}
        <button style={s.hintLink} onClick={openKeyPage} type="button">Get a key →</button>
      </p>
    );
  }
  if (provider === "openai") {
    return (
      <p style={s.hintText}>
        API access requires a separate OpenAI platform account — ChatGPT Plus does not include API access. ~$2.50/MTok input, $10/MTok output (GPT-4o).{" "}
        <button style={s.hintLink} onClick={openKeyPage} type="button">Get a key →</button>
      </p>
    );
  }
  if (provider === "openrouter") {
    return (
      <p style={s.hintText}>
        One API key routes to 200+ models including Claude, GPT-4, and more. Pay per model, per use.{" "}
        <button style={s.hintLink} onClick={openKeyPage} type="button">Get a key →</button>
      </p>
    );
  }
  if (provider === "ollama") {
    return (
      <p style={s.hintText}>
        Ollama runs locally — no API key needed. Ensure Ollama is running and the model is pulled. Default base URL: http://localhost:11434
      </p>
    );
  }
  return null;
}

function OpenRouterModelPicker({
  model,
  onModelChange,
}: {
  model: string;
  onModelChange: (id: string) => void;
}) {
  const [models, setModels] = useState<OpenRouterModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState(model);
  const latestRequestIdRef = useRef<string | null>(null);

  function fetchModels() {
    const requestId = crypto.randomUUID();
    latestRequestIdRef.current = requestId;
    setLoading(true);
    setError(null);
    vscodeApi.postMessage({
      type: "GET_OPENROUTER_MODELS",
      requestId,
      timestamp: Date.now(),
    } satisfies GetOpenRouterModelsMessage);
  }

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      const msg = event.data as OpenRouterModelsUpdateMessage;
      if (msg.type !== "OPENROUTER_MODELS_UPDATE") return;
      const isStale = latestRequestIdRef.current !== msg.requestId;
      if (isStale) return;
      if (msg.error) {
        setError(msg.error);
        setModels([]);
      } else {
        setModels(msg.models ?? []);
        setError(null);
      }
      setLoading(false);
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  useEffect(() => {
    fetchModels();
  }, []);

  const filtered = models.filter(
    (m) =>
      m.name.toLowerCase().includes(search.toLowerCase()) ||
      m.id.toLowerCase().includes(search.toLowerCase()),
  );

  if (loading) {
    return <p style={s.hintText}>Loading models…</p>;
  }
  if (error) {
    return (
      <div>
        <input
          style={s.input}
          type="text"
          value={search}
          onChange={(e) => {
            const v = e.target.value;
            setSearch(v);
            onModelChange(v);
          }}
          placeholder={MODEL_PLACEHOLDERS.openrouter}
        />
        <p style={{ ...s.hintText, color: "#e05c5c" }}>{error}</p>
        <button style={s.hintLink} type="button" onClick={fetchModels}>
          Retry
        </button>
      </div>
    );
  }
  return (
    <div>
      <input
        style={s.input}
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={MODEL_PLACEHOLDERS.openrouter}
      />
      {search && filtered.length > 0 && (
        <div style={s.modelList}>
          {filtered.slice(0, 50).map((m) => (
            <button
              key={m.id}
              style={s.modelItem}
              type="button"
              onClick={() => {
                onModelChange(m.id);
                setSearch(m.id);
              }}
            >
              <span style={{ fontWeight: 600, fontSize: "12px" }}>{m.name}</span>
              {" — "}
              <span style={{ fontSize: "11px", color: "#888" }}>
                {m.id} · {Math.round(m.context_length / 1000)}k ctx
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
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
      ...(apiKey ? { apiKey } : {}),
      ...(baseUrl ? { baseUrl } : {}),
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
          <option value="openrouter">OpenRouter (Recommended)</option>
          <option value="ollama">Ollama</option>
        </select>
      </div>

      <div style={s.field}>
        <label style={s.label}>Model</label>
        {provider === "openrouter" ? (
          <OpenRouterModelPicker model={model} onModelChange={setModel} />
        ) : (
          <input
            style={s.input}
            type="text"
            value={model}
            onChange={e => setModel(e.target.value)}
            placeholder={MODEL_PLACEHOLDERS[provider]}
          />
        )}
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

      <ProviderHint provider={provider} />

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
  hintText: {
    margin: 0,
    fontSize: "11px",
    color: "#888",
    lineHeight: "1.5",
  },
  hintLink: {
    background: "none",
    border: "none",
    color: "#7C6AF7",
    cursor: "pointer",
    fontSize: "11px",
    padding: 0,
    textDecoration: "underline",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
  },
  modelList: {
    border: "1px solid #3a3a3a",
    borderRadius: "6px",
    maxHeight: "200px",
    overflowY: "auto",
    backgroundColor: "#1e1e1e",
  },
  modelItem: {
    display: "block",
    width: "100%",
    textAlign: "left",
    background: "none",
    border: "none",
    borderBottom: "1px solid #2a2a2a",
    color: "#e0e0e0",
    cursor: "pointer",
    padding: "7px 10px",
    fontFamily: "var(--vscode-font-family, system-ui, sans-serif)",
  },
};

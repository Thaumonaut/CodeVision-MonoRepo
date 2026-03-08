"use client";

import { useState, useRef, useEffect } from "react";

interface OpenRouterModel {
  id: string;
  name: string;
  context_length: number;
}

interface ModelFieldProps {
  defaultProvider: string;
  defaultModel: string;
}

const PROVIDER_KEY_URLS: Record<string, string> = {
  anthropic: "https://console.anthropic.com/",
  openai: "https://platform.openai.com/api-keys",
  openrouter: "https://openrouter.ai/keys",
};

const MODEL_PLACEHOLDERS: Record<string, string> = {
  anthropic: "e.g. claude-3-5-sonnet-20241022",
  openai: "e.g. gpt-4o",
  openrouter: "e.g. anthropic/claude-3-5-sonnet",
  ollama: "e.g. llama3.2",
};

const PROVIDER_HINTS: Record<string, string> = {
  anthropic:
    "API access requires a separate Anthropic account — claude.ai Pro/Max/Team subscriptions do not include API access. ~$3/MTok input, $15/MTok output (Sonnet).",
  openai:
    "API access requires a separate OpenAI platform account — ChatGPT Plus does not include API access. ~$2.50/MTok input, $10/MTok output (GPT-4o).",
  openrouter:
    "One API key routes to 200+ models including Claude, GPT-4, and more. Pay per model, per use.",
  ollama:
    "Ollama runs locally — no API key needed. Ensure Ollama is running and the model is pulled.",
};

function ProviderHint({ provider }: { provider: string }) {
  const url = PROVIDER_KEY_URLS[provider];
  const hint = PROVIDER_HINTS[provider];
  if (!hint) return null;
  return (
    <p className="text-xs text-white/40 mt-1">
      {hint}
      {url && (
        <>
          {" "}
          <a href={url} target="_blank" rel="noopener noreferrer" className="underline hover:text-white/60">
            Get your API key
          </a>
        </>
      )}
    </p>
  );
}

export function ModelField({ defaultProvider, defaultModel }: ModelFieldProps) {
  const [provider, setProvider] = useState(defaultProvider);
  const [models, setModels] = useState<OpenRouterModel[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modelSearch, setModelSearch] = useState(defaultModel);
  const [selectedModel, setSelectedModel] = useState(defaultModel);
  const requestVersionRef = useRef(0);

  function fetchOpenRouterModels() {
    const version = ++requestVersionRef.current;
    setLoading(true);
    setError(null);
    const ac = new AbortController();
    const timeoutId = setTimeout(() => ac.abort(), 8_000);

    fetch("https://openrouter.ai/api/v1/models", { signal: ac.signal })
      .then((res) => {
        if (!res.ok) throw new Error(res.statusText);
        return res.json();
      })
      .then((body: { data?: Array<{ id: string; name?: string; context_length?: number }> }) => {
        const data = body.data ?? [];
        const list = data
          .map((m) => ({
            id: m.id,
            name: m.name ?? m.id,
            context_length: m.context_length ?? 0,
          }))
          .sort((a, b) => a.name.localeCompare(b.name))
          .slice(0, 500);
        if (requestVersionRef.current === version) {
          setModels(list);
          setLoading(false);
          setError(null);
        }
      })
      .catch((err) => {
        if (requestVersionRef.current === version) {
          setError(err instanceof Error ? err.message : "Failed to load models");
          setLoading(false);
        }
      })
      .finally(() => clearTimeout(timeoutId));
  }

  useEffect(() => {
    if (provider === "openrouter") {
      fetchOpenRouterModels();
    } else {
      setModels([]);
      setError(null);
      setLoading(false);
    }
  }, [provider]);

  function handleProviderChange(e: React.ChangeEvent<HTMLSelectElement>) {
    setProvider(e.target.value);
    setSelectedModel("");
    setModelSearch("");
  }

  function handleModelSelect(id: string) {
    setSelectedModel(id);
    setModelSearch(id);
  }

  const filtered = models.filter(
    (m) =>
      m.name.toLowerCase().includes(modelSearch.toLowerCase()) ||
      m.id.toLowerCase().includes(modelSearch.toLowerCase())
  );
  const showResults = provider === "openrouter" && !loading && !error && modelSearch.length > 0 && filtered.length > 0;
  const displayList = showResults ? filtered.slice(0, 50) : [];

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <label className="text-xs text-white/60">Provider</label>
        <select
          name="provider"
          value={provider}
          onChange={handleProviderChange}
          className="bg-white/5 border border-white/10 rounded-lg text-sm text-white px-3 py-2 outline-none focus:border-white/30"
        >
          <option value="anthropic">Anthropic</option>
          <option value="openai">OpenAI</option>
          <option value="openrouter">OpenRouter (Recommended)</option>
          <option value="ollama">Ollama</option>
        </select>
      </div>

      <input type="hidden" name="model" value={selectedModel} />

      <div className="flex flex-col gap-1.5">
        <label className="text-xs text-white/60">Model</label>
        {provider !== "openrouter" && (
          <input
            type="text"
            placeholder={MODEL_PLACEHOLDERS[provider] ?? "e.g. model-id"}
            value={modelSearch}
            onChange={(e) => {
              const v = e.target.value;
              setModelSearch(v);
              setSelectedModel(v);
            }}
            className="bg-white/5 border border-white/10 rounded-lg text-sm text-white px-3 py-2 outline-none focus:border-white/30 placeholder:text-white/20"
          />
        )}
        {provider === "openrouter" && loading && <p className="text-xs text-white/40">Loading models…</p>}
        {provider === "openrouter" && !loading && error && (
          <>
            <input
              type="text"
              placeholder={MODEL_PLACEHOLDERS.openrouter}
              value={modelSearch}
              onChange={(e) => {
                const v = e.target.value;
                setModelSearch(v);
                setSelectedModel(v);
              }}
              className="bg-white/5 border border-white/10 rounded-lg text-sm text-white px-3 py-2 outline-none focus:border-white/30 placeholder:text-white/20"
            />
            <p className="text-xs text-red-400">{error}</p>
            <button type="button" onClick={fetchOpenRouterModels} className="text-xs text-white/60 underline hover:text-white/80">
              Retry
            </button>
          </>
        )}
        {provider === "openrouter" && !loading && !error && (
          <>
            <input
              type="text"
              placeholder={MODEL_PLACEHOLDERS.openrouter}
              value={modelSearch}
              onChange={(e) => setModelSearch(e.target.value)}
              className="bg-white/5 border border-white/10 rounded-lg text-sm text-white px-3 py-2 outline-none focus:border-white/30 placeholder:text-white/20"
            />
            {displayList.length > 0 && (
              <div className="max-h-48 overflow-y-auto rounded-lg border border-white/10 bg-white/5 py-1">
                {displayList.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleModelSelect(m.id)}
                    className="w-full text-left px-3 py-2 text-sm text-white hover:bg-white/10 flex justify-between gap-2"
                  >
                    <span>{m.name}</span>
                    <span className="text-white/50 shrink-0">
                      {m.id} · {m.context_length.toLocaleString()} ctx
                    </span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <ProviderHint provider={provider} />
    </>
  );
}

import * as vscode from "vscode";
import { promises as fs } from "node:fs";
import * as path from "node:path";
import type { LLMProvider } from "./LLMProvider.js";
import { AnthropicAdapter } from "./AnthropicAdapter.js";
import { OpenAIAdapter } from "./OpenAIAdapter.js";
import { OpenRouterAdapter } from "./OpenRouterAdapter.js";
import { OllamaAdapter } from "./OllamaAdapter.js";
import type { SecretStorageService } from "../../host/SecretStorageService.js";
import type { AIPersona } from "../../types/engine.js";

interface ProviderConfig {
  provider: string;
  model: string;
  baseUrl?: string;
}

type PersonaConfigMap = Map<string, ProviderConfig>;

function parseYamlProviderConfig(content: string): PersonaConfigMap {
  const result: PersonaConfigMap = new Map();
  const lines = content.split("\n");
  let inProviders = false;
  let currentPersona: string | null = null;
  let currentConfig: Partial<ProviderConfig> = {};

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim() || line.trim().startsWith("#")) continue;

    const indent = line.length - line.trimStart().length;

    if (indent === 0) {
      if (line.trim() === "providers:") {
        inProviders = true;
      } else {
        inProviders = false;
      }
      continue;
    }

    if (!inProviders) continue;

    if (indent === 2) {
      // Save previous persona if we have one
      if (currentPersona && currentConfig.provider && currentConfig.model) {
        const cfg: ProviderConfig = { provider: currentConfig.provider, model: currentConfig.model };
        if (currentConfig.baseUrl) cfg.baseUrl = currentConfig.baseUrl;
        result.set(currentPersona, cfg);
      }
      currentPersona = line.trim().replace(/:$/, "");
      currentConfig = {};
      continue;
    }

    if (indent === 4 && currentPersona) {
      const [rawKey, ...valueParts] = line.trim().split(":");
      const key = rawKey.trim();
      const value = valueParts.join(":").trim();
      if (key === "provider") currentConfig.provider = value;
      else if (key === "model") currentConfig.model = value;
      else if (key === "base_url" || key === "baseUrl") currentConfig.baseUrl = value;
    }
  }

  // Save last persona
  if (currentPersona && currentConfig.provider && currentConfig.model) {
    const cfg: ProviderConfig = { provider: currentConfig.provider, model: currentConfig.model };
    if (currentConfig.baseUrl) cfg.baseUrl = currentConfig.baseUrl;
    result.set(currentPersona, cfg);
  }

  return result;
}

export class ProviderRouter {
  private readonly secretStorage: SecretStorageService;
  private cache = new Map<string, LLMProvider>();
  private configCache: PersonaConfigMap | null = null;
  private watcher: vscode.FileSystemWatcher | undefined;

  constructor(secretStorage: SecretStorageService) {
    this.secretStorage = secretStorage;
    this.watcher = vscode.workspace.createFileSystemWatcher("**/.cv/config.yaml");
    this.watcher.onDidChange(() => this.invalidate());
    this.watcher.onDidCreate(() => this.invalidate());
    this.watcher.onDidDelete(() => this.invalidate());
  }

  private invalidate(): void {
    this.cache.clear();
    this.configCache = null;
  }

  private async readConfig(): Promise<PersonaConfigMap> {
    if (this.configCache) return this.configCache;

    const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!workspaceRoot) return new Map();

    const configPath = path.join(workspaceRoot, ".cv", "config.yaml");
    try {
      const content = await fs.readFile(configPath, "utf-8");
      this.configCache = parseYamlProviderConfig(content);
    } catch {
      this.configCache = new Map();
    }

    return this.configCache;
  }

  private async createAdapter(config: ProviderConfig): Promise<LLMProvider> {
    const { provider, model, baseUrl } = config;

    switch (provider) {
      case "anthropic": {
        const key = await this.secretStorage.get("codevision.apiKey.anthropic");
        if (!key) throw new Error("No API key found for provider 'anthropic'.");
        return new AnthropicAdapter(key, model);
      }
      case "openai": {
        const key = await this.secretStorage.get("codevision.apiKey.openai");
        if (!key) throw new Error("No API key found for provider 'openai'.");
        return new OpenAIAdapter(key, model, baseUrl);
      }
      case "openrouter": {
        const key = await this.secretStorage.get("codevision.apiKey.openrouter");
        if (!key) throw new Error("No API key found for provider 'openrouter'.");
        return new OpenRouterAdapter(key, model, baseUrl);
      }
      case "ollama": {
        return new OllamaAdapter(model, baseUrl);
      }
      default:
        throw new Error(`Unknown provider: '${provider}'.`);
    }
  }

  async getProvider(persona: AIPersona): Promise<LLMProvider> {
    const cacheKey = persona;
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    const config = await this.readConfig();
    const personaConfig = config.get(persona) ?? config.get("default");

    if (!personaConfig) {
      // Fallback defaults when no config file is present
      const fallback: ProviderConfig = {
        provider: "openrouter",
        model: "anthropic/claude-3-5-sonnet",
      };
      const adapter = await this.createAdapter(fallback);
      this.cache.set(cacheKey, adapter);
      return adapter;
    }

    const adapter = await this.createAdapter(personaConfig);
    this.cache.set(cacheKey, adapter);
    return adapter;
  }

  dispose(): void {
    this.watcher?.dispose();
    this.watcher = undefined;
  }
}

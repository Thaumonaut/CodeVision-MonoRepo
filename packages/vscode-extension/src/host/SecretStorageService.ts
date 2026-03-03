import type * as vscode from "vscode";

const ANTHROPIC_API_KEY = "codevision.anthropicApiKey";
const OPENAI_API_KEY = "codevision.openaiApiKey";
const SUPABASE_AUTH_TOKEN = "codevision.supabaseAuthToken";
const SUPABASE_SESSION = "codevision.supabaseSession";

export class SecretStorageService {
  constructor(private readonly secrets: vscode.SecretStorage) {}

  // Anthropic API Key
  async getAnthropicKey(): Promise<string | undefined> {
    return this.secrets.get(ANTHROPIC_API_KEY);
  }
  async setAnthropicKey(key: string): Promise<void> {
    return this.secrets.store(ANTHROPIC_API_KEY, key);
  }
  async deleteAnthropicKey(): Promise<void> {
    return this.secrets.delete(ANTHROPIC_API_KEY);
  }

  // OpenAI API Key
  async getOpenAIKey(): Promise<string | undefined> {
    return this.secrets.get(OPENAI_API_KEY);
  }
  async setOpenAIKey(key: string): Promise<void> {
    return this.secrets.store(OPENAI_API_KEY, key);
  }
  async deleteOpenAIKey(): Promise<void> {
    return this.secrets.delete(OPENAI_API_KEY);
  }

  // Supabase Auth Token (access_token only — used by RealtimeService)
  async getSupabaseToken(): Promise<string | undefined> {
    return this.secrets.get(SUPABASE_AUTH_TOKEN);
  }
  async setSupabaseToken(token: string): Promise<void> {
    return this.secrets.store(SUPABASE_AUTH_TOKEN, token);
  }
  async deleteSupabaseToken(): Promise<void> {
    return this.secrets.delete(SUPABASE_AUTH_TOKEN);
  }

  // Supabase full session JSON (needed for token refresh)
  async getSupabaseSession(): Promise<string | undefined> {
    return this.secrets.get(SUPABASE_SESSION);
  }
  async setSupabaseSession(sessionJson: string): Promise<void> {
    return this.secrets.store(SUPABASE_SESSION, sessionJson);
  }
  async deleteSupabaseSession(): Promise<void> {
    return this.secrets.delete(SUPABASE_SESSION);
  }
}

// ---------------------------------------------------------------------------
// Shared LLM types used by all provider adapters
// ---------------------------------------------------------------------------

export interface LLMMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface LLMRequest {
  systemPrompt?: string;
  messages: LLMMessage[];
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface LLMResponse {
  content: string;
  tokensUsed: number;
}

export interface LLMStreamChunk {
  delta: string;
  done: boolean;
}

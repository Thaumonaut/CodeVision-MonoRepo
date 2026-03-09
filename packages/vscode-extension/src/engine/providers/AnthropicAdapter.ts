import type { LLMProvider } from "./LLMProvider.js";
import type { LLMRequest, LLMResponse, LLMStreamChunk } from "./types.js";

const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const DEFAULT_MAX_TOKENS = 2048;

export class AnthropicAdapter implements LLMProvider {
  readonly name = "anthropic";
  readonly model: string;
  private readonly apiKey: string;

  constructor(apiKey: string, model: string) {
    this.apiKey = apiKey;
    this.model = model;
  }

  async complete(request: LLMRequest): Promise<LLMResponse> {
    const messages = request.messages.filter(m => m.role !== "system");
    const response = await fetch(ANTHROPIC_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: request.maxTokens ?? DEFAULT_MAX_TOKENS,
        system: request.systemPrompt,
        messages,
      }),
      ...(request.signal !== undefined ? { signal: request.signal } : {}),
    });

    if (response.status === 401) {
      throw new Error("Anthropic API key is invalid or unauthorized (401).");
    }
    if (response.status === 429) {
      throw new Error("Anthropic rate limit exceeded (429). Please try again later.");
    }
    if (!response.ok) {
      throw new Error(`Anthropic API error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json() as {
      content: Array<{ type: string; text?: string }>;
      usage?: { input_tokens: number; output_tokens: number };
    };
    const content = data.content
      .filter(b => b.type === "text")
      .map(b => b.text ?? "")
      .join("");
    const tokensUsed = (data.usage?.input_tokens ?? 0) + (data.usage?.output_tokens ?? 0);
    return { content, tokensUsed };
  }

  async *stream(request: LLMRequest): AsyncIterable<LLMStreamChunk> {
    const messages = request.messages.filter(m => m.role !== "system");
    const response = await fetch(ANTHROPIC_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: request.maxTokens ?? DEFAULT_MAX_TOKENS,
        system: request.systemPrompt,
        messages,
        stream: true,
      }),
    });

    if (response.status === 401) {
      throw new Error("Anthropic API key is invalid or unauthorized (401).");
    }
    if (response.status === 429) {
      throw new Error("Anthropic rate limit exceeded (429). Please try again later.");
    }
    if (!response.ok) {
      throw new Error(`Anthropic API error: ${response.status} ${response.statusText}`);
    }
    if (!response.body) {
      throw new Error("Anthropic streaming response has no body.");
    }

    const decoder = new TextDecoder();
    const reader = response.body.getReader();
    let buffer = "";

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const jsonStr = line.slice(6).trim();
          if (jsonStr === "[DONE]") continue;
          try {
            const parsed = JSON.parse(jsonStr) as {
              type?: string;
              delta?: { type?: string; text?: string };
            };
            if (
              parsed.type === "content_block_delta" &&
              parsed.delta?.type === "text_delta" &&
              parsed.delta.text
            ) {
              yield { delta: parsed.delta.text, done: false };
            }
          } catch {
            // ignore parse errors on individual SSE events
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    yield { delta: "", done: true };
  }
}

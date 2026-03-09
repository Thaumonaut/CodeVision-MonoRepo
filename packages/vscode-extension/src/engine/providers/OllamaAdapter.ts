import type { LLMProvider } from "./LLMProvider.js";
import type { LLMRequest, LLMResponse, LLMStreamChunk } from "./types.js";

const DEFAULT_BASE_URL = "http://localhost:11434";

export class OllamaAdapter implements LLMProvider {
  readonly name = "ollama";
  readonly model: string;
  private readonly baseUrl: string;

  constructor(model: string, baseUrl?: string) {
    this.model = model;
    this.baseUrl = baseUrl ?? DEFAULT_BASE_URL;
  }

  private buildMessages(request: LLMRequest): Array<{ role: string; content: string }> {
    const msgs: Array<{ role: string; content: string }> = [];
    if (request.systemPrompt) {
      msgs.push({ role: "system", content: request.systemPrompt });
    }
    msgs.push(...request.messages);
    return msgs;
  }

  async complete(request: LLMRequest): Promise<LLMResponse> {
    const response = await fetch(`${this.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        messages: this.buildMessages(request),
        stream: false,
      }),
      ...(request.signal !== undefined ? { signal: request.signal } : {}),
    });

    if (!response.ok) {
      throw new Error(`Ollama API error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json() as {
      message?: { content?: string };
    };
    const content = data.message?.content ?? "";
    return { content, tokensUsed: 0 };
  }

  async *stream(request: LLMRequest): AsyncIterable<LLMStreamChunk> {
    const response = await fetch(`${this.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        messages: this.buildMessages(request),
        stream: true,
      }),
    });

    if (!response.ok) {
      throw new Error(`Ollama API error: ${response.status} ${response.statusText}`);
    }
    if (!response.body) {
      throw new Error("Ollama streaming response has no body.");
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
          if (!line.trim()) continue;
          try {
            const parsed = JSON.parse(line) as {
              message?: { content?: string };
              done?: boolean;
            };
            const delta = parsed.message?.content;
            if (typeof delta === "string" && delta.length > 0) {
              yield { delta, done: false };
            }
            if (parsed.done === true) {
              yield { delta: "", done: true };
              return;
            }
          } catch {
            // ignore parse errors on individual NDJSON lines
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    yield { delta: "", done: true };
  }
}

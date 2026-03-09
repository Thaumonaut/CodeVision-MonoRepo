import { NextRequest } from "next/server";
import { getUser } from "@/lib/auth";
import { createServerClient, createServiceRoleClient } from "@/lib/supabase/server";

const envProvider = process.env.LLM_PROVIDER ?? "anthropic";
const envApiKey = process.env.LLM_API_KEY ?? "";
const envModel =
  process.env.LLM_MODEL ??
  (envProvider === "anthropic" ? "claude-3-5-sonnet-20241022" : "gpt-4o");
const envBaseUrl = process.env.LLM_BASE_URL;

const EMIT_SETUP_STRUCTURED_SCHEMA = {
  type: "object" as const,
  properties: {
    question: {
      type: "object" as const,
      properties: {
        text: { type: "string" as const },
        section: { type: "string" as const },
        options: {
          type: "array" as const,
          items: {
            type: "object" as const,
            properties: {
              id: { type: "string" as const },
              label: { type: "string" as const },
              value: { type: "string" as const },
            },
          },
        },
        allowFreeText: { type: "boolean" as const },
      },
    },
    constitution_updates: {
      type: "object" as const,
      properties: {
        architectural: { type: "string" as const },
        security: { type: "string" as const },
        design_system: { type: "string" as const },
        testing: { type: "string" as const },
        immutability: { type: "string" as const },
      },
    },
    brief_update: { type: "string" as const },
    tech_stack: {
      type: "array" as const,
      items: { type: "string" as const },
    },
    step_transition: {
      type: "object" as const,
      properties: {
        step: { type: "number" as const },
        label: { type: "string" as const },
      },
    },
  },
};

async function callLLMStream(
  provider: string,
  apiKey: string,
  model: string,
  baseUrl: string | undefined,
  systemPrompt: string,
  userMessage: string,
  history: Array<{ role: string; content: string }>,
  options?: { useSetupTool: boolean },
): Promise<ReadableStream<Uint8Array>> {
  const useSetupTool = options?.useSetupTool ?? false;
  const tools = useSetupTool
    ? [{
        name: "emit_setup_structured",
        description: "Emit setup structured output: next question, constitution updates, brief, tech stack.",
        input_schema: EMIT_SETUP_STRUCTURED_SCHEMA,
      }]
    : undefined;

  if (provider === "anthropic") {
    const messages = [...history, { role: "user" as const, content: userMessage }];
    const body: Record<string, unknown> = {
      model,
      max_tokens: 2048,
      system: systemPrompt,
      messages,
      stream: true,
    };
    if (useSetupTool && tools) {
      body.tools = tools;
      body.tool_choice = { type: "auto" as const };
    }
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify(body),
    });
    if (!response.body) throw new Error("No body from Anthropic");
    return response.body;
  }

  if (provider === "openai") {
    const messages = [
      { role: "system" as const, content: systemPrompt },
      ...history,
      { role: "user" as const, content: userMessage },
    ];
    const body: Record<string, unknown> = {
      model,
      messages,
      stream: true,
    };
    if (useSetupTool && tools) {
      body.tools = tools.map((t) => ({
        type: "function" as const,
        function: {
          name: t.name,
          description: t.description,
          parameters: t.input_schema,
        },
      }));
      body.tool_choice = "auto" as const;
    }
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });
    if (!response.body) throw new Error("No body from OpenAI");
    return response.body;
  }

  if (provider === "openrouter") {
    const endpoint = `${baseUrl ?? "https://openrouter.ai/api/v1"}/chat/completions`;
    const messages = [
      { role: "system" as const, content: systemPrompt },
      ...history,
      { role: "user" as const, content: userMessage },
    ];
    const body: Record<string, unknown> = {
      model,
      messages,
      stream: true,
    };
    if (useSetupTool && tools) {
      body.tools = tools.map((t) => ({
        type: "function" as const,
        function: {
          name: t.name,
          description: t.description,
          parameters: t.input_schema,
        },
      }));
      body.tool_choice = "auto" as const;
    }
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": "https://codevision.ai",
        "X-Title": "CodeVision",
      },
      body: JSON.stringify(body),
    });
    if (!response.body) throw new Error("No body from OpenRouter");
    return response.body;
  }

  if (provider === "ollama") {
    const endpoint = `${baseUrl ?? "http://localhost:11434"}/api/chat`;
    const messages = [
      { role: "system" as const, content: systemPrompt },
      ...history,
      { role: "user" as const, content: userMessage },
    ];
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages, stream: true }),
    });
    if (!response.body) throw new Error("No body from Ollama");
    return response.body;
  }

  throw new Error(`Unknown LLM provider: ${provider}`);
}

function extractTextDelta(line: string, provider: string): string | null {
  if (provider === "ollama") {
    if (!line.trim()) return null;
    try {
      const parsed = JSON.parse(line);
      return parsed.message?.content ?? null;
    } catch {
      return null;
    }
  }
  if (!line.startsWith("data: ")) return null;
  const jsonStr = line.slice(6).trim();
  if (jsonStr === "[DONE]") return null;
  try {
    const parsed = JSON.parse(jsonStr);
    if (provider === "anthropic") {
      if (
        parsed.type === "content_block_delta" &&
        parsed.delta?.type === "text_delta"
      ) {
        return parsed.delta.text ?? null;
      }
    } else {
      const delta = parsed.choices?.[0]?.delta?.content;
      return typeof delta === "string" ? delta : null;
    }
  } catch {
    // ignore
  }
  return null;
}

function buildContextChatSystemPrompt(
  section: "setup" | "brief" | "constitution",
  currentContent?: string,
  constitutionKey?: string,
): string {
  if (section === "setup") {
    return `You are a project setup assistant. Ask the PM 4–6 short questions to capture: (1) what problem this project solves, (2) key constraints or principles (constitution), (3) tech stack or tools. Ask one question at a time.

You MUST call the \`emit_setup_structured\` tool at the end of each response with:
- \`question\` (optional): If asking a follow-up, provide { text, section, options?, allowFreeText }.
- \`constitution_updates\` (optional): { architectural?, security?, design_system?, testing?, immutability? } — only keys you have new content for.
- \`brief_update\` (optional): one-paragraph summary when captured.
- \`tech_stack\` (optional): string array when captured.
- \`step_transition\` (optional): When the current topic is sufficiently complete and you are moving to the next topic, include \`step_transition: { step, label }\` in the tool call. Emit step 1 when Brief is complete, step 2 when Tech Stack is complete, step 3 when Constitution is complete.

If you cannot use tools, append exactly: ---STRUCTURED--- (newline) then a single line of JSON with the same keys. Keep the interview conversational and brief.`;
  }
  if (section === "brief") {
    return `You are an editor for a project brief. The user will give you an instruction to revise or expand the current brief. Current content:

---
${currentContent ?? "(empty)"}
---

Respond with the revised full brief text only (no preamble). Apply the user's instruction and return the complete updated brief.`;
  }
  return `You are an editor for a project constitution (constraints and principles). The user will give you an instruction to revise or expand the current constitution. Current content:

---
${currentContent ?? "(empty)"}
---

Respond with the revised full constitution text only (no preamble). Apply the user's instruction and return the complete updated constitution.`;
}

type SetupStructuredBlock = {
  question?: {
    text: string;
    section: string;
    options?: { id: string; label: string; value: string }[];
    allowFreeText?: boolean;
    step?: number;
    totalSteps?: number;
    extensionStepsRemaining?: number;
  };
  constitution_updates?: Partial<Record<string, string>>;
  brief_update?: string;
  tech_stack?: string[];
  step_transition?: { step: number; label: string };
};

function buildQuestionCardPayload(structured: SetupStructuredBlock): Record<string, unknown> {
  const q = structured.question!;
  return {
    type: "question_card",
    questionId: `setup-${Date.now()}`,
    question: q.text,
    step: typeof q.step === "number" ? q.step : 1,
    totalSteps: typeof q.totalSteps === "number" ? q.totalSteps : 6,
    extensionStepsRemaining: typeof q.extensionStepsRemaining === "number" ? q.extensionStepsRemaining : 0,
    section: q.section,
    options: q.options,
    allowFreeText: q.allowFreeText ?? true,
  };
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const user = await getUser();
  if (!user) {
    return new Response(
      JSON.stringify({ error: "Unauthorized" }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
  }

  const { projectId } = await params;
  let body: {
    section?: "brief" | "constitution" | "setup";
    currentContent?: string;
    constitutionKey?: string;
    userMessage: string;
    history?: Array<{ role: string; content: string }>;
  };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { section = "setup", currentContent, constitutionKey, userMessage, history = [] } = body;
  if (!userMessage?.trim()) {
    return new Response(JSON.stringify({ error: "userMessage required" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const supabase = createServerClient();
  const serviceSupabase = createServiceRoleClient();

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id, org_id")
    .eq("id", projectId)
    .maybeSingle();

  if (projectError || !project) {
    return new Response(JSON.stringify({ error: "Project not found" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { data: membership } = await supabase
    .from("team_members")
    .select("id")
    .eq("user_id", user.id)
    .eq("org_id", project.org_id)
    .maybeSingle();

  if (!membership) {
    return new Response(JSON.stringify({ error: "Forbidden" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  }

  let llmProvider = envProvider;
  let llmApiKey = envApiKey;
  let llmModel = envModel;
  let llmBaseUrl: string | undefined = envBaseUrl;

  const { data: orgConfig } = await serviceSupabase
    .from("org_ai_config")
    .select("provider, model, api_key_encrypted, base_url")
    .eq("org_id", project.org_id)
    .maybeSingle();

  if (orgConfig) {
    llmProvider = orgConfig.provider ?? envProvider;
    llmModel = orgConfig.model ?? envModel;
    llmBaseUrl = orgConfig.base_url ?? envBaseUrl;
    if (orgConfig.api_key_encrypted) {
      llmApiKey = orgConfig.api_key_encrypted;
    }
  }

  const systemPrompt = buildContextChatSystemPrompt(section, currentContent, constitutionKey);
  const useSetupTool = section === "setup";

  let llmStream: ReadableStream<Uint8Array>;
  try {
    llmStream = await callLLMStream(
      llmProvider,
      llmApiKey,
      llmModel,
      llmBaseUrl,
      systemPrompt,
      userMessage.trim(),
      history,
      { useSetupTool },
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let fullText = "";
  let toolInputBuffer = "";
  let buffer = "";

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();

  (async () => {
    const reader = llmStream.getReader();
    try {
      if (section === "setup" && useSetupTool) {
        if (llmProvider === "anthropic") {
          let emitted = false;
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
                const parsed = JSON.parse(jsonStr);
                if (parsed.type === "content_block_delta" && parsed.delta) {
                  if (parsed.delta.type === "text_delta" && parsed.delta.text) {
                    fullText += parsed.delta.text;
                    await writer.write(
                      encoder.encode(
                        `data: ${JSON.stringify({ type: "text_chunk", token: parsed.delta.text })}\n\n`,
                      ),
                    );
                  }
                  if (parsed.delta.type === "input_json_delta" && parsed.delta.partial_json != null) {
                    toolInputBuffer += parsed.delta.partial_json;
                  }
                }
                if (parsed.type === "message_delta" && parsed.delta?.stop_reason === "tool_use" && !emitted) {
                  emitted = true;
                  try {
                    const structured = JSON.parse(toolInputBuffer) as SetupStructuredBlock;
                    if (structured.question) {
                      await writer.write(
                        encoder.encode(
                          `data: ${JSON.stringify(buildQuestionCardPayload(structured))}\n\n`,
                        ),
                      );
                    }
                    if (structured.step_transition && typeof structured.step_transition.step === "number") {
                      await writer.write(
                        encoder.encode(
                          `data: ${JSON.stringify({
                            type: "step_transition",
                            step: structured.step_transition.step,
                            label: structured.step_transition.label ?? "",
                          })}\n\n`,
                        ),
                      );
                    }
                    await writer.write(
                      encoder.encode(
                        `data: ${JSON.stringify({
                          type: "complete",
                          message: fullText.trim(),
                          constitution_updates: structured.constitution_updates,
                          brief_update: structured.brief_update,
                          tech_stack: structured.tech_stack,
                        })}\n\n`,
                      ),
                    );
                  } catch {
                    await writer.write(
                      encoder.encode(
                        `data: ${JSON.stringify({ type: "quarantine", reason: "Structured block parse failed" })}\n\n`,
                      ),
                    );
                    await writer.write(
                      encoder.encode(
                        `data: ${JSON.stringify({ type: "complete", message: fullText.trim() })}\n\n`,
                      ),
                    );
                  }
                }
              } catch {
                // ignore
              }
            }
          }
          if (!emitted) {
            if (toolInputBuffer.trim()) {
              try {
                const structured = JSON.parse(toolInputBuffer) as SetupStructuredBlock;
                if (structured.question) {
                  await writer.write(
                    encoder.encode(
                      `data: ${JSON.stringify(buildQuestionCardPayload(structured))}\n\n`,
                    ),
                  );
                }
                if (structured.step_transition && typeof structured.step_transition.step === "number") {
                  await writer.write(
                    encoder.encode(
                      `data: ${JSON.stringify({
                        type: "step_transition",
                        step: structured.step_transition.step,
                        label: structured.step_transition.label ?? "",
                      })}\n\n`,
                    ),
                  );
                }
                await writer.write(
                  encoder.encode(
                    `data: ${JSON.stringify({
                    type: "complete",
                    message: fullText.trim(),
                    constitution_updates: structured.constitution_updates,
                    brief_update: structured.brief_update,
                    tech_stack: structured.tech_stack,
                  })}\n\n`,
                  ),
                );
              } catch {
                await writer.write(
                  encoder.encode(
                    `data: ${JSON.stringify({ type: "quarantine", reason: "Structured block parse failed" })}\n\n`,
                  ),
                );
                await writer.write(
                  encoder.encode(
                    `data: ${JSON.stringify({ type: "complete", message: fullText.trim() })}\n\n`,
                  ),
                );
              }
            } else {
              await writer.write(
                encoder.encode(
                  `data: ${JSON.stringify({ type: "complete", message: fullText.trim() })}\n\n`,
                ),
              );
            }
          }
        } else if (llmProvider === "openai" || llmProvider === "openrouter") {
          let emitted = false;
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
                const parsed = JSON.parse(jsonStr);
                const delta = parsed.choices?.[0]?.delta;
                if (delta?.content) {
                  fullText += delta.content;
                  await writer.write(
                    encoder.encode(
                      `data: ${JSON.stringify({ type: "text_chunk", token: delta.content })}\n\n`,
                    ),
                  );
                }
                const tc = parsed.choices?.[0]?.delta?.tool_calls;
                if (tc?.[0]?.function?.arguments) {
                  toolInputBuffer += tc[0].function.arguments;
                }
                if (parsed.choices?.[0]?.finish_reason === "tool_calls" && !emitted) {
                  emitted = true;
                  try {
                    const structured = JSON.parse(toolInputBuffer) as SetupStructuredBlock;
                    if (structured.question) {
                      await writer.write(
                        encoder.encode(
                          `data: ${JSON.stringify(buildQuestionCardPayload(structured))}\n\n`,
                        ),
                      );
                    }
                    if (structured.step_transition && typeof structured.step_transition.step === "number") {
                      await writer.write(
                        encoder.encode(
                          `data: ${JSON.stringify({
                            type: "step_transition",
                            step: structured.step_transition.step,
                            label: structured.step_transition.label ?? "",
                          })}\n\n`,
                        ),
                      );
                    }
                    await writer.write(
                      encoder.encode(
                        `data: ${JSON.stringify({
                          type: "complete",
                          message: fullText.trim(),
                          constitution_updates: structured.constitution_updates,
                          brief_update: structured.brief_update,
                          tech_stack: structured.tech_stack,
                        })}\n\n`,
                      ),
                    );
                  } catch {
                    await writer.write(
                      encoder.encode(
                        `data: ${JSON.stringify({ type: "quarantine", reason: "Structured block parse failed" })}\n\n`,
                      ),
                    );
                    await writer.write(
                      encoder.encode(
                        `data: ${JSON.stringify({ type: "complete", message: fullText.trim() })}\n\n`,
                      ),
                    );
                  }
                }
              } catch {
                // ignore
              }
            }
          }
          if (!emitted) {
            if (toolInputBuffer.trim()) {
              try {
                const structured = JSON.parse(toolInputBuffer) as SetupStructuredBlock;
                if (structured.question) {
                  await writer.write(
                    encoder.encode(
                      `data: ${JSON.stringify(buildQuestionCardPayload(structured))}\n\n`,
                    ),
                  );
                }
                if (structured.step_transition && typeof structured.step_transition.step === "number") {
                  await writer.write(
                    encoder.encode(
                      `data: ${JSON.stringify({
                        type: "step_transition",
                        step: structured.step_transition.step,
                        label: structured.step_transition.label ?? "",
                      })}\n\n`,
                    ),
                  );
                }
                await writer.write(
                  encoder.encode(
                    `data: ${JSON.stringify({
                      type: "complete",
                      message: fullText.trim(),
                      constitution_updates: structured.constitution_updates,
                      brief_update: structured.brief_update,
                      tech_stack: structured.tech_stack,
                    })}\n\n`,
                  ),
                );
              } catch {
                await writer.write(
                  encoder.encode(
                    `data: ${JSON.stringify({ type: "quarantine", reason: "Structured block parse failed" })}\n\n`,
                  ),
                );
                await writer.write(
                  encoder.encode(
                    `data: ${JSON.stringify({ type: "complete", message: fullText.trim() })}\n\n`,
                  ),
                );
              }
            } else {
              await writer.write(
                encoder.encode(
                  `data: ${JSON.stringify({ type: "complete", message: fullText.trim() })}\n\n`,
                ),
              );
            }
          }
        } else {
          // Ollama setup
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";
            for (const line of lines) {
              const token = (() => {
                if (!line.trim()) return null;
                try {
                  const parsed = JSON.parse(line);
                  return parsed.message?.content ?? null;
                } catch {
                  return null;
                }
              })();
              if (token) {
                fullText += token;
                await writer.write(
                  encoder.encode(
                    `data: ${JSON.stringify({ type: "text_chunk", token })}\n\n`,
                  ),
                );
              }
            }
          }
          if (buffer.trim()) {
            try {
              const parsed = JSON.parse(buffer);
              const token = parsed.message?.content ?? null;
              if (token) {
                fullText += token;
                await writer.write(
                  encoder.encode(
                    `data: ${JSON.stringify({ type: "text_chunk", token })}\n\n`,
                  ),
                );
              }
            } catch {
              // ignore
            }
          }
          const delim = "---STRUCTURED---";
          const idx = fullText.indexOf(delim);
          if (idx !== -1) {
            const jsonStr = fullText.slice(idx + delim.length).trim();
            try {
              const structured = JSON.parse(jsonStr) as SetupStructuredBlock;
              if (structured.question) {
                await writer.write(
                  encoder.encode(
                    `data: ${JSON.stringify(buildQuestionCardPayload(structured))}\n\n`,
                  ),
                );
              }
              if (structured.step_transition && typeof structured.step_transition.step === "number") {
                await writer.write(
                  encoder.encode(
                    `data: ${JSON.stringify({
                      type: "step_transition",
                      step: structured.step_transition.step,
                      label: structured.step_transition.label ?? "",
                    })}\n\n`,
                  ),
                );
              }
              await writer.write(
                encoder.encode(
                  `data: ${JSON.stringify({
                    type: "complete",
                    message: fullText.split(delim)[0].trim(),
                    constitution_updates: structured.constitution_updates,
                    brief_update: structured.brief_update,
                    tech_stack: structured.tech_stack,
                  })}\n\n`,
                ),
              );
            } catch {
              await writer.write(
                encoder.encode(
                  `data: ${JSON.stringify({ type: "quarantine", reason: "Ollama structured block parse failed" })}\n\n`,
                ),
              );
              await writer.write(
                encoder.encode(
                  `data: ${JSON.stringify({ type: "complete", message: fullText.trim() })}\n\n`,
                ),
              );
            }
          } else {
            await writer.write(
              encoder.encode(
                `data: ${JSON.stringify({ type: "quarantine", reason: "Ollama structured block missing (no ---STRUCTURED--- delimiter)" })}\n\n`,
              ),
            );
            await writer.write(
              encoder.encode(
                `data: ${JSON.stringify({ type: "complete", message: fullText.trim() })}\n\n`,
              ),
            );
          }
        }
      } else {
        // brief or constitution: simple stream
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            const token = extractTextDelta(line, llmProvider);
            if (token !== null) {
              fullText += token;
              await writer.write(
                encoder.encode(
                  `data: ${JSON.stringify({ type: "text_chunk", token })}\n\n`,
                ),
              );
            }
          }
        }
        if (buffer.trim()) {
          const token = extractTextDelta(buffer, llmProvider);
          if (token !== null) fullText += token;
        }
        await writer.write(
          encoder.encode(
            `data: ${JSON.stringify({ type: "complete", message: fullText.trim() })}\n\n`,
          ),
        );
      }
    } catch (err) {
      await writer.write(
        encoder.encode(
          `data: ${JSON.stringify({ type: "error", message: String(err) })}\n\n`,
        ),
      );
    } finally {
      await writer.close();
    }
  })();

  return new Response(readable, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
    },
  });
}

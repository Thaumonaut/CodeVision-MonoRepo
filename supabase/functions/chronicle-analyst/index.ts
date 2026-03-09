import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SECTION_OPTION_TEMPLATES, SECTION_OPTION_TEMPLATES_JSON, TEMPLATE_SECTIONS } from '../_shared/section-options.ts';

const CHRONICLE_SECTIONS = [
  { key: 'persona', label: 'Persona', description: 'Who is the user experiencing this Chronicle? Describe their role, goals, and context.' },
  { key: 'before', label: 'Before State', description: 'What is the user\'s situation before they start this journey? What problem or need exists?' },
  { key: 'entryPoint', label: 'Entry Point', description: 'How does the user first arrive at or trigger this feature/flow?' },
  { key: 'journey', label: 'Journey', description: 'Step-by-step walkthrough of the user\'s experience. Minimum 4 steps with clear transitions.' },
  { key: 'emotionalMoments', label: 'Emotional Moments', description: 'Key moments of frustration, delight, confusion, or confidence during the journey.' },
  { key: 'success', label: 'Success State', description: 'What does a successful outcome look like? How does the user know they succeeded?' },
  { key: 'failureModes', label: 'Failure Modes', description: 'What can go wrong? Describe edge cases, errors, and how the system should respond.' },
  { key: 'featuresTouched', label: 'Features Touched', description: 'Which product features, systems, or integrations does this journey interact with?' },
  { key: 'openQuestions', label: 'Open Questions', description: 'Unresolved decisions, assumptions, or research gaps that need answers before building.' },
  { key: 'futureVersions', label: 'Future Versions', description: 'Ideas and enhancements for later iterations — not in scope now, but worth noting.' },
];

const CHECKLIST_ITEMS = [
  { item: 'persona', label: 'Persona defined' },
  { item: 'before', label: 'Before state described' },
  { item: 'entryPoint', label: 'Entry point specified' },
  { item: 'journey', label: 'Journey documented (min. 4 steps)' },
  { item: 'success', label: 'Success state defined' },
  { item: 'failureModes', label: 'Failure modes identified' },
];

const EMIT_STRUCTURED_SCHEMA = {
  type: 'object' as const,
  properties: {
    question: {
      type: 'object' as const,
      properties: {
        questionId: { type: 'string' as const, description: 'Unique id for this question' },
        question: { type: 'string' as const, description: 'Question text' },
        step: { type: 'number' as const },
        totalSteps: { type: 'number' as const },
        extensionStepsRemaining: { type: 'number' as const },
        section: { type: 'string' as const },
        options: {
          type: 'array' as const,
          items: {
            type: 'object' as const,
            properties: {
              id: { type: 'string' as const },
              label: { type: 'string' as const },
              value: { type: 'string' as const },
            },
          },
        },
        allowFreeText: { type: 'boolean' as const },
      },
    },
    document_patches: {
      type: 'array' as const,
      items: {
        type: 'object' as const,
        properties: {
          patch_id: { type: 'string' as const },
          base_revision: { type: 'number' as const },
          seq: { type: 'number' as const },
          section: { type: 'string' as const },
          field: { type: 'string' as const },
          value: { type: 'string' as const },
        },
      },
    },
    checklist_updates: {
      type: 'array' as const,
      items: {
        type: 'object' as const,
        properties: {
          item: { type: 'string' as const },
          complete: { type: 'boolean' as const },
        },
      },
    },
    readiness: { type: 'boolean' as const },
  },
};

function buildSystemPrompt(
  documentSnapshot: Record<string, string>,
  projectContext: { brief?: string; constitution?: Record<string, string> | null; tech_stack?: string[] } | null,
  constitutionSections: string[] = ['architectural'],
): string {
  let constitutionBlock = '';
  if (projectContext?.constitution && typeof projectContext.constitution === 'object') {
    const parts: string[] = [];
    const keys = ['architectural', 'security', 'design_system', 'testing', 'immutability'] as const;
    for (const key of keys) {
      const val = projectContext.constitution[key];
      if (typeof val === 'string' && val.trim()) {
        if (constitutionSections.includes(key)) {
          parts.push(`**${key}**:\n${val}`);
        } else {
          parts.push(`**${key}**: (brief) ${val.slice(0, 200)}${val.length > 200 ? '…' : ''}`);
        }
      }
    }
    if (parts.length) constitutionBlock = `PROJECT CONSTITUTION — these constraints govern all decisions:\n${parts.join('\n\n')}\n\n`;
  }

  const hasContext =
    projectContext &&
    (projectContext.brief ||
      (projectContext.constitution && Object.keys(projectContext.constitution).length > 0) ||
      (projectContext.tech_stack && projectContext.tech_stack.length > 0));
  const projectContextBlock = hasContext
    ? `PROJECT BRIEF:\n${projectContext!.brief ?? ''}\n\n${constitutionBlock}Tech stack: ${(projectContext!.tech_stack ?? []).join(', ')}\n\n---\n`
    : '(No project brief or constitution defined yet. Consider setting up the project context to improve AI responses.)\n\n';

  const sectionDescriptions = CHRONICLE_SECTIONS
    .map(s => `- **${s.label}** (\`${s.key}\`): ${s.description}`)
    .join('\n');

  const checklistDescriptions = CHECKLIST_ITEMS
    .map(c => `- \`${c.item}\`: ${c.label}`)
    .join('\n');

  const snapshotStr = JSON.stringify(documentSnapshot, null, 2);

  const toolInstruction = `You MUST call the \`emit_structured\` tool at the end of each response with your structured output. The tool accepts a single object with:
- \`question\` (optional): If you are asking a focused follow-up, provide { questionId, question, step, totalSteps, extensionStepsRemaining?, section, options?, allowFreeText }. For sections persona, entryPoint, or failureModes use option IDs from the predefined templates below. For other sections (goals, risks, edgeCases, etc.) generate options from context.
- \`document_patches\`: array of { patch_id, base_revision, seq, section, field, value } when proposing content.
- \`checklist_updates\`: array of { item, complete } reflecting checklist state.
- \`readiness\` (optional): true when the Chronicle is ready for PRD.

Predefined option templates (use these option ids/labels for persona, entryPoint, failureModes):
${SECTION_OPTION_TEMPLATES_JSON}`;

  const ollamaInstruction = `\n\nIMPORTANT: If you cannot use tools, at the very end of your response (after all conversational text) append exactly:\n\n---STRUCTURED---\n<valid JSON object with keys: question?, document_patches, checklist_updates, readiness?>\n\nNever omit the ---STRUCTURED--- block.`;

  return `${projectContextBlock}You are the Chronicle Analyst — a structured interviewer helping a product manager author a high-quality Chronicle document.

A Chronicle is a narrative-format user story that captures a specific user journey end-to-end. It is the foundation for PRD creation. Your role is to guide the PM through completing all sections via thoughtful, targeted questions.

## Chronicle Sections

${sectionDescriptions}

## Readiness Checklist

${checklistDescriptions}

## Current Document Snapshot

\`\`\`json
${snapshotStr}
\`\`\`

## DPL Loop Rules

- You are a structured interviewer. Ask one focused question at a time.
- You cannot self-terminate the conversation. You can signal readiness but must wait for the PM to explicitly approve.
- When all checklist items are satisfied, signal that the Chronicle is ready for PRD authoring, but do not force exit.
- Never fabricate content — only suggest; the PM confirms.
- Focus on the section(s) that are empty or incomplete.

## Output

Respond naturally in conversational prose. ${toolInstruction}${ollamaInstruction}`;
}

function buildWizardSystemPrompt(
  documentSnapshot: Record<string, string>,
  projectContext: { brief?: string; constitution?: Record<string, string> | null; tech_stack?: string[] } | null,
  constitutionSections: string[] = ['architectural'],
): string {
  const base = buildSystemPrompt(documentSnapshot, projectContext, constitutionSections);
  const wizardIntro = `You are in WIZARD MODE: you are a directive interviewer helping the user define a new feature from scratch.

Open with: "Let's define your new feature. What's the name of this feature, and what problem does it solve?"

Work through all Chronicle sections sequentially: Persona → Before → Entry Point → Journey → Success → Failure Modes. Ask one focused question at a time. When all checklist items are satisfied, call the emit_structured tool with readiness: true to signal that the feature definition is complete.

`;
  return wizardIntro + base;
}

async function callLLMStream(
  provider: string,
  apiKey: string,
  model: string,
  baseUrl: string | undefined,
  systemPrompt: string,
  userMessage: string,
  history: Array<{ role: string; content: string }>,
): Promise<ReadableStream<Uint8Array>> {
  const tools = [{
    name: 'emit_structured',
    description: 'Emit structured output: question card, document patches, checklist updates, readiness.',
    input_schema: EMIT_STRUCTURED_SCHEMA,
  }];

  if (provider === 'anthropic') {
    const messages = [...history, { role: 'user' as const, content: userMessage }];
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        system: systemPrompt,
        messages,
        tools,
        tool_choice: { type: 'auto' as const },
        stream: true,
      }),
    });
    if (!response.body) throw new Error('No body from Anthropic');
    return response.body;
  }

  if (provider === 'openai') {
    const messages = [{ role: 'system' as const, content: systemPrompt }, ...history, { role: 'user' as const, content: userMessage }];
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages,
        tools: [{ type: 'function' as const, function: { name: 'emit_structured', description: 'Emit structured output', parameters: EMIT_STRUCTURED_SCHEMA } }],
        tool_choice: 'auto' as const,
        stream: true,
      }),
    });
    if (!response.body) throw new Error('No body from OpenAI');
    return response.body;
  }

  if (provider === 'openrouter') {
    const endpoint = `${baseUrl ?? 'https://openrouter.ai/api/v1'}/chat/completions`;
    const messages = [{ role: 'system' as const, content: systemPrompt }, ...history, { role: 'user' as const, content: userMessage }];
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://codevision.ai',
        'X-Title': 'CodeVision',
      },
      body: JSON.stringify({
        model,
        messages,
        tools: [{ type: 'function' as const, function: { name: 'emit_structured', description: 'Emit structured output', parameters: EMIT_STRUCTURED_SCHEMA } }],
        tool_choice: 'auto' as const,
        stream: true,
      }),
    });
    if (!response.body) throw new Error('No body from OpenRouter');
    return response.body;
  }

  if (provider === 'ollama') {
    const endpoint = `${baseUrl ?? 'http://localhost:11434'}/api/chat`;
    const messages = [{ role: 'system' as const, content: systemPrompt }, ...history, { role: 'user' as const, content: userMessage }];
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: true }),
    });
    if (!response.body) throw new Error('No body from Ollama');
    return response.body;
  }

  throw new Error(`Unknown LLM provider: ${provider}`);
}

async function callLLMNonStream(
  provider: string,
  apiKey: string,
  model: string,
  baseUrl: string | undefined,
  systemPrompt: string,
  userMessage: string,
): Promise<string> {
  if (provider === 'anthropic') {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        system: systemPrompt,
        messages: [{ role: 'user' as const, content: userMessage }],
        stream: false,
      }),
    });
    if (!response.ok) throw new Error(`Anthropic error: ${response.status}`);
    const data = await response.json();
    const text = data.content?.[0]?.text;
    return typeof text === 'string' ? text : '';
  }
  if (provider === 'openai') {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage },
        ],
        stream: false,
      }),
    });
    if (!response.ok) throw new Error(`OpenAI error: ${response.status}`);
    const data = await response.json();
    return data.choices?.[0]?.message?.content ?? '';
  }
  if (provider === 'openrouter') {
    const endpoint = `${baseUrl ?? 'https://openrouter.ai/api/v1'}/chat/completions`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://codevision.ai',
        'X-Title': 'CodeVision',
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage },
        ],
        stream: false,
      }),
    });
    if (!response.ok) throw new Error(`OpenRouter error: ${response.status}`);
    const data = await response.json();
    return data.choices?.[0]?.message?.content ?? '';
  }
  if (provider === 'ollama') {
    const endpoint = `${baseUrl ?? 'http://localhost:11434'}/api/chat`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage },
        ],
        stream: false,
      }),
    });
    if (!response.ok) throw new Error(`Ollama error: ${response.status}`);
    const data = await response.json();
    return data.message?.content ?? '';
  }
  throw new Error(`Unknown LLM provider: ${provider}`);
}

type AIStructuredBlock = {
  question?: {
    questionId: string;
    question: string;
    step: number;
    totalSteps: number;
    extensionStepsRemaining?: number;
    section: string;
    options?: { id: string; label: string; value: string }[];
    allowFreeText?: boolean;
  };
  document_patches?: { patch_id: string; base_revision: number; seq: number; section: string; field: string; value: string }[];
  checklist_updates?: { item: string; complete: boolean }[];
  readiness?: boolean;
};

function resolveOptions(section: string, aiOptions?: { id: string; label: string; value: string }[]): { id: string; label: string; value: string }[] | undefined {
  if (TEMPLATE_SECTIONS.includes(section as (typeof TEMPLATE_SECTIONS)[number]) && SECTION_OPTION_TEMPLATES[section as keyof typeof SECTION_OPTION_TEMPLATES]) {
    return [...SECTION_OPTION_TEMPLATES[section as keyof typeof SECTION_OPTION_TEMPLATES]];
  }
  return aiOptions && aiOptions.length > 0 ? aiOptions : undefined;
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const envProvider = Deno.env.get('LLM_PROVIDER') ?? 'anthropic';
  const envApiKey = Deno.env.get('LLM_API_KEY') ?? '';
  const envModel = Deno.env.get('LLM_MODEL') ?? (envProvider === 'anthropic' ? 'claude-3-5-sonnet-20241022' : 'gpt-4o');
  const envBaseUrl = Deno.env.get('LLM_BASE_URL');

  const body = await req.json();

  if (body.selection_edit === true) {
    const {
      document_id,
      section_key,
      action,
      selected_text,
    } = body as { document_id: string; section_key: string; action: string; selected_text: string };
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    let llmProvider = envProvider;
    let llmApiKey = envApiKey;
    let llmModel = envModel;
    let llmBaseUrl: string | undefined = envBaseUrl;
    const { data: chronicle } = await supabase
      .from('chronicles')
      .select('org_id')
      .eq('id', document_id)
      .maybeSingle();
    if (chronicle?.org_id) {
      const { data: orgConfig } = await supabase
        .from('org_ai_config')
        .select('provider, model, api_key_encrypted, base_url')
        .eq('org_id', chronicle.org_id)
        .maybeSingle();
      if (orgConfig) {
        llmProvider = orgConfig.provider ?? envProvider;
        llmModel = orgConfig.model ?? envModel;
        llmBaseUrl = orgConfig.base_url ?? envBaseUrl;
        if (orgConfig.api_key_encrypted) llmApiKey = orgConfig.api_key_encrypted;
      }
    }
    const systemPrompt = `You are a writing assistant. The user has selected the following text from the \`${section_key}\` section of a chronicle document. Apply the action \`${action}\` (improve/expand/shorten/rewrite) to the selected text. Return ONLY the replacement text — no explanation, no markdown wrapper, no preamble.`;
    const userMessage = `Selected text:\n\n${selected_text}`;
    try {
      const result = await callLLMNonStream(llmProvider, llmApiKey, llmModel, llmBaseUrl, systemPrompt, userMessage);
      const replacement_text = (result ?? '').trim();
      return new Response(JSON.stringify({ replacement_text }), {
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: String(err) }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
  }

  const {
    session_id,
    document_id,
    project_id,
    user_message,
    document_snapshot,
    current_revision,
    constitution_sections = ['architectural'],
    wizard_mode = false,
  } = body as {
    session_id?: string;
    document_id: string;
    project_id?: string;
    user_message: string;
    document_snapshot: Record<string, string>;
    current_revision: number;
    constitution_sections?: string[];
    wizard_mode?: boolean;
  };

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let llmProvider = envProvider;
  let llmApiKey = envApiKey;
  let llmModel = envModel;
  let llmBaseUrl: string | undefined = envBaseUrl;

  const { data: chronicle } = await supabase
    .from('chronicles')
    .select('org_id')
    .eq('id', document_id)
    .maybeSingle();

  if (chronicle?.org_id) {
    const { data: orgConfig } = await supabase
      .from('org_ai_config')
      .select('provider, model, api_key_encrypted, base_url')
      .eq('org_id', chronicle.org_id)
      .maybeSingle();

    if (orgConfig) {
      llmProvider = orgConfig.provider ?? envProvider;
      llmModel = orgConfig.model ?? envModel;
      llmBaseUrl = orgConfig.base_url ?? envBaseUrl;
      if (orgConfig.api_key_encrypted) {
        llmApiKey = orgConfig.api_key_encrypted;
      }
    }
  }

  let projectContext: { brief?: string; constitution?: Record<string, string> | null; tech_stack?: string[] } | null = null;
  if (project_id) {
    const { data: ctx } = await supabase
      .from('project_context')
      .select('brief, constitution, tech_stack')
      .eq('project_id', project_id)
      .limit(1)
      .maybeSingle();
    if (ctx) {
      projectContext = {
        brief: ctx.brief ?? undefined,
        constitution: ctx.constitution as Record<string, string> | null ?? null,
        tech_stack: ctx.tech_stack ?? undefined,
      };
    }
  }

  let history: Array<{ role: string; content: string }> = [];
  if (session_id) {
    const { data: session } = await supabase
      .from('chat_sessions')
      .select('messages_json')
      .eq('id', session_id)
      .maybeSingle();
    if (session?.messages_json) {
      history = (session.messages_json as Array<{ role: string; content: string; timestamp: string }>)
        .map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));
    }
  }

  const systemPrompt = wizard_mode
    ? buildWizardSystemPrompt(document_snapshot, projectContext, constitution_sections)
    : buildSystemPrompt(document_snapshot, projectContext, constitution_sections);

  let llmStream: ReadableStream<Uint8Array>;
  try {
    llmStream = await callLLMStream(llmProvider, llmApiKey, llmModel, llmBaseUrl, systemPrompt, user_message, history);
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  let fullText = '';
  let toolInputBuffer = '';
  let buffer = '';

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();

  async function emitStructured(block: AIStructuredBlock) {
    if (block.checklist_updates?.length) {
      for (const u of block.checklist_updates) {
        await writer.write(
          encoder.encode(`data: ${JSON.stringify({ type: 'checklist_update', item: u.item, complete: u.complete })}\n\n`),
        );
      }
    }
    if (block.document_patches?.length) {
      for (const p of block.document_patches) {
        await writer.write(
          encoder.encode(`data: ${JSON.stringify({ type: 'document_patch', ...p, isIncremental: false })}\n\n`),
        );
      }
    }
    if (block.readiness != null) {
      await writer.write(
        encoder.encode(`data: ${JSON.stringify({ type: 'readiness_signal', ready: !!block.readiness })}\n\n`),
      );
      if (wizard_mode && block.readiness === true) {
        await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'wizard_complete' })}\n\n`));
      }
    }
    if (block.question) {
      const q = block.question;
      const options = resolveOptions(q.section, q.options);
      await writer.write(
        encoder.encode(`data: ${JSON.stringify({
          type: 'question_card',
          questionId: q.questionId,
          question: q.question,
          step: q.step,
          totalSteps: q.totalSteps,
          extensionStepsRemaining: q.extensionStepsRemaining ?? 0,
          section: q.section,
          options,
          allowFreeText: q.allowFreeText ?? false,
        })}\n\n`),
      );
    }
  }

  (async () => {
    const reader = llmStream.getReader();
    try {
      if (llmProvider === 'anthropic') {
        let anthropicEmittedStructured = false;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            const jsonStr = line.slice(6).trim();
            if (jsonStr === '[DONE]') continue;
            try {
              const parsed = JSON.parse(jsonStr);
              if (parsed.type === 'content_block_delta' && parsed.delta) {
                if (parsed.delta.type === 'text_delta' && parsed.delta.text) {
                  fullText += parsed.delta.text;
                  await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'text_chunk', token: parsed.delta.text })}\n\n`));
                }
                if (parsed.delta.type === 'input_json_delta' && parsed.delta.partial_json != null) {
                  toolInputBuffer += parsed.delta.partial_json;
                }
              }
              if (parsed.type === 'message_delta' && parsed.delta?.stop_reason === 'tool_use' && !anthropicEmittedStructured) {
                anthropicEmittedStructured = true;
                try {
                  const structured = JSON.parse(toolInputBuffer) as AIStructuredBlock;
                  await emitStructured(structured);
                } catch {
                  await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'quarantine', reason: 'Anthropic structured block parse failed' })}\n\n`));
                }
              }
            } catch {
              // ignore
            }
          }
        }
        if (!anthropicEmittedStructured && toolInputBuffer.trim()) {
          try {
            const structured = JSON.parse(toolInputBuffer) as AIStructuredBlock;
            await emitStructured(structured);
          } catch {
            // ignore
          }
        }
      } else if (llmProvider === 'openai' || llmProvider === 'openrouter') {
        let openAiEmittedStructured = false;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            const jsonStr = line.slice(6).trim();
            if (jsonStr === '[DONE]') continue;
            try {
              const parsed = JSON.parse(jsonStr);
              const delta = parsed.choices?.[0]?.delta;
              if (delta?.content) {
                fullText += delta.content;
                await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'text_chunk', token: delta.content })}\n\n`));
              }
              const tc = parsed.choices?.[0]?.delta?.tool_calls;
              if (tc?.[0]?.function?.arguments) {
                toolInputBuffer += tc[0].function.arguments;
              }
              if (parsed.choices?.[0]?.finish_reason === 'tool_calls' && !openAiEmittedStructured) {
                openAiEmittedStructured = true;
                try {
                  const structured = JSON.parse(toolInputBuffer) as AIStructuredBlock;
                  await emitStructured(structured);
                } catch {
                  await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'quarantine', reason: 'OpenAI/OpenRouter structured block parse failed' })}\n\n`));
                }
              }
            } catch {
              // ignore
            }
          }
        }
        if (!openAiEmittedStructured && toolInputBuffer.trim()) {
          try {
            const structured = JSON.parse(toolInputBuffer) as AIStructuredBlock;
            await emitStructured(structured);
          } catch {
            // ignore
          }
        }
      } else {
        // Ollama: accumulate full text, parse ---STRUCTURED--- at end
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.trim()) continue;
            try {
              const parsed = JSON.parse(line);
              const token = parsed.message?.content ?? null;
              if (token) {
                fullText += token;
                await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'text_chunk', token })}\n\n`));
              }
            } catch {
              // ignore
            }
          }
        }
        if (buffer.trim()) {
          try {
            const parsed = JSON.parse(buffer);
            const token = parsed.message?.content ?? null;
            if (token) {
              fullText += token;
              await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'text_chunk', token })}\n\n`));
            }
          } catch {
            // ignore
          }
        }
        const delim = '---STRUCTURED---';
        const idx = fullText.indexOf(delim);
        if (idx === -1) {
          await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'quarantine', reason: 'Ollama structured block missing' })}\n\n`));
        } else {
          const jsonStr = fullText.slice(idx + delim.length).trim();
          try {
            const structured = JSON.parse(jsonStr) as AIStructuredBlock;
            await emitStructured(structured);
          } catch {
            await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'quarantine', reason: 'Ollama structured block parse failed' })}\n\n`));
          }
        }
      }

      const assistantText = llmProvider === 'ollama'
        ? fullText.split('---STRUCTURED---')[0].trim()
        : fullText.trim();
      await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'complete', message: assistantText })}\n\n`));
    } catch (err) {
      await writer.write(encoder.encode(`data: ${JSON.stringify({ type: 'error', message: String(err) })}\n\n`));
    } finally {
      await writer.close();
    }

    const assistantTextForDb = llmProvider === 'ollama'
      ? fullText.split('---STRUCTURED---')[0].trim()
      : fullText.trim();
    const now = new Date().toISOString();
    const newMessages = [
      ...history.map(m => ({ ...m, timestamp: now })),
      { role: 'user', content: user_message, timestamp: now },
      { role: 'assistant', content: assistantTextForDb, timestamp: now },
    ];

    if (session_id) {
      await supabase
        .from('chat_sessions')
        .update({ messages_json: newMessages, updated_at: now })
        .eq('id', session_id);
    } else {
      await supabase
        .from('chat_sessions')
        .insert({
          document_id,
          document_type: 'chronicle',
          messages_json: newMessages,
          updated_at: now,
        });
    }
  })();

  return new Response(readable, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*',
    },
  });
});

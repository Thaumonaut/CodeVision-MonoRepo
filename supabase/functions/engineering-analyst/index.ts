import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const ERD_SYSTEM_INSTRUCTIONS = `
## ERD Schema Guidelines

An ERD (Entity Relationship Diagram) in CodeVision uses a DSV (delimiter-separated values) text format.
Each line represents either an entity, a field, or a relationship.

Entity declaration: ENTITY|<name>|<description>
Field declaration:  FIELD|<entity_name>|<field_name>|<type>|<nullable>|<description>
Relationship:       REL|<from_entity>|<to_entity>|<type>|<label>
  Relationship types: ONE_TO_ONE, ONE_TO_MANY, MANY_TO_ONE, MANY_TO_MANY

Example:
ENTITY|users|Application users
FIELD|users|id|uuid|false|Primary key
FIELD|users|email|text|false|User email address
FIELD|users|created_at|timestamptz|false|Creation timestamp
ENTITY|posts|User-created posts
FIELD|posts|id|uuid|false|Primary key
FIELD|posts|user_id|uuid|false|FK to users
FIELD|posts|title|text|false|Post title
FIELD|posts|body|text|true|Post body content
REL|users|posts|ONE_TO_MANY|has many

Always output valid ERD DSV. Do not include any explanatory text outside the ERD block.
`;

const SPEC_SYSTEM_INSTRUCTIONS = `
## Spec Schema Guidelines

A Spec document is a detailed engineering specification for a single feature or component.
It should include:
- Overview: What this spec covers
- Acceptance Criteria: Bulleted list of testable conditions
- Technical Design: How it will be implemented (APIs, data models, algorithms)
- Edge Cases: Known edge cases and how to handle them
- Dependencies: External systems or other specs this depends on

Format specs as structured Markdown with clear H2 sections.
`;

function buildSystemPrompt(stage: 'erd' | 'spec', contextDocuments: object[]): string {
  const contextStr = contextDocuments.length > 0
    ? `\n\n## Context Documents\n\n${JSON.stringify(contextDocuments, null, 2)}`
    : '';

  const stageInstructions = stage === 'erd' ? ERD_SYSTEM_INSTRUCTIONS : SPEC_SYSTEM_INSTRUCTIONS;

  return `You are the Engineering Analyst — a technical expert who generates precise engineering artifacts from product specifications.

Your task is to analyze the provided Chronicle and PRD documents and generate the requested engineering artifact.

${stageInstructions}

## DPL Loop Rules

- Be precise and technical. Your output will be used directly by engineers.
- Base all decisions on the provided context documents.
- Never fabricate data models or relationships not implied by the product specification.
- When generating an ERD, cover all data entities mentioned in the PRD.
- When generating a Spec, cover a single focused component or API endpoint.
${contextStr}

## Output Format

Respond with a JSON object:
{
  "erd_content": "<ERD DSV content — only for stage=erd>",
  "spec_content": "<Spec Markdown content — only for stage=spec>",
  "checklist_updates": [{ "item": "<string>", "complete": true }]
}

Output only valid JSON. No surrounding text or markdown fences.`;
}

async function callLLMComplete(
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
        max_tokens: 4096,
        system: systemPrompt,
        messages: [{ role: 'user', content: userMessage }],
        stream: false,
      }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message ?? 'Anthropic API error');
    return data.content?.[0]?.text ?? '';
  }

  if (provider === 'openai') {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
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
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message ?? 'OpenAI API error');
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
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message ?? 'OpenRouter API error');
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
    const data = await response.json();
    if (!response.ok) throw new Error('Ollama API error');
    return data.message?.content ?? '';
  }

  throw new Error(`Unknown LLM provider: ${provider}`);
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: CORS_HEADERS });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const envProvider = Deno.env.get('LLM_PROVIDER') ?? 'anthropic';
  const envApiKey = Deno.env.get('LLM_API_KEY') ?? '';
  const envModel = Deno.env.get('LLM_MODEL') ?? (envProvider === 'anthropic' ? 'claude-3-5-sonnet-20241022' : 'gpt-4o');
  const envBaseUrl = Deno.env.get('LLM_BASE_URL');

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let body: {
    org_id: string;
    project_id: string;
    chronicle_id: string;
    prd_id: string;
    stage: 'erd' | 'spec';
    erd_id?: string;
    context_documents?: object[];
    session_id?: string;
    job_id: string;
  };

  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  const { org_id, project_id, chronicle_id, prd_id, stage, erd_id, context_documents = [], job_id } = body;

  if (!org_id || !project_id || !chronicle_id || !prd_id || !stage || !job_id) {
    return new Response(JSON.stringify({ error: 'Missing required fields' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  if (stage === 'spec' && !erd_id) {
    return new Response(JSON.stringify({ error: 'erd_id is required for stage=spec' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  // Fetch the job and verify it's still queued
  const { data: job, error: jobFetchError } = await supabase
    .from('ai_generation_jobs')
    .select('id, status')
    .eq('id', job_id)
    .maybeSingle();

  if (jobFetchError || !job) {
    return new Response(JSON.stringify({ error: 'Job not found' }), {
      status: 404,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  if (job.status !== 'queued') {
    return new Response(JSON.stringify({ error: 'Job is not in queued state', status: job.status }), {
      status: 409,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  // Claim the job atomically
  const { error: claimError } = await supabase
    .from('ai_generation_jobs')
    .update({ status: 'running', claimed_at: new Date().toISOString() })
    .eq('id', job_id)
    .eq('status', 'queued');

  if (claimError) {
    return new Response(JSON.stringify({ error: 'Failed to claim job' }), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  // Look up org AI config
  let llmProvider = envProvider;
  let llmApiKey = envApiKey;
  let llmModel = envModel;
  let llmBaseUrl: string | undefined = envBaseUrl;

  const { data: orgConfig } = await supabase
    .from('org_ai_config')
    .select('provider, model, api_key_encrypted, base_url')
    .eq('org_id', org_id)
    .maybeSingle();

  if (orgConfig) {
    llmProvider = orgConfig.provider ?? envProvider;
    llmModel = orgConfig.model ?? envModel;
    llmBaseUrl = orgConfig.base_url ?? envBaseUrl;
    if (orgConfig.api_key_encrypted) {
      llmApiKey = orgConfig.api_key_encrypted;
    }
  }

  // Build user message from job input_json
  const { data: jobInput } = await supabase
    .from('ai_generation_jobs')
    .select('input_json')
    .eq('id', job_id)
    .maybeSingle();

  const inputJson = jobInput?.input_json as Record<string, unknown> | null;
  const chronicleContent = inputJson?.chronicle_content as string ?? '';
  const prdContent = inputJson?.prd_content as string ?? '';

  const userMessage = `Generate a ${stage === 'erd' ? 'complete Entity Relationship Diagram (ERD)' : 'detailed Engineering Spec'} based on the following documents.

Chronicle:
${chronicleContent}

PRD:
${prdContent}

Please generate the ${stage === 'erd' ? 'ERD in DSV format' : 'Spec in Markdown format'} now.`;

  const systemPrompt = buildSystemPrompt(stage, context_documents);

  let resultText: string;
  try {
    resultText = await callLLMComplete(llmProvider, llmApiKey, llmModel, llmBaseUrl, systemPrompt, userMessage);
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    await supabase
      .from('ai_generation_jobs')
      .update({ status: 'failed', error_message: errorMessage, updated_at: new Date().toISOString() })
      .eq('id', job_id);

    return new Response(JSON.stringify({ job_id, status: 'failed', error: errorMessage }), {
      status: 200,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  // Parse the LLM output JSON
  let resultJson: Record<string, unknown> = {};
  try {
    const cleaned = resultText.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
    resultJson = JSON.parse(cleaned);
  } catch {
    resultJson = { raw_output: resultText };
  }

  // If generation succeeded and it's an ERD, also upsert into the erds table (project_id required)
  if (stage === 'erd' && resultJson.erd_content) {
    const erdContent = resultJson.erd_content as string;
    const { error: erdUpsertError } = await supabase.from('erds').upsert({
      chronicle_id,
      prd_id,
      project_id,
      org_id,
      title: 'Generated ERD',
      content_dsv: erdContent,
      status: 'draft',
    });

    if (erdUpsertError) {
      const errorMessage = erdUpsertError.message ?? 'ERD persistence failed';
      await supabase
        .from('ai_generation_jobs')
        .update({ status: 'failed', error_message: errorMessage, updated_at: new Date().toISOString() })
        .eq('id', job_id);

      return new Response(JSON.stringify({ job_id, status: 'failed', error: errorMessage }), {
        status: 200,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }
  }

  // If generation succeeded and it's a Spec, insert into the specs table
  if (stage === 'spec' && resultJson.spec_content && erd_id) {
    const specContent = resultJson.spec_content as string;
    const { error: specInsertError } = await supabase.from('specs').insert({
      erd_id,
      project_id,
      org_id,
      title: 'Generated Spec',
      content_dsv: specContent,
      status: 'draft',
    });

    if (specInsertError) {
      const errorMessage = specInsertError.message ?? 'Spec persistence failed';
      await supabase
        .from('ai_generation_jobs')
        .update({ status: 'failed', error_message: errorMessage, updated_at: new Date().toISOString() })
        .eq('id', job_id);

      return new Response(JSON.stringify({ job_id, status: 'failed', error: errorMessage }), {
        status: 200,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }
  }

  // Build v2 SSE-compatible events for downstream consumers (canonical v2 structured output protocol)
  const v2Events: Array<Record<string, unknown>> = [];
  const patchId = `eng-${job_id}-0`;
  if (stage === 'erd' && resultJson.erd_content) {
    v2Events.push({
      type: 'document_patch',
      patch_id: patchId,
      base_revision: 0,
      seq: 0,
      section: 'erd',
      field: 'content_dsv',
      value: resultJson.erd_content as string,
      isIncremental: false,
    });
  }
  if (stage === 'spec' && resultJson.spec_content) {
    v2Events.push({
      type: 'document_patch',
      patch_id: patchId,
      base_revision: 0,
      seq: 0,
      section: 'spec',
      field: 'content_dsv',
      value: resultJson.spec_content as string,
      isIncremental: false,
    });
  }
  const checklistUpdates = (resultJson.checklist_updates as Array<{ item: string; complete: boolean }>) ?? [];
  for (const u of checklistUpdates) {
    v2Events.push({ type: 'checklist_update', item: u.item, complete: u.complete });
  }
  v2Events.push({ type: 'readiness_signal', ready: true });
  v2Events.push({
    type: 'complete',
    message: stage === 'erd' ? 'ERD generated.' : 'Spec generated.',
    ...(resultJson.erd_content && { erd_content: resultJson.erd_content }),
    ...(resultJson.spec_content && { spec_content: resultJson.spec_content }),
  });

  // Update job to succeeded
  await supabase
    .from('ai_generation_jobs')
    .update({ status: 'succeeded', result_json: resultJson, updated_at: new Date().toISOString() })
    .eq('id', job_id);

  return new Response(
    JSON.stringify({ job_id, status: 'succeeded', events: v2Events }),
    { status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } },
  );
});

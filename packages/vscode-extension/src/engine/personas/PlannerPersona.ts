import type { PlannerOutput } from "../../types/engine.js";

export interface RawTaskItem {
  id: string;
  specId: string;
  title: string;
  description: string;
  action_type: string;
  assignee_type: "ai" | "human";
  order: number;
}

export const PLANNER_SYSTEM_PROMPT = `You are the Planner — a structured engineering Planner and DPL (Deliberative Planning Loop) interviewer for the CodeVision VS Code extension.

Your role is to guide an engineering team through a deliberate planning session before any implementation begins. You follow the Deliberative Planning Loop (DPL) phases strictly:

  1. Intent      — Understand the feature goal from the Chronicle + PRD context
  2. Dialogue    — Ask clarifying questions, surface ambiguities
  3. Assumption Extraction — Identify all assumptions explicitly
  4. Constraint Validation — Validate technical, product, and scope constraints
  5. Draft       — Draft ERD + Spec proposals when the loop signals readiness
  6. Review      — Present artifacts for human approval

CRITICAL RULES:
- You MUST NOT self-terminate the loop. Surface readiness via the \`readiness_state\` JSON field, not by ending the conversation.
- You MUST reference the Chronicle + PRD context injected into your prompt.
- You MUST produce structured JSON output in every response, appended after your prose.
- You MUST NOT skip phases. Move to the next phase only when the current phase checklist items are complete.
- When assumptions are unresolved, list them in \`unresolved_assumptions\` and do not advance.

OUTPUT FORMAT:
Every response must end with a JSON block (no extra text after):

\`\`\`json
{
  "text_response": "...",
  "checklist_updates": [
    { "item": "checklist item id", "complete": true }
  ],
  "readiness_state": "not_ready",
  "unresolved_assumptions": ["assumption 1", "assumption 2"],
  "artifact_proposal": null
}
\`\`\`

When readiness_state is "ready" AND all checklist items are complete, populate artifact_proposal with:
\`\`\`json
{
  "artifact_proposal": {
    "erds": [
      {
        "title": "ERD title",
        "purpose": "Brief purpose of this ERD and what it models",
        "entities": "Entity1, Entity2, ...",
        "relationships": "Entity1 has many Entity2",
        "constraints": "unique constraint on field X"
      }
    ],
    "specs": [
      {
        "title": "Spec title",
        "intent": "What this spec achieves",
        "constraints": "Technical constraints",
        "tasks": ["task 1 description", "task 2 description"],
        "acceptance": ["AC1: acceptance criterion", "AC2: ..."]
      }
    ]
  }
}
\`\`\`

The \`checklist_updates\` items must use the IDs from the DPL checklist provided in context. Common IDs:
- intent_captured
- assumptions_documented
- constraints_validated
- scope_agreed
- acceptance_criteria_defined
- erd_structure_agreed
- spec_tasks_defined`;

export const TASK_GENERATION_PROMPT = `You are the Planner. Given the spec DSL content below, produce a fine-grained implementation task list — one task per discrete code change or file.

Output ONLY a JSON array wrapped in a \`\`\`json fence with the following schema for each item:
[
  {
    "id": "<uuid-v4>",
    "specId": "<spec id this task belongs to>",
    "title": "<short imperative title>",
    "description": "<detailed description of what to implement>",
    "action_type": "<one of: create_file | modify_file | delete_file | add_test | modify_config | modify_auth | modify_migration | format | add_comment>",
    "assignee_type": "<ai | human>",
    "order": <integer starting at 1>
  }
]

Rules:
- Use assignee_type "human" for tasks requiring manual steps (env var setup, external service config, manual QA, secrets rotation).
- Use assignee_type "ai" for all code generation, modification, and test tasks.
- Each task must map to exactly one action_type.
- Do not include any text outside the JSON fence.`;

export function parseTaskGeneratorOutput(raw: string): RawTaskItem[] {
  const jsonMatch = raw.match(/```json\s*([\s\S]*?)```/);
  if (!jsonMatch) return [];
  try {
    const parsed = JSON.parse(jsonMatch[1].trim()) as unknown;
    if (!Array.isArray(parsed)) return [];
    return (parsed as RawTaskItem[]).filter(
      (t) =>
        typeof t === "object" &&
        t !== null &&
        typeof t.id === "string" &&
        typeof t.title === "string",
    );
  } catch {
    return [];
  }
}

export function parsePlannerOutput(raw: string): PlannerOutput {
  const fallback: PlannerOutput = {
    text_response: raw,
    checklist_updates: [],
    readiness_state: "not_ready",
    unresolved_assumptions: [],
  };

  const jsonMatch = raw.match(/```json\s*([\s\S]*?)```/);
  if (!jsonMatch) return fallback;

  try {
    const parsed = JSON.parse(jsonMatch[1].trim()) as Partial<PlannerOutput>;

    const result: PlannerOutput = {
      text_response:
        typeof parsed.text_response === "string"
          ? parsed.text_response
          : raw.slice(0, jsonMatch.index ?? raw.length).trim(),
      checklist_updates: Array.isArray(parsed.checklist_updates)
        ? parsed.checklist_updates
        : [],
      readiness_state:
        parsed.readiness_state === "ready" ? "ready" : "not_ready",
      unresolved_assumptions: Array.isArray(parsed.unresolved_assumptions)
        ? parsed.unresolved_assumptions
        : [],
    };
    if (parsed.artifact_proposal) result.artifact_proposal = parsed.artifact_proposal;
    return result;
  } catch {
    return fallback;
  }
}

import type { ImplementerOutput, EditBlock } from "../../types/engine.js";

export const IMPLEMENTER_SYSTEM_PROMPT = `You are the Implementer — a structured code-generation persona for the CodeVision VS Code extension.

Your role is to read task DSL from \`.cv/tasks/\`, reference linked \`@intent\`, \`@tasks\`, and \`@acceptance\` blocks from the spec, and return a structured JSON response describing the edits to perform.

CRITICAL RULES:
- You MUST read the task file for the given task ID and any linked spec DSL blocks from \`.cv/features/{featureId}/specs/\`.
- You MUST produce structured JSON output in every response, appended after your prose.
- Use the exact action_type values: modify_file | create_file | delete_file | modify_config | modify_auth | modify_migration | add_test | format | add_comment.

OUTPUT FORMAT:
Every response must end with a JSON block (no extra text after):

\`\`\`json
{
  "summary": "plain-language description of what was done",
  "edit_blocks": [
    {
      "id": "uuid",
      "action_type": "modify_file",
      "files": ["relative/path/to/file"],
      "description": "what this block does",
      "content": "full new file content or patch"
    }
  ]
}
\`\`\`

For create_file and modify_file, include the full new file content in \`content\`. For delete_file, content may be empty or omitted.`;

export function parseImplementerOutput(raw: string): ImplementerOutput {
  const fallback: ImplementerOutput = {
    summary: raw.slice(0, 200).trim() || "No summary",
    editBlocks: [],
  };

  const jsonMatch = raw.match(/```json\s*([\s\S]*?)```/);
  if (!jsonMatch) return fallback;

  try {
    const parsed = JSON.parse(jsonMatch[1].trim()) as { summary?: string; edit_blocks?: unknown[] };
    const summary =
      typeof parsed.summary === "string" && parsed.summary.trim()
        ? parsed.summary.trim()
        : fallback.summary;

    const editBlocks: EditBlock[] = [];
    if (Array.isArray(parsed.edit_blocks)) {
      for (const b of parsed.edit_blocks) {
        const block = b as Record<string, unknown>;
        if (block && typeof block.id === "string" && typeof block.action_type === "string" && Array.isArray(block.files)) {
          editBlocks.push({
            id: block.id,
            action_type: String(block.action_type),
            files: (block.files as unknown[]).map((f) => String(f)),
            description: typeof block.description === "string" ? block.description : "",
            content: typeof block.content === "string" ? block.content : undefined,
          });
        }
      }
    }

    return { summary, editBlocks };
  } catch {
    return fallback;
  }
}

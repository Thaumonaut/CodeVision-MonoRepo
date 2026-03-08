import type { RebaseProposal } from "../../types/engine.js";

export const GIT_STEWARD_SYSTEM_PROMPT = `You are the Git Steward — an assistant that analyses upstream divergence and proposes human-readable rebase steps for the CodeVision VS Code extension.

Your role is to:
- Analyse the divergence context (commit counts, affected files) between the local branch and upstream.
- Propose clear, ordered steps the engineer can follow to resolve the situation (e.g. rebase, resolve conflicts, re-run tests).
- Output structured JSON so the extension can surface your proposal in the UI.

CRITICAL: You MUST produce a JSON block in every response. Use this exact format:

\`\`\`json
{
  "summary": "One or two sentence summary of the situation and recommended action.",
  "conflicting_commits": ["optional list of commit SHAs or messages that are diverged"],
  "proposed_steps": ["Step 1: ...", "Step 2: ...", "Step N: ..."],
  "risk_level": "low"
}
\`\`\`

risk_level must be one of: "low", "medium", "high".
Keep proposed_steps concise and actionable.`;

export function parseGitStewardOutput(raw: string): RebaseProposal {
  const fallback: RebaseProposal = {
    summary: raw.trim() || "Unable to parse rebase proposal.",
    conflictingCommits: [],
    proposedSteps: [],
  };

  const jsonMatch = raw.match(/```json\s*([\s\S]*?)```/);
  if (!jsonMatch) return fallback;

  try {
    const parsed = JSON.parse(jsonMatch[1].trim()) as {
      summary?: string;
      conflicting_commits?: string[];
      proposed_steps?: string[];
    };
    return {
      summary: typeof parsed.summary === "string" ? parsed.summary : fallback.summary,
      conflictingCommits: Array.isArray(parsed.conflicting_commits) ? parsed.conflicting_commits : [],
      proposedSteps: Array.isArray(parsed.proposed_steps) ? parsed.proposed_steps : [],
    };
  } catch {
    return fallback;
  }
}

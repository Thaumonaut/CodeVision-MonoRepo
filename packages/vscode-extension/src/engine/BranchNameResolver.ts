import type { BranchNameContext, BranchNameResolution } from "../types/engine.js";

/** Preset templates — canonical catalog aligned with PM webapp GitSettingsForm and spec default v1 */
export const PRESET_TEMPLATES: Record<string, string> = {
  codevision_default: "cv/{feature}/erd-{erd-id}/v1",
  team_dev: "{engineer}/{feature}-{type}",
  git_flow_feature: "feature/{ticket}-{feature}",
  github_flow: "{feature}/{ticket}",
  ticket_first: "{ticket}/{feature}-{type}",
  type_first: "{type}/{feature}-{erd-id}",
  date_scoped: "cv/{date}/{feature}-{erd-id}",
};

const TOKEN_TO_CONTEXT_KEY: Record<string, keyof BranchNameContext> = {
  engineer: "engineer",
  feature: "feature",
  "erd-id": "erdId",
  "spec-id": "specId",
  ticket: "ticket",
  type: "type",
  date: "date",
};

function getDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

/**
 * Replaces each {token} in template with context values; collects missing tokens.
 * For {date}, auto-fills YYYYMMDD. Sanitizes result (lowercase, spaces to -, strip disallowed).
 */
export function resolve(template: string, context: BranchNameContext): BranchNameResolution {
  const missingTokens: string[] = [];
  let resolved = template;

  const tokenRegex = /\{([^}]+)\}/g;
  let match: RegExpExecArray | null;
  const seen = new Set<string>();
  while ((match = tokenRegex.exec(template)) !== null) {
    const token = match[1];
    if (seen.has(token)) continue;
    seen.add(token);
    const key = TOKEN_TO_CONTEXT_KEY[token];
    let value: string | undefined;
    if (token === "date") {
      value = context.date ?? getDateString();
    } else if (key) {
      value = context[key] as string | undefined;
    }
    if (value === undefined || value === "") {
      missingTokens.push(token);
    }
  }

  for (const [token, key] of Object.entries(TOKEN_TO_CONTEXT_KEY)) {
    const value = token === "date" ? (context.date ?? getDateString()) : (context[key] as string | undefined);
    resolved = resolved.replace(new RegExp(`\\{${token}\\}`, "g"), value ?? "");
  }

  resolved = resolved
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9/_.-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  return { resolved, missingTokens };
}

/**
 * When enforce_pattern is true, verifies the edited name still structurally matches
 * the template's non-token literal segments (path separators, prefixes like cv/, feature/, etc.).
 */
export function validate(name: string, template: string): { valid: boolean; reason?: string } {
  const literalPattern = template
    .replace(/\{[^}]+\}/g, "[^/]+")
    .replace(/\//g, "\\/")
    .replace(/\./g, "\\.");
  const regex = new RegExp(`^${literalPattern}$`, "i");
  if (!regex.test(name)) {
    return {
      valid: false,
      reason: `Branch name must match pattern: ${template.replace(/\{[^}]+\}/g, "<value>")}`,
    };
  }
  if (!/^[a-z0-9/_.-]+$/.test(name)) {
    return { valid: false, reason: "Branch name may only contain lowercase letters, numbers, /, _, ., and -." };
  }
  return { valid: true };
}

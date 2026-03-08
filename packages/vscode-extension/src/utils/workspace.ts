import * as fs from "fs";
import * as path from "path";

/**
 * Returns true if the given workspace root contains a `.cv/` directory
 * (and optionally a `.cv/config.yaml`), indicating a CodeVision-enabled repo.
 */
export async function isCVWorkspace(workspaceRoot: string): Promise<boolean> {
  const cvDir = path.join(workspaceRoot, ".cv");
  try {
    await fs.promises.access(cvDir, fs.constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns the absolute path to the `.cv/` directory for the given workspace root.
 */
export function getCVRoot(workspaceRoot: string): string {
  return path.join(workspaceRoot, ".cv");
}

/**
 * Creates the standard `.cv/` directory tree required for CodeVision to operate.
 * All operations are idempotent — existing files are never overwritten.
 */
export async function ensureCVWorkspaceStructure(workspaceRoot: string, handoffId: string): Promise<void> {
  const cvRoot = path.join(workspaceRoot, ".cv");

  const dirs = [
    path.join(cvRoot, "handoffs", handoffId),
    path.join(cvRoot, "erds"),
    path.join(cvRoot, "specs"),
    path.join(cvRoot, "tasks"),
    path.join(cvRoot, "decisions"),
  ];

  for (const dir of dirs) {
    await fs.promises.mkdir(dir, { recursive: true });
  }

  const statePath = path.join(cvRoot, "state.json");
  try {
    await fs.promises.writeFile(
      statePath,
      JSON.stringify({ current_handoff_package_id: null, active_erd_id: null }, null, 2),
      { flag: "wx" },
    );
  } catch {
    // file already exists — do not overwrite
  }

  const configPath = path.join(cvRoot, "config.yaml");
  const defaultConfig = `# CodeVision workspace configuration
# See https://docs.codevision.dev/config for full reference

providers:
  primary: openai
  fallback: anthropic

policy_profile: balanced
`;
  try {
    await fs.promises.writeFile(configPath, defaultConfig, { flag: "wx" });
  } catch {
    // file already exists — do not overwrite
  }
}

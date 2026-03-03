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

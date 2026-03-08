import { randomUUID } from "node:crypto";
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

const defaultScaffoldConfig = `# CodeVision workspace configuration
# See https://docs.codevision.dev/config for full reference

providers:
  primary: openai
  fallback: anthropic

policy_profile: balanced
`;

/**
 * Creates the `.cv/` scaffold (config, features dir, decisions). Idempotent.
 * If featureId is provided, creates .cv/features/{featureId}/ and a starter meta.json.
 */
export async function createCVScaffold(
  workspaceRoot: string,
  featureId?: string,
  _projectName?: string,
): Promise<void> {
  const cvRoot = path.join(workspaceRoot, ".cv");
  await fs.promises.mkdir(path.join(cvRoot, "features"), { recursive: true });
  await fs.promises.mkdir(path.join(cvRoot, "decisions"), { recursive: true });

  const configPath = path.join(cvRoot, "config.yaml");
  try {
    await fs.promises.writeFile(configPath, defaultScaffoldConfig, { flag: "wx" });
  } catch {
    // already exists
  }

  const decisionLogPath = path.join(cvRoot, "decisions", "decision-log.md");
  try {
    await fs.promises.writeFile(decisionLogPath, "", { flag: "wx" });
  } catch {
    // already exists
  }

  if (featureId) {
    const featureDir = path.join(cvRoot, "features", featureId);
    await fs.promises.mkdir(path.join(featureDir, "specs"), { recursive: true });
    const metaPath = path.join(featureDir, "meta.json");
    const starterMeta = {
      sessionId: randomUUID(),
      featureId,
      projectId: "",
      orgId: "",
      currentStage: "chronicle",
      stageStatuses: {
        chronicle: "active",
        prd: "locked",
        erd: "locked",
        spec: "locked",
        tasks: "locked",
      },
      policyProfileSnapshot: "balanced",
      messages: [],
      createdAt: new Date().toISOString(),
    };
    try {
      await fs.promises.writeFile(metaPath, JSON.stringify(starterMeta, null, 2), { flag: "wx" });
    } catch {
      // already exists
    }
  }
}

import { promises as fs } from "node:fs";
import * as path from "node:path";
import type { AIRouter, PolicyEngine } from "../types/engine.js";
import type {
  PolicyProfile,
  ConsentTier,
  EditBlockWithTier,
  AIContext,
} from "../types/engine.js";
import { parseImplementerOutput } from "./personas/ImplementerPersona.js";

export interface TaskRunResult {
  taskId: string;
  summary: string;
  editBlocks: EditBlockWithTier[];
  tierResolution: ConsentTier;
  consentDecisions: { blockId: string; tier: ConsentTier; decision: import("../types/engine.js").ConsentDecision }[];
  policyProfile: PolicyProfile;
}

const MAX_PARSE_RETRIES = 2;

export class ImplementerPersonaService {
  constructor(
    private readonly aiRouter: AIRouter,
    private readonly policyEngine: PolicyEngine,
    private readonly workspaceRoot: string,
  ) {}

  async runTask(
    taskId: string,
    featureId: string,
    policyProfile: PolicyProfile,
  ): Promise<TaskRunResult> {
    const taskDsl = await this.readTaskDsl(taskId);
    const specContext = await this.readSpecContext(featureId);
    const prompt = this.buildPrompt(taskId, taskDsl, specContext);

    const context: AIContext = {
      workspaceRoot: this.workspaceRoot,
      additionalContext: { taskId, featureId, taskDsl, specContext },
    };

    let raw: string;
    let output: ReturnType<typeof parseImplementerOutput>;
    let attempts = 0;

    do {
      const response = await this.aiRouter.call("implementer", prompt, context);
      raw = response.content;
      output = parseImplementerOutput(raw);
      attempts++;
      if (output.editBlocks.length > 0) break;
    } while (attempts <= MAX_PARSE_RETRIES);

    const editBlocks = output.editBlocks;
    const tierResolution = this.policyEngine.resolveHighestTier(editBlocks);

    const consentDecisions: TaskRunResult["consentDecisions"] = [];
    const editBlocksWithTier: EditBlockWithTier[] = editBlocks.map((block) => {
      const tier = this.policyEngine.classifyActionTier(block.action_type);
      const decision = this.policyEngine.resolveConsentDecision(tier, policyProfile);
      consentDecisions.push({ blockId: block.id, tier, decision });
      return { ...block, tier, consentDecision: decision };
    });

    return {
      taskId,
      summary: output.summary,
      editBlocks: editBlocksWithTier,
      tierResolution,
      consentDecisions,
      policyProfile,
    };
  }

  private async readTaskDsl(taskId: string): Promise<string> {
    const tasksDir = path.join(this.workspaceRoot, ".cv", "tasks");
    const jsonPath = path.join(tasksDir, `${taskId}.json`);
    const mdPath = path.join(tasksDir, `${taskId}.md`);
    try {
      try {
        return await fs.readFile(jsonPath, "utf-8");
      } catch {
        return await fs.readFile(mdPath, "utf-8");
      }
    } catch {
      return "";
    }
  }

  private async readSpecContext(featureId: string): Promise<string> {
    const specsDir = path.join(this.workspaceRoot, ".cv", "features", featureId, "specs");
    let entries: string[];
    try {
      entries = await fs.readdir(specsDir);
    } catch {
      return "";
    }
    const mdFiles = entries.filter((e) => e.endsWith(".md"));
    const contents: string[] = [];
    for (const name of mdFiles) {
      try {
        const content = await fs.readFile(path.join(specsDir, name), "utf-8");
        contents.push(`--- ${name}\n${content}`);
      } catch {
        // skip
      }
    }
    return contents.join("\n\n");
  }

  private buildPrompt(taskId: string, taskDsl: string, specContext: string): string {
    return [
      `Task ID: ${taskId}`,
      "",
      "## Task DSL",
      taskDsl || "(no task file found)",
      "",
      "## Spec context (@intent, @tasks, @acceptance)",
      specContext || "(no spec context)",
      "",
      "Produce the implementation as a single JSON block with summary and edit_blocks (id, action_type, files, description, content).",
    ].join("\n");
  }
}

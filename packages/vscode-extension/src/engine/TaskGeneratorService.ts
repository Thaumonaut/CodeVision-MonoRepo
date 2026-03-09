import { promises as fs } from "node:fs";
import * as path from "node:path";
import type { AIRouter, PolicyEngine } from "../types/engine.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { TASK_GENERATION_PROMPT, parseTaskGeneratorOutput } from "./personas/PlannerPersona.js";
import type { WebviewBridge } from "../host/WebviewBridge.js";
import type { TaskSummary } from "../types/rpc.js";

export interface FeatureSessionRef {
  featureId: string;
  sessionId: string;
  policyProfileSnapshot: string;
  orgId?: string;
  projectId?: string;
}

export class TaskGeneratorService {
  constructor(
    private readonly aiRouter: AIRouter,
    private readonly policyEngine: PolicyEngine,
    private readonly supabase: SupabaseClient | null,
    private readonly workspaceRoot: string,
  ) {}

  async generateTasks(
    featureSessionId: string,
    handoffId: string,
    approvedSpecIds: string[],
    bridge: WebviewBridge,
    session: FeatureSessionRef,
  ): Promise<void> {
    const { featureId } = session;

    // If no spec IDs provided, discover all specs from the feature directory
    let specIds = approvedSpecIds;
    if (specIds.length === 0) {
      const specsDir = path.join(this.workspaceRoot, ".cv", "features", featureId, "specs");
      try {
        const entries = await fs.readdir(specsDir);
        specIds = entries
          .filter((e) => e.endsWith(".md"))
          .map((e) => e.replace(/\.spec\.md$/, "").replace(/\.md$/, ""));
      } catch {
        // no specs directory
      }
    }

    // Read spec files
    const specContents: string[] = [];
    for (const specId of specIds) {
      const specPath = path.join(
        this.workspaceRoot,
        ".cv",
        "features",
        featureId,
        "specs",
        `${specId}.spec.md`,
      );
      try {
        const content = await fs.readFile(specPath, "utf-8");
        specContents.push(`--- spec: ${specId}\n${content}`);
      } catch {
        // Try without .spec suffix
        const altPath = path.join(
          this.workspaceRoot,
          ".cv",
          "features",
          featureId,
          "specs",
          `${specId}.md`,
        );
        try {
          const content = await fs.readFile(altPath, "utf-8");
          specContents.push(`--- spec: ${specId}\n${content}`);
        } catch {
          // skip missing spec
        }
      }
    }

    const combinedSpecContent = specContents.join("\n\n");
    const prompt = `${TASK_GENERATION_PROMPT}\n\n## Spec Content\n\n${combinedSpecContent || "(no spec content found)"}`;

    let rawResponse = "";
    try {
      const response = await this.aiRouter.call("planner", prompt, {
        workspaceRoot: this.workspaceRoot,
        additionalContext: { featureSessionId, handoffId, specIds: approvedSpecIds },
      });
      rawResponse = response.content;
    } catch (err) {
      bridge.postMessage({
        type: "PLANNING_MESSAGE",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        role: "ai",
        content: `Task generation failed: ${err instanceof Error ? err.message : String(err)}`,
      });
      return;
    }

    const rawTasks = parseTaskGeneratorOutput(rawResponse);

    const tasks: TaskSummary[] = [];
    const tasksDir = path.join(this.workspaceRoot, ".cv", "tasks");
    await fs.mkdir(tasksDir, { recursive: true });

    for (const rawTask of rawTasks) {
      const consent_tier = this.policyEngine.classifyActionTier(rawTask.action_type);

      const taskSummary: TaskSummary = {
        id: rawTask.id,
        title: rawTask.title,
        status: "pending",
        specId: rawTask.specId,
        assignee_type: rawTask.assignee_type,
        consent_tier,
      };

      // Write .cv/tasks/{taskId}.md
      const mdContent = [
        `# Task: ${rawTask.title}`,
        "",
        `**ID:** ${rawTask.id}`,
        `**Spec:** ${rawTask.specId}`,
        `**Action Type:** ${rawTask.action_type}`,
        `**Consent Tier:** ${consent_tier}`,
        `**Assignee:** ${rawTask.assignee_type}`,
        `**Order:** ${rawTask.order}`,
        "",
        "## Description",
        rawTask.description,
      ].join("\n");

      const taskFilePath = path.join(tasksDir, `${rawTask.id}.md`);
      try {
        await fs.writeFile(taskFilePath, mdContent, "utf-8");
      } catch (err) {
        console.warn(`[TaskGeneratorService] Could not write task file for ${rawTask.id}:`, err);
      }

      // Insert into Supabase tasks table
      if (this.supabase) {
        try {
          await this.supabase.from("tasks").insert({
            id: rawTask.id,
            spec_id: rawTask.specId,
            title: rawTask.title,
            status: "todo",
            patch_summary: null,
            commit_sha: null,
            persona: "planner",
            created_at: new Date().toISOString(),
          });
        } catch (err) {
          console.warn(`[TaskGeneratorService] Supabase insert failed for task ${rawTask.id}:`, err);
        }
      }

      tasks.push(taskSummary);
    }

    bridge.postMessage({
      type: "TASKS_GENERATED",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      tasks,
    });

    bridge.postMessage({
      type: "STATE_UPDATE",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      dashboardState: {
        initialized: true,
        activeHandoffId: handoffId,
        taskListSummary: tasks,
      },
    });
  }
}

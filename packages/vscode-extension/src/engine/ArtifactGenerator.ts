import { promises as fs } from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { GitService } from "./GitService.js";
import type { ERDProposal, SpecProposal, PlanningSession } from "../types/engine.js";
import type { ERDSummary, SpecSummary } from "../types/rpc.js";

function parseDslBlocks(content: string, directives: string[]): Record<string, string> {
  const blocks: Record<string, string> = {};
  const lines = content.split("\n");
  let current: string | null = null;
  let acc: string[] = [];
  for (const line of lines) {
    const match = line.match(/^@(\w+)\s*$/);
    if (match) {
      const name = match[1];
      if (current && directives.includes(current)) {
        blocks[current] = acc.join("\n").trim();
      }
      acc = [];
      current = directives.includes(name) ? name : null;
    } else if (current) {
      acc.push(line);
    }
  }
  if (current && directives.includes(current)) {
    blocks[current] = acc.join("\n").trim();
  }
  return blocks;
}

export class ArtifactGenerator {
  private readonly supabase: SupabaseClient | null = null;

  constructor(
    private readonly gitService: GitService,
    private readonly authToken: string | null,
  ) {
    if (authToken) {
      const cfg = vscode.workspace.getConfiguration("codevision");
      const url = cfg.get<string>("supabaseUrl") ?? "";
      const anonKey = cfg.get<string>("supabaseAnonKey") ?? "";
      if (url && anonKey) {
        this.supabase = createClient(url, anonKey, {
          global: { headers: { Authorization: `Bearer ${authToken}` } },
        });
      }
    }
  }

  async generate(
    session: PlanningSession,
    artifactProposal: { erds: ERDProposal[]; specs: SpecProposal[] },
  ): Promise<{ erds: ERDSummary[]; specs: SpecSummary[] }> {
    const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";

    const erdSummaries: ERDSummary[] = [];
    const specSummaries: SpecSummary[] = [];

    for (const erdProposal of artifactProposal.erds) {
      const erdId = crypto.randomUUID();
      const erdFilePath = `.cv/erds/${erdId}.md`;
      const absErdPath = path.join(workspaceRoot, erdFilePath);

      const erdContent = [
        `@erd ${erdId}`,
        `@version 1.0`,
        `@chronicle ${session.chronicleId}`,
        `@prd ${session.prdId}`,
        `@handoff ${session.handoffVersion}`,
        ``,
        `# ${erdProposal.title}`,
        ``,
        `@purpose`,
        erdProposal.purpose ?? "",
        ``,
        `@entities`,
        erdProposal.entities,
        ``,
        `@relationships`,
        erdProposal.relationships,
        ``,
        `@constraints`,
        erdProposal.constraints,
      ].join("\n");

      await fs.mkdir(path.dirname(absErdPath), { recursive: true });
      await fs.writeFile(absErdPath, erdContent, "utf-8");

      if (this.supabase) {
        const { error: erdInsertErr } = await this.supabase.from("erds").insert({
          id: erdId,
          handoff_id: session.handoffId,
          title: erdProposal.title,
          file_path: erdFilePath,
          status: "draft",
        });
        if (erdInsertErr) console.warn("[CodeVision] ArtifactGenerator: failed to insert ERD:", erdInsertErr);
      }

      await this.gitService.commitFiles(
        [{ path: erdFilePath, content: erdContent }],
        `cv: generate erd ${erdId}`,
      ).catch(err => {
        console.warn("[CodeVision] ArtifactGenerator: failed to commit ERD:", err);
      });

      const erdBlocks = parseDslBlocks(erdContent, ["purpose", "entities", "relationships", "constraints"]);
      erdSummaries.push({
        erdId,
        title: erdProposal.title,
        filePath: erdFilePath,
        status: "draft",
        dslBlocks: {
          purpose: erdBlocks.purpose,
          entities: erdBlocks.entities,
          relationships: erdBlocks.relationships,
        },
      });

      for (const specProposal of artifactProposal.specs) {
        const specId = crypto.randomUUID();
        const specFilePath = `.cv/specs/${specId}.md`;
        const absSpecPath = path.join(workspaceRoot, specFilePath);

        const taskLines = specProposal.tasks.map((t, i) => {
          const taskId = crypto.randomUUID().slice(0, 8);
          return `  - task: ${taskId} ${t}`;
        }).join("\n");

        const acceptanceLines = specProposal.acceptance.map((ac, i) => `  AC${i + 1}: ${ac}`).join("\n");

        const specContent = [
          `@spec ${specId}`,
          `@version 1.0`,
          `@erd ${erdId}`,
          `@status draft`,
          ``,
          `# ${specProposal.title}`,
          ``,
          `@intent`,
          specProposal.intent,
          ``,
          `@constraints`,
          specProposal.constraints,
          ``,
          `@tasks`,
          taskLines,
          ``,
          `@acceptance`,
          acceptanceLines,
        ].join("\n");

        await fs.mkdir(path.dirname(absSpecPath), { recursive: true });
        await fs.writeFile(absSpecPath, specContent, "utf-8");

        if (this.supabase) {
          const { error: specInsertErr } = await this.supabase.from("specs").insert({
            id: specId,
            erd_id: erdId,
            handoff_id: session.handoffId,
            title: specProposal.title,
            file_path: specFilePath,
            status: "draft",
          });
          if (specInsertErr) console.warn("[CodeVision] ArtifactGenerator: failed to insert spec:", specInsertErr);
        }

        await this.gitService.commitFiles(
          [{ path: specFilePath, content: specContent }],
          `cv: generate spec ${specId}`,
        ).catch(err => {
          console.warn("[CodeVision] ArtifactGenerator: failed to commit spec:", err);
        });

        const specBlocks = parseDslBlocks(specContent, ["intent", "constraints", "tasks", "acceptance"]);
        specSummaries.push({
          specId,
          title: specProposal.title,
          filePath: specFilePath,
          status: "draft",
          dslBlocks: {
            intent: specBlocks.intent,
            constraints: specBlocks.constraints,
            tasks: specBlocks.tasks,
            acceptance: specBlocks.acceptance,
          },
        });
      }
    }

    return { erds: erdSummaries, specs: specSummaries };
  }
}

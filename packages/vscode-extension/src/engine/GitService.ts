import { execFile } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { promisify } from "util";
import * as vscode from "vscode";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  GitService as IGitService,
  HandoffFile,
  BranchStatus,
  DivergenceReport,
  BranchLifecycleState,
  BranchStateFile,
  CommitTraceMetadata,
  BranchNameContext,
} from "../types/engine.js";
import { resolve as resolveBranchName, validate as validateBranchName } from "./BranchNameResolver.js";

const execFileAsync = promisify(execFile);

/** Optional callback for governed branch creation: host emits BRANCH_NAME_PROPOSAL and resolves with user input. */
export type BranchNameConfirmationResult =
  | { confirmedName: string; tokenValues?: Record<string, string> }
  | { cancelled: true };

export type BranchNameConfirmationHandler = (proposal: {
  proposed: string;
  missingTokens: string[];
  enforcePattern: boolean;
  enforcementError?: string;
}) => Promise<BranchNameConfirmationResult>;

export class GitService implements IGitService {
  private branchNameConfirmation: BranchNameConfirmationHandler | null = null;
  private supabase: SupabaseClient | null = null;

  setSupabaseClient(client: SupabaseClient | null): void {
    this.supabase = client;
  }

  setBranchNameConfirmationHandler(handler: BranchNameConfirmationHandler | null): void {
    this.branchNameConfirmation = handler;
  }
  private getWorkspaceRoot(): string {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!root) {
      throw new Error("No open workspace folder found. Open a repository in VS Code to use CodeVision git operations.");
    }
    return root;
  }

  private async execGit(args: string[], cwd: string): Promise<string> {
    const { stdout } = await execFileAsync("git", args, { cwd });
    return stdout.trim();
  }

  async branchExists(branchName: string): Promise<boolean> {
    const cwd = this.getWorkspaceRoot();
    const localResult = await this.execGit(["branch", "--list", branchName], cwd);
    if (localResult.length > 0) {
      return true;
    }
    try {
      const remoteResult = await this.execGit(["ls-remote", "--heads", "origin", branchName], cwd);
      return remoteResult.length > 0;
    } catch {
      return false;
    }
  }

  async getCurrentBranch(): Promise<string> {
    const cwd = this.getWorkspaceRoot();
    return this.execGit(["rev-parse", "--abbrev-ref", "HEAD"], cwd);
  }

  async createERDBranch(featureSlug: string, erdId: string, handoffVersion: number): Promise<string> {
    const cwd = this.getWorkspaceRoot();
    const branchName = `cv/${featureSlug}/erd-${erdId}/v${handoffVersion}`;

    const exists = await this.branchExists(branchName);
    if (exists) {
      await this.execGit(["checkout", branchName], cwd);
      return branchName;
    }

    const confirm = await vscode.window.showWarningMessage(
      `CodeVision will create a new git branch:\n\n  ${branchName}\n\nThis branch will be checked out in your current workspace.`,
      { modal: true },
      "Create Branch",
      "Cancel",
    );
    if (confirm !== "Create Branch") {
      throw new Error("Branch creation cancelled by user.");
    }

    try {
      await this.execGit(["fetch", "origin"], cwd);
    } catch {
      // best-effort; swallow network errors
    }

    await this.execGit(["checkout", "-b", branchName], cwd);
    return branchName;
  }

  async commitFiles(files: Array<{ path: string; content: string }>, message: string): Promise<string> {
    const cwd = this.getWorkspaceRoot();
    const fileList = files.map((f) => `  • ${f.path}`).join("\n");

    const confirm = await vscode.window.showWarningMessage(
      `CodeVision will stage and commit the following files:\n\n${fileList}\n\nCommit message: "${message}"`,
      { modal: true },
      "Commit Files",
      "Cancel",
    );
    if (confirm !== "Commit Files") {
      throw new Error("Commit cancelled by user.");
    }

    for (const file of files) {
      const absPath = path.join(cwd, file.path);
      await fs.promises.mkdir(path.dirname(absPath), { recursive: true });
      await fs.promises.writeFile(absPath, file.content, "utf8");
    }

    const filePaths = files.map((f) => f.path);
    await this.execGit(["add", ...filePaths], cwd);
    await this.execGit(["commit", "-m", message], cwd);

    return this.execGit(["rev-parse", "HEAD"], cwd);
  }

  async commitHandoffFiles(handoffId: string, files: HandoffFile[]): Promise<string> {
    return this.commitFiles(files, `cv: activate handoff ${handoffId}`);
  }

  async getCurrentBranchStatus(): Promise<BranchStatus> {
    const cwd = this.getWorkspaceRoot();
    const name = await this.getCurrentBranch();
    const porcelain = await this.execGit(["status", "--porcelain"], cwd);
    const isClean = porcelain.length === 0;

    let ahead = 0;
    let behind = 0;
    try {
      const aheadStr = await this.execGit(["rev-list", "--count", "@{u}..HEAD"], cwd);
      const behindStr = await this.execGit(["rev-list", "--count", "HEAD..@{u}"], cwd);
      ahead = parseInt(aheadStr, 10) || 0;
      behind = parseInt(behindStr, 10) || 0;
    } catch {
      // no upstream configured — leave as 0
    }

    return { name, isClean, ahead, behind };
  }

  async detectDivergence(): Promise<DivergenceReport> {
    const cwd = this.getWorkspaceRoot();
    let hasDivergence = false;
    try {
      const countStr = await this.execGit(["rev-list", "--left-right", "--count", "HEAD...@{u}"], cwd);
      const parts = countStr.split(/\s+/);
      const behind = parseInt(parts[1] ?? "0", 10);
      hasDivergence = behind > 0;
    } catch {
      hasDivergence = false;
    }

    return {
      hasDivergence,
      affectedTaskIds: [],
      divergedFiles: [],
    };
  }

  // -------------------------------------------------------------------------
  // Branch lifecycle state (T15)
  // -------------------------------------------------------------------------

  private branchStatePath(featureId: string): string {
    const root = this.getWorkspaceRoot();
    return path.join(root, ".cv", "features", featureId, "branch-state.json");
  }

  async readBranchState(featureId: string): Promise<BranchStateFile | null> {
    const filePath = this.branchStatePath(featureId);
    try {
      const raw = await fs.promises.readFile(filePath, "utf8");
      const data = JSON.parse(raw) as BranchStateFile;
      if (data.featureId && data.branchName && data.state && data.updatedAt) return data;
    } catch {
      // not found or invalid
    }
    return null;
  }

  private static ALLOWED_TRANSITIONS: Record<BranchLifecycleState, BranchLifecycleState[]> = {
    pending: ["activating"],
    activating: ["active", "failed"],
    active: ["reconciling", "merged"],
    reconciling: ["active", "failed"],
    merged: [],
    failed: ["activating", "pending"],
  };

  async transitionBranchState(
    featureId: string,
    newState: BranchLifecycleState,
    branchNameOverride?: string,
  ): Promise<void> {
    const filePath = this.branchStatePath(featureId);
    const dir = path.dirname(filePath);
    const current = await this.readBranchState(featureId);
    const fromState = current?.state ?? "pending";
    const allowed = GitService.ALLOWED_TRANSITIONS[fromState];
    if (!allowed?.includes(newState)) {
      throw new Error(`Invalid branch state transition: ${fromState} -> ${newState}`);
    }
    const branchName =
      branchNameOverride ?? current?.branchName ?? (await this.getCurrentBranch());
    const stateFile: BranchStateFile = {
      featureId,
      branchName,
      state: newState,
      updatedAt: new Date().toISOString(),
    };
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(filePath, JSON.stringify(stateFile, null, 2), "utf8");
  }

  // -------------------------------------------------------------------------
  // Governed branch creation (T15)
  // -------------------------------------------------------------------------

  async createGovernedBranch(
    featureId: string,
    context: BranchNameContext,
    orgTemplate: string,
    enforcePattern: boolean,
  ): Promise<string> {
    let resolved = resolveBranchName(orgTemplate, context);
    let confirmedName: string;

    for (;;) {
      if (this.branchNameConfirmation) {
        const result = await this.branchNameConfirmation({
          proposed: resolved.resolved,
          missingTokens: resolved.missingTokens,
          enforcePattern,
        });
        if (result && "cancelled" in result && result.cancelled) {
          throw new Error("Branch name confirmation cancelled by user.");
        }
        confirmedName = result.confirmedName;
        if (result.tokenValues && Object.keys(result.tokenValues).length > 0) {
          context = { ...context, ...result.tokenValues };
          resolved = resolveBranchName(orgTemplate, context);
          continue;
        }
      } else {
        confirmedName = resolved.resolved;
      }

      if (enforcePattern) {
        const validation = validateBranchName(confirmedName, orgTemplate);
        if (!validation.valid) {
          if (this.branchNameConfirmation) {
            const result = await this.branchNameConfirmation({
              proposed: resolved.resolved,
              missingTokens: resolved.missingTokens,
              enforcePattern,
              enforcementError: validation.reason,
            });
            if (result && "cancelled" in result && result.cancelled) {
              throw new Error("Branch name confirmation cancelled by user.");
            }
            confirmedName = result.confirmedName;
            if (result.tokenValues && Object.keys(result.tokenValues).length > 0) {
              context = { ...context, ...result.tokenValues };
              resolved = resolveBranchName(orgTemplate, context);
            }
            continue;
          }
          throw new Error(validation.reason ?? "Branch name validation failed");
        }
      }
      break;
    }

    const cwd = this.getWorkspaceRoot();
    await this.transitionBranchState(featureId, "activating", confirmedName);

    try {
      const exists = await this.branchExists(confirmedName);
      if (exists) {
        await this.execGit(["checkout", confirmedName], cwd);
      } else {
        try {
          await this.execGit(["fetch", "origin"], cwd);
        } catch {
          // best-effort
        }
        await this.execGit(["checkout", "-b", confirmedName], cwd);
      }
      await this.transitionBranchState(featureId, "active", confirmedName);
      return confirmedName;
    } catch (err) {
      await this.transitionBranchState(featureId, "failed").catch(() => {});
      throw err;
    }
  }

  // -------------------------------------------------------------------------
  // Commit with trace metadata (T15)
  // -------------------------------------------------------------------------

  /**
   * Builds an apply plan from edit blocks (all action types including delete and multi-file).
   * Pre-validates that deletes target existing files and write parents exist.
   * Applies all writes then all deletes, stages, and commits. Rejects if any block cannot be applied.
   */
  async applyAndCommitTaskEdits(
    blocks: Array<{ id: string; action_type: string; files: string[]; content?: string }>,
    baseMessage: string,
    trace: CommitTraceMetadata,
  ): Promise<string> {
    const required: (keyof CommitTraceMetadata)[] = [
      "chronicleId",
      "prdId",
      "erdId",
      "specId",
      "taskId",
      "engineerId",
      "policyProfile",
    ];
    for (const key of required) {
      const value = trace[key];
      if (value === undefined || value === null || String(value).trim() === "") {
        throw new Error(`Task commit requires trace field "${key}".`);
      }
    }

    if (blocks.length === 0) {
      throw new Error("Cannot apply empty edit block list; at least one block is required.");
    }

    const cwd = this.getWorkspaceRoot();
    const writes: Array<{ path: string; content: string }> = [];
    const deletes: string[] = [];

    for (const block of blocks) {
      if (block.action_type === "delete_file") {
        for (const filePath of block.files) {
          if (filePath.trim()) deletes.push(filePath);
        }
      } else {
        const content = block.content ?? "";
        if (block.files.length === 0 && content !== "") {
          throw new Error(`Edit block ${block.id}: write block has no files path. Cannot apply.`);
        }
        for (const filePath of block.files) {
          if (filePath.trim()) writes.push({ path: filePath, content });
        }
      }
    }

    for (const filePath of deletes) {
      const absPath = path.join(cwd, filePath);
      try {
        await fs.promises.access(absPath);
      } catch {
        throw new Error(`Edit block cannot be applied: file to delete does not exist: ${filePath}`);
      }
    }

    for (const { path: filePath } of writes) {
      const absPath = path.join(cwd, filePath);
      const dir = path.dirname(absPath);
      await fs.promises.mkdir(dir, { recursive: true });
    }

    for (const file of writes) {
      const absPath = path.join(cwd, file.path);
      await fs.promises.writeFile(absPath, file.content, "utf8");
    }

    const writePaths = writes.map((f) => f.path);
    if (writePaths.length > 0) await this.execGit(["add", ...writePaths], cwd);
    if (deletes.length > 0) {
      await this.execGit(["rm", ...deletes], cwd);
    }

    const trailers = [
      `cv-chronicle-id: ${trace.chronicleId}`,
      `cv-prd-id: ${trace.prdId}`,
      `cv-erd-id: ${trace.erdId}`,
      `cv-spec-id: ${trace.specId}`,
      `cv-task-id: ${trace.taskId}`,
      `cv-engineer-id: ${trace.engineerId}`,
      `cv-policy-profile: ${trace.policyProfile}`,
    ].join("\n");
    const fullMessage = `${baseMessage}\n\n${trailers}`;
    await this.execGit(["commit", "-m", fullMessage], cwd);
    return this.execGit(["rev-parse", "HEAD"], cwd);
  }

  async commitTaskFiles(
    files: Array<{ path: string; content: string }>,
    baseMessage: string,
    trace: CommitTraceMetadata,
  ): Promise<string> {
    const required: (keyof CommitTraceMetadata)[] = [
      "chronicleId",
      "prdId",
      "erdId",
      "specId",
      "taskId",
      "engineerId",
      "policyProfile",
    ];
    for (const key of required) {
      const value = trace[key];
      if (value === undefined || value === null || String(value).trim() === "") {
        const msg = `Task commit requires trace field "${key}". Use commitTaskFiles only for approved-task commits with full CommitTraceMetadata.`;
        console.error(`[CodeVision] GitService.commitTaskFiles: ${msg}`);
        throw new Error(msg);
      }
    }

    const cwd = this.getWorkspaceRoot();
    const trailers = [
      `cv-chronicle-id: ${trace.chronicleId}`,
      `cv-prd-id: ${trace.prdId}`,
      `cv-erd-id: ${trace.erdId}`,
      `cv-spec-id: ${trace.specId}`,
      `cv-task-id: ${trace.taskId}`,
      `cv-engineer-id: ${trace.engineerId}`,
      `cv-policy-profile: ${trace.policyProfile}`,
    ].join("\n");
    const fullMessage = `${baseMessage}\n\n${trailers}`;

    for (const file of files) {
      const absPath = path.join(cwd, file.path);
      await fs.promises.mkdir(path.dirname(absPath), { recursive: true });
      await fs.promises.writeFile(absPath, file.content, "utf8");
    }

    const filePaths = files.map((f) => f.path);
    await this.execGit(["add", ...filePaths], cwd);
    await this.execGit(["commit", "-m", fullMessage], cwd);
    return this.execGit(["rev-parse", "HEAD"], cwd);
  }

  /** Updates task status to 'done' in Supabase after a successful commit. No-op if Supabase client is not set. */
  async updateTaskStatus(taskId: string): Promise<void> {
    if (!this.supabase) return;
    await this.supabase.from("tasks").update({ status: "done" }).eq("id", taskId);
  }

  // -------------------------------------------------------------------------
  // Rebase detection and apply (T15)
  // -------------------------------------------------------------------------

  async checkDivergence(featureId: string): Promise<DivergenceReport> {
    const report = await this.detectDivergence();
    if (report.hasDivergence) {
      const cwd = this.getWorkspaceRoot();
      try {
        const out = await this.execGit(["diff", "--name-only", "HEAD...@{u}"], cwd);
        report.divergedFiles = out ? out.split(/\n/).filter(Boolean) : [];
      } catch {
        report.divergedFiles = [];
      }
    }
    return report;
  }

  async applyRebase(featureId: string): Promise<void> {
    const cwd = this.getWorkspaceRoot();
    try {
      await this.execGit(["rebase", "@{u}"], cwd);
      const state = await this.readBranchState(featureId);
      if (state?.state === "reconciling") {
        await this.transitionBranchState(featureId, "active");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Rebase failed: ${msg}`);
    }
  }

  async writeDecisionLog(featureId: string, entry: string): Promise<void> {
    const root = this.getWorkspaceRoot();
    const logPath = path.join(root, ".cv", "decision-log.md");
    const timestamp = new Date().toISOString();
    const line = `\n## ${timestamp}\n\n${entry}\n`;
    await fs.promises.mkdir(path.dirname(logPath), { recursive: true });
    await fs.promises.appendFile(logPath, line, "utf8");
  }
}

import { execFile } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { promisify } from "util";
import * as vscode from "vscode";
import type { GitService as IGitService, HandoffFile, BranchStatus, DivergenceReport } from "../types/engine.js";

const execFileAsync = promisify(execFile);

export class GitService implements IGitService {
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
}

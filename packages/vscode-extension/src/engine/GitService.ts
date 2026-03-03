import type { GitService as IGitService, HandoffFile, BranchStatus, DivergenceReport } from "../types/engine.js";

export class GitService implements IGitService {
  async createERDBranch(featureSlug: string, erdId: string, handoffVersion: number): Promise<void> {
    console.log(`[CodeVision Engine] GitService.createERDBranch(${featureSlug}, ${erdId}, ${handoffVersion})`);
    throw new Error("Not implemented");
  }

  async commitHandoffFiles(handoffId: string, files: HandoffFile[]): Promise<string> {
    console.log(`[CodeVision Engine] GitService.commitHandoffFiles(${handoffId}, ${files.length} files)`);
    throw new Error("Not implemented");
  }

  async getCurrentBranchStatus(): Promise<BranchStatus> {
    console.log("[CodeVision Engine] GitService.getCurrentBranchStatus()");
    throw new Error("Not implemented");
  }

  async detectDivergence(): Promise<DivergenceReport> {
    console.log("[CodeVision Engine] GitService.detectDivergence()");
    throw new Error("Not implemented");
  }
}

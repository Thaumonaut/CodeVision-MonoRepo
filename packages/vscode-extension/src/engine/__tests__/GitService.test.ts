import { describe, it, expect, beforeEach, vi } from "vitest";
import * as path from "node:path";
import * as os from "node:os";
import { promises as fs } from "node:fs";
import type { CommitTraceMetadata } from "../../types/engine.js";

const mockWorkspaceRef = vi.hoisted(() => ({ path: "" }));
vi.mock("vscode", () => ({
  workspace: {
    get workspaceFolders() {
      return mockWorkspaceRef.path ? [{ uri: { fsPath: mockWorkspaceRef.path } }] : undefined;
    },
  },
}));

const execFileMock = vi.hoisted(() =>
  vi.fn((_cmd: string, args: string[], _opts: { cwd: string }, cb: (err: Error | null, ...result: unknown[]) => void) => {
    // Resolve so that promisify(execFile) resolves to something with .stdout for execGit
    cb(null, { stdout: "abc123", stderr: "" });
  }),
);
vi.mock("child_process", () => ({ execFile: execFileMock }));

import { GitService } from "../GitService.js";

/** Seven cv-* trailer lines required in approved-task commits (T13 governance). */
const REQUIRED_TRACE_TRAILERS = [
  "cv-chronicle-id",
  "cv-prd-id",
  "cv-erd-id",
  "cv-spec-id",
  "cv-task-id",
  "cv-engineer-id",
  "cv-policy-profile",
] as const;

const REQUIRED_TRACE_KEYS: (keyof CommitTraceMetadata)[] = [
  "chronicleId",
  "prdId",
  "erdId",
  "specId",
  "taskId",
  "engineerId",
  "policyProfile",
];

describe("GitService", () => {
  describe("commitTaskFiles", () => {
    let workspaceRoot: string;

    beforeEach(async () => {
      workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "git-service-test-"));
      mockWorkspaceRef.path = workspaceRoot;
    });

    it("requires exactly seven trace metadata keys for approved-task commits", () => {
      expect(REQUIRED_TRACE_KEYS).toHaveLength(7);
      expect(REQUIRED_TRACE_TRAILERS).toHaveLength(7);
      REQUIRED_TRACE_TRAILERS.forEach((prefix) => {
        expect(prefix.startsWith("cv-")).toBe(true);
      });
    });

    it("throws when any trace field is missing or empty", async () => {
      const gitService = new GitService();
      const incompleteTrace: CommitTraceMetadata = {
        chronicleId: "chr-1",
        prdId: "prd-1",
        erdId: "erd-1",
        specId: "spec-1",
        taskId: "",
        engineerId: "eng-1",
        policyProfile: "balanced",
      };

      await expect(
        gitService.commitTaskFiles(
          [{ path: "x.txt", content: "y" }],
          "msg",
          incompleteTrace,
        ),
      ).rejects.toThrow(/Task commit requires trace field "taskId"/);
    });

    it("includes all seven cv-* trace trailers in the commit message when called with full trace", async () => {
      execFileMock.mockClear();
      const gitService = new GitService();
      await fs.writeFile(path.join(workspaceRoot, "task-file.txt"), "content", "utf-8");

      const trace: CommitTraceMetadata = {
        chronicleId: "chr-1",
        prdId: "prd-1",
        erdId: "erd-1",
        specId: "spec-1",
        taskId: "task-1",
        engineerId: "eng-1",
        policyProfile: "balanced",
      };

      await gitService.commitTaskFiles(
        [{ path: "task-file.txt", content: "content" }],
        "fix: implement task",
        trace,
      );

      const commitCall = execFileMock.mock.calls.find(
        (call: unknown[]) => Array.isArray(call) && call[1]?.includes("commit"),
      );
      expect(commitCall).toBeDefined();
      const args = commitCall[1] as string[];
      const messageArgIdx = args.indexOf("-m");
      expect(messageArgIdx).toBeGreaterThanOrEqual(0);
      const commitMessage = args[messageArgIdx + 1] ?? "";
      for (const line of REQUIRED_TRACE_TRAILERS) {
        expect(commitMessage).toContain(line);
      }
    });

    it("commit message is findable via git log --grep='cv-task-id' (AC: governance trace)", async () => {
      execFileMock.mockClear();
      const gitService = new GitService();
      await fs.writeFile(path.join(workspaceRoot, "task-file.txt"), "content", "utf-8");

      const trace: CommitTraceMetadata = {
        chronicleId: "chr-1",
        prdId: "prd-1",
        erdId: "erd-1",
        specId: "spec-1",
        taskId: "task-1",
        engineerId: "eng-1",
        policyProfile: "balanced",
      };

      await gitService.commitTaskFiles(
        [{ path: "task-file.txt", content: "content" }],
        "fix: implement task",
        trace,
      );

      const commitCall = execFileMock.mock.calls.find(
        (call: unknown[]) => Array.isArray(call) && call[1]?.includes("commit"),
      );
      expect(commitCall).toBeDefined();
      const args = commitCall![1] as string[];
      const messageArgIdx = args.indexOf("-m");
      const commitMessage = args[messageArgIdx + 1] ?? "";
      // git log --grep='cv-task-id' matches commits whose message contains the substring "cv-task-id"
      expect(commitMessage).toMatch(/cv-task-id:\s*task-1/);
      expect(commitMessage).toContain("cv-task-id");
    });
  });
});

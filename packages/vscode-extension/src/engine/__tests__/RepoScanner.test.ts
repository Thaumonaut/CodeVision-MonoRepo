import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { RepoScanner } from "../RepoScanner.js";

describe("RepoScanner", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "repo-scanner-"));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  });

  describe("gitignore semantics", () => {
    it("excludes files matching wildcard patterns", async () => {
      await fs.writeFile(
        path.join(tmpDir, ".gitignore"),
        "*.log\n*.tmp\n",
        "utf-8",
      );
      await fs.mkdir(path.join(tmpDir, "src"), { recursive: true });
      await fs.writeFile(path.join(tmpDir, "src", "a.ts"), "", "utf-8");
      await fs.writeFile(path.join(tmpDir, "src", "out.log"), "", "utf-8");
      await fs.writeFile(path.join(tmpDir, "src", "data.tmp"), "", "utf-8");

      const progressCalls: [number, number][] = [];
      const scanner = new RepoScanner(tmpDir, (files, features) =>
        progressCalls.push([files, features]),
      );
      const features = await scanner.scan();
      const allPaths = features.flatMap((f) => f.files);

      expect(allPaths).not.toContain("src/out.log");
      expect(allPaths).not.toContain("src/data.tmp");
      expect(allPaths).toContain("src/a.ts");
    });

    it("re-includes files matching negation rules", async () => {
      await fs.writeFile(
        path.join(tmpDir, ".gitignore"),
        "*.log\n!important.log\n",
        "utf-8",
      );
      await fs.mkdir(path.join(tmpDir, "src"), { recursive: true });
      await fs.writeFile(path.join(tmpDir, "src", "a.ts"), "", "utf-8");
      await fs.writeFile(path.join(tmpDir, "src", "ignore.log"), "", "utf-8");
      await fs.writeFile(path.join(tmpDir, "src", "important.log"), "", "utf-8");

      const scanner = new RepoScanner(tmpDir, () => {});
      const features = await scanner.scan();
      const allPaths = features.flatMap((f) => f.files);

      expect(allPaths).not.toContain("src/ignore.log");
      expect(allPaths).toContain("src/important.log");
      expect(allPaths).toContain("src/a.ts");
    });
  });

  describe("deterministic feature IDs", () => {
    it("produces the same feature id for the same group across scans", async () => {
      await fs.mkdir(path.join(tmpDir, "src", "utils"), { recursive: true });
      await fs.writeFile(path.join(tmpDir, "src", "utils", "index.ts"), "", "utf-8");

      const scanner1 = new RepoScanner(tmpDir, () => {});
      const features1 = await scanner1.scan();
      const scanner2 = new RepoScanner(tmpDir, () => {});
      const features2 = await scanner2.scan();

      const id1 = features1.find((f) => f.directory === "src/utils")?.id;
      const id2 = features2.find((f) => f.directory === "src/utils")?.id;
      expect(id1).toBeDefined();
      expect(id2).toBe(id1);
    });
  });
});

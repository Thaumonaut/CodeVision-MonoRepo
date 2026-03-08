import { promises as fs } from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";
import ignore, { type Ignore } from "ignore";
import type { BaselineFeature } from "../types/rpc.js";

const ALWAYS_IGNORE = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  ".cv",
  "coverage",
  ".turbo",
  "out",
  ".cache",
]);

const CANONICAL_GROUP_NAMES = new Set([
  "components",
  "api",
  "services",
  "pages",
  "hooks",
  "utils",
  "lib",
  "store",
  "contexts",
  "middleware",
  "features",
]);

const PROGRESS_EVERY_N_FILES = 50;

function isHidden(name: string): boolean {
  return name.startsWith(".");
}

function isExcludedByAlways(name: string): boolean {
  return ALWAYS_IGNORE.has(name);
}

function parseGitignoreLines(content: string): string[] {
  const lines = content.split(/\r?\n/);
  const rules: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    rules.push(trimmed);
  }
  return rules;
}

function buildGitignoreFilter(rules: string[]): Ignore {
  const ig = ignore();
  if (rules.length > 0) ig.add(rules);
  return ig;
}

function normalizePath(relativePath: string): string {
  return relativePath.replace(/\\/g, "/");
}

/**
 * Deterministic UUID-like id from stable feature attributes so identical scans
 * produce the same feature IDs across runs.
 */
function deterministicFeatureId(directory: string, name: string): string {
  const key = normalizePath(directory) + "\0" + name;
  const hex = createHash("sha256").update(key, "utf8").digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export class RepoScanner {
  private gitignoreFilter: Ignore = ignore();

  constructor(
    private readonly workspaceRoot: string,
    private readonly onProgress: (filesIndexed: number, featuresDetected: number) => void,
  ) {}

  async scan(): Promise<BaselineFeature[]> {
    await this.loadGitignore();
    const allFiles: string[] = [];
    await this.walk(this.workspaceRoot, "", allFiles);
    const groups = await this.groupFiles(allFiles);
    const features: BaselineFeature[] = [];
    for (const [groupName, groupFiles] of groups) {
      const feature = await this.buildFeature({ name: groupName, files: groupFiles });
      features.push(feature);
      this.onProgress(allFiles.length, features.length);
    }
    return features;
  }

  private async loadGitignore(): Promise<void> {
    const gitignorePath = path.join(this.workspaceRoot, ".gitignore");
    try {
      const content = await fs.readFile(gitignorePath, "utf-8");
      const rules = parseGitignoreLines(content);
      this.gitignoreFilter = buildGitignoreFilter(rules);
    } catch {
      this.gitignoreFilter = ignore();
    }
  }

  private shouldExclude(relativePath: string, segment: string): boolean {
    if (isHidden(segment) || isExcludedByAlways(segment)) return true;
    const norm = normalizePath(relativePath);
    return this.gitignoreFilter.ignores(norm);
  }

  private async walk(
    dir: string,
    relativeDir: string,
    outFiles: string[],
  ): Promise<void> {
    let entries: import("node:fs").Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const rel = relativeDir ? path.join(relativeDir, ent.name) : ent.name;
      if (ent.isDirectory()) {
        if (this.shouldExclude(rel, ent.name)) continue;
        await this.walk(path.join(dir, ent.name), rel, outFiles);
      } else if (ent.isFile()) {
        const relNorm = rel.replace(/\\/g, "/");
        if (this.shouldExclude(relNorm, ent.name)) continue;
        outFiles.push(relNorm);
        if (outFiles.length % PROGRESS_EVERY_N_FILES === 0) {
          this.onProgress(outFiles.length, 0);
        }
      }
    }
  }

  private async groupFiles(allFiles: string[]): Promise<Map<string, string[]>> {
    const byDir = new Map<string, string[]>();
    const rootFiles: string[] = [];
    const hasSrc = allFiles.some((f) => f.startsWith("src/") || f.startsWith("src\\"));
    const topLevelDirs = new Set<string>();
    for (const f of allFiles) {
      const parts = f.replace(/\\/g, "/").split("/");
      if (parts.length === 1) {
        rootFiles.push(f);
        continue;
      }
      const top = parts[0];
      topLevelDirs.add(top);
      const dirKey = parts.slice(0, -1).join("/");
      if (!byDir.has(dirKey)) byDir.set(dirKey, []);
      byDir.get(dirKey)!.push(f);
    }
    const groups = new Map<string, string[]>();
    const assigned = new Set<string>();

    if (hasSrc && topLevelDirs.has("src")) {
      const srcSubdirs = new Set<string>();
      for (const dir of byDir.keys()) {
        if (dir.startsWith("src/") || dir === "src") {
          const after = dir === "src" ? "" : dir.slice(4);
          const first = after ? after.split("/")[0] : "";
          if (first) srcSubdirs.add("src/" + first);
        }
      }
      for (const sub of srcSubdirs) {
        const files: string[] = [];
        for (const [d, list] of byDir) {
          if (d === sub || d.startsWith(sub + "/")) {
            for (const file of list) {
              files.push(file);
              assigned.add(file);
            }
          }
        }
        if (files.length > 0) {
          const name = sub.replace(/\//g, " / ").replace(/^src \/ /, "");
          groups.set(name, files);
        }
      }
    }

    for (const dir of byDir.keys()) {
      const parts = dir.replace(/\\/g, "/").split("/");
      const last = parts[parts.length - 1];
      if (!CANONICAL_GROUP_NAMES.has(last)) continue;
      const files = byDir.get(dir)!;
      const alreadyAssigned = files.every((f) => assigned.has(f));
      if (alreadyAssigned) continue;
      const key = parts.length === 1 ? last : dir;
      if (!groups.has(key)) {
        const inGroup: string[] = [];
        for (const [d, list] of byDir) {
          if (d === key || d.startsWith(key + "/")) {
            for (const file of list) {
              if (!assigned.has(file)) {
                inGroup.push(file);
                assigned.add(file);
              }
            }
          }
        }
        if (inGroup.length > 0) groups.set(key, inGroup);
      }
    }

    for (const dir of byDir.keys()) {
      const pkgPath = path.join(this.workspaceRoot, dir, "package.json");
      try {
        await fs.access(pkgPath);
        const dirSlash = dir.replace(/\\/g, "/");
        const files: string[] = [];
        for (const file of allFiles) {
          const fileNorm = file.replace(/\\/g, "/");
          if ((fileNorm.startsWith(dirSlash + "/") || path.dirname(fileNorm) === dirSlash) && !assigned.has(file)) {
            files.push(file);
            assigned.add(file);
          }
        }
        if (files.length > 0) groups.set(dir, files);
      } catch {
        // no package.json
      }
    }

    const ungrouped: string[] = [];
    for (const f of allFiles) {
      if (!assigned.has(f)) ungrouped.push(f);
    }
    if (ungrouped.length > 0) {
      groups.set("Core / Root", ungrouped);
    }

    return groups;
  }

  private detectLanguage(files: string[]): string {
    const counts: Record<string, number> = {
      typescript: 0,
      javascript: 0,
      python: 0,
      go: 0,
      other: 0,
    };
    for (const f of files) {
      const ext = path.extname(f).toLowerCase();
      if ([".ts", ".tsx"].includes(ext)) counts.typescript++;
      else if ([".js", ".jsx"].includes(ext)) counts.javascript++;
      else if (ext === ".py") counts.python++;
      else if (ext === ".go") counts.go++;
      else counts.other++;
    }
    let max = 0;
    let lang = "other";
    for (const [l, c] of Object.entries(counts)) {
      if (c > max) {
        max = c;
        lang = l;
      }
    }
    return lang;
  }

  private async findEntryPoints(files: string[], directory: string): Promise<string[]> {
    const entry: string[] = [];
    const dirNorm = directory.replace(/\\/g, "/");
    for (const f of files) {
      const base = path.basename(f, path.extname(f)).toLowerCase();
      if (base === "index" || base === "main" || base === "app") {
        entry.push(f.startsWith(dirNorm + "/") ? f : path.join(dirNorm, f).replace(/\\/g, "/"));
      }
    }
    const pkgPath = path.join(this.workspaceRoot, directory, "package.json");
    try {
      const content = await fs.readFile(pkgPath, "utf-8");
      const pkg = JSON.parse(content) as { main?: string };
      if (typeof pkg.main === "string") {
        const mainRel = pkg.main;
        const full = path.join(directory, mainRel).replace(/\\/g, "/");
        if (files.some((x) => x === full || x.replace(/\\/g, "/") === full)) {
          if (!entry.includes(full)) entry.push(full);
        }
      }
    } catch {
      // ignore
    }
    return entry;
  }

  private async buildFeature(group: { name: string; files: string[] }): Promise<BaselineFeature> {
    const { name, files } = group;
    const directory = files.length > 0 ? path.dirname(files[0]).replace(/\\/g, "/") : "";
    const language = this.detectLanguage(files);
    const entryPoints = await this.findEntryPoints(files, directory);
    return {
      id: deterministicFeatureId(directory, name),
      name,
      files,
      directory,
      language,
      entryPoints,
    };
  }
}

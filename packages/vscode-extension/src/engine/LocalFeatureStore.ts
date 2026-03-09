import { promises as fs } from "node:fs";
import * as path from "node:path";
import type { FeatureSession } from "../types/engine.js";

type ArtifactType = "chronicle" | "prd" | "erd";

const ARTIFACT_FILENAMES: Record<ArtifactType, string> = {
  chronicle: "chronicle.md",
  prd: "prd.md",
  erd: "erd.md",
};

export class LocalFeatureStore {
  constructor(private readonly workspaceRoot: string) {}

  private featureDir(featureId: string): string {
    return path.join(this.workspaceRoot, ".cv", "features", featureId);
  }

  async ensureFeatureDir(featureId: string): Promise<void> {
    await fs.mkdir(path.join(this.featureDir(featureId), "specs"), { recursive: true });
  }

  async readMeta(featureId: string): Promise<FeatureSession> {
    const metaPath = path.join(this.featureDir(featureId), "meta.json");
    const raw = await fs.readFile(metaPath, "utf-8");
    return JSON.parse(raw) as FeatureSession;
  }

  async writeMeta(featureId: string, session: FeatureSession): Promise<void> {
    const metaPath = path.join(this.featureDir(featureId), "meta.json");
    await fs.writeFile(metaPath, JSON.stringify(session, null, 2), "utf-8");
  }

  async readArtifact(featureId: string, type: ArtifactType): Promise<string> {
    const filePath = path.join(this.featureDir(featureId), ARTIFACT_FILENAMES[type]);
    return fs.readFile(filePath, "utf-8");
  }

  async writeArtifact(featureId: string, type: ArtifactType, content: string): Promise<void> {
    const filePath = path.join(this.featureDir(featureId), ARTIFACT_FILENAMES[type]);
    await fs.writeFile(filePath, content, "utf-8");
  }

  async readSpec(featureId: string, specId: string): Promise<string> {
    const filePath = path.join(this.featureDir(featureId), "specs", `${specId}.md`);
    return fs.readFile(filePath, "utf-8");
  }

  async writeSpec(featureId: string, specId: string, content: string): Promise<void> {
    const filePath = path.join(this.featureDir(featureId), "specs", `${specId}.md`);
    await fs.writeFile(filePath, content, "utf-8");
  }

  async markPendingSync(featureId: string, reason: string): Promise<void> {
    const markerPath = path.join(this.featureDir(featureId), ".pending-sync");
    await fs.writeFile(markerPath, reason, "utf-8");
  }

  async clearPendingSync(featureId: string): Promise<void> {
    const markerPath = path.join(this.featureDir(featureId), ".pending-sync");
    await fs.unlink(markerPath).catch(() => undefined);
  }

  async hasPendingSync(featureId: string): Promise<boolean> {
    const markerPath = path.join(this.featureDir(featureId), ".pending-sync");
    try {
      await fs.access(markerPath);
      return true;
    } catch {
      return false;
    }
  }

  async listPendingSyncFeatureIds(): Promise<string[]> {
    const featuresDir = path.join(this.workspaceRoot, ".cv", "features");
    let entries: string[];
    try {
      entries = await fs.readdir(featuresDir);
    } catch {
      return [];
    }

    const pending: string[] = [];
    await Promise.all(
      entries.map(async (entry) => {
        if (await this.hasPendingSync(entry)) {
          pending.push(entry);
        }
      }),
    );
    return pending;
  }

  /** Lists all feature IDs (directory names under .cv/features). */
  async listFeatureIds(): Promise<string[]> {
    const featuresDir = path.join(this.workspaceRoot, ".cv", "features");
    let entries: string[];
    try {
      entries = await fs.readdir(featuresDir);
    } catch {
      return [];
    }
    const dirs: string[] = [];
    for (const entry of entries) {
      const full = path.join(featuresDir, entry);
      const stat = await fs.stat(full).catch(() => null);
      if (stat?.isDirectory()) dirs.push(entry);
    }
    return dirs;
  }
}

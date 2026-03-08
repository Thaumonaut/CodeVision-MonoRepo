import { createHash } from "node:crypto";

interface CacheEntry {
  sourceHash: string;
  digestHash: string;
  lastInjectedAt: number;
  changedSections: string[];
  content: string;
}

export class ContextCache {
  private readonly entries = new Map<string, CacheEntry>();

  computeHash(content: string): string {
    return createHash("sha256").update(content).digest("hex");
  }

  hasEntry(documentId: string): boolean {
    return this.entries.has(documentId);
  }

  shouldFullRefresh(documentId: string, currentContent: string): boolean {
    const entry = this.entries.get(documentId);
    if (!entry) return true;
    return this.computeHash(currentContent) !== entry.sourceHash;
  }

  getChangedSections(documentId: string, currentContent: string): string[] {
    const entry = this.entries.get(documentId);
    if (!entry) return [];

    try {
      const prev = JSON.parse(entry.content) as Record<string, unknown>;
      const curr = JSON.parse(currentContent) as Record<string, unknown>;
      const changed: string[] = [];
      const allKeys = new Set([...Object.keys(prev), ...Object.keys(curr)]);
      for (const key of allKeys) {
        if (JSON.stringify(prev[key]) !== JSON.stringify(curr[key])) {
          const currVal = curr[key];
          changed.push(`${key}: ${typeof currVal === "string" ? currVal : JSON.stringify(currVal)}`);
        }
      }
      return changed;
    } catch {
      return entry.content !== currentContent ? [currentContent] : [];
    }
  }

  updateCache(documentId: string, content: string, changedSections: string[]): void {
    const sourceHash = this.computeHash(content);
    this.entries.set(documentId, {
      sourceHash,
      digestHash: sourceHash,
      lastInjectedAt: Date.now(),
      changedSections,
      content,
    });
  }

  invalidate(documentId?: string): void {
    if (documentId !== undefined) {
      this.entries.delete(documentId);
    } else {
      this.entries.clear();
    }
  }
}

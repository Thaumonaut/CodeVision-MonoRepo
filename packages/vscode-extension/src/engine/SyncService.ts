import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { EventEmitter } from "node:events";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LocalFeatureStore } from "./LocalFeatureStore.js";
import type { FeatureSessionService } from "./FeatureSessionService.js";
import type { WebviewBridge } from "../host/WebviewBridge.js";
import type { SyncConflictArtifact } from "../types/rpc.js";
import type { FeatureSession } from "../types/engine.js";

type ArtifactType = "chronicle" | "prd" | "erd" | "spec";

/**
 * Schema-accurate per-artifact configuration.
 * chronicles/prds store content in content_json (jsonb) — we wrap/unwrap markdown
 * in { markdown: "..." } to round-trip safely through the jsonb column.
 * erds use content_dsv (text), specs use dsl_content (text).
 */
const ARTIFACT_SCHEMA: Record<ArtifactType, { table: string; contentField: string; isJsonb: boolean }> = {
  chronicle: { table: "chronicles", contentField: "content_json", isJsonb: true },
  prd:       { table: "prds",       contentField: "content_json", isJsonb: true },
  erd:       { table: "erds",       contentField: "content_dsv",  isJsonb: false },
  spec:      { table: "specs",      contentField: "dsl_content",  isJsonb: false },
};

function sha256(content: string): string {
  return createHash("sha256").update(content, "utf-8").digest("hex");
}

/** Serialize local markdown text for storage in the remote column. */
function serializeContent(content: string, isJsonb: boolean): unknown {
  return isJsonb ? { markdown: content } : content;
}

/** Extract local markdown text from a value read out of the remote column. */
function deserializeContent(value: unknown, isJsonb: boolean): string {
  if (isJsonb) {
    return (value as Record<string, string> | null)?.markdown ?? "";
  }
  return (value as string) ?? "";
}

export class SyncService extends EventEmitter {
  private bridge: WebviewBridge | null = null;
  private isOffline: boolean;
  private readonly pendingConflicts = new Map<string, SyncConflictArtifact>();
  private syncBlocked = false;
  private reconcileDeferred = false;

  constructor(
    private readonly localFeatureStore: LocalFeatureStore,
    private readonly supabase: SupabaseClient | null,
    private readonly featureSessionService: FeatureSessionService,
    private readonly workspaceRoot: string,
    initialOffline = true,
  ) {
    super();
    this.isOffline = initialOffline;
  }

  /**
   * Attach a new bridge and immediately replay the current offline state so the
   * webview always receives OFFLINE_MODE_CHANGED on first render (Fix 1).
   */
  setBridge(bridge: WebviewBridge): void {
    this.bridge = bridge;
    bridge.postMessage({
      type: "OFFLINE_MODE_CHANGED",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      isOffline: this.isOffline,
    });
  }

  setOffline(value: boolean): void {
    this.isOffline = value;
    this.bridge?.postMessage({
      type: "OFFLINE_MODE_CHANGED",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      isOffline: value,
    });
  }

  isSyncBlocked(): boolean {
    return this.syncBlocked;
  }

  /**
   * Called by SessionOrchestrator when a task review is approved.
   * If reconcile was deferred while a task was in review, run it now.
   */
  onTaskReviewApproved(): void {
    if (this.reconcileDeferred) {
      this.reconcileDeferred = false;
      void this.reconcile();
    }
  }

  async reconcile(): Promise<void> {
    if (!this.supabase) {
      console.log("[CodeVision] SyncService: no Supabase client, skipping reconcile.");
      return;
    }

    if (this.featureSessionService.isTaskInReview()) {
      console.warn(
        "[CodeVision] SyncService: a task is currently in review — deferring reconcile until task review is approved.",
      );
      this.reconcileDeferred = true;
      return;
    }

    this.bridge?.postMessage({
      type: "SYNC_STARTED",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    });

    const featureIds = await this.localFeatureStore.listPendingSyncFeatureIds();

    for (const featureId of featureIds) {
      let meta: FeatureSession;
      try {
        meta = await this.localFeatureStore.readMeta(featureId);
      } catch {
        console.warn(`[CodeVision] SyncService: could not read meta for feature ${featureId}`);
        continue;
      }

      const artifactTypes: Exclude<ArtifactType, "spec">[] = ["chronicle", "prd", "erd"];
      for (const artifactType of artifactTypes) {
        let localContent: string;
        try {
          localContent = await this.localFeatureStore.readArtifact(featureId, artifactType);
        } catch {
          continue;
        }

        const remoteId = meta.remoteIds?.[`${artifactType}Id` as "chronicleId" | "prdId" | "erdId"];
        const newRemoteId = await this._reconcileArtifact({
          featureId,
          artifactType,
          remoteId,
          localContent,
          meta,
        });

        if (newRemoteId && !remoteId) {
          meta = {
            ...meta,
            remoteIds: {
              ...meta.remoteIds,
              [`${artifactType}Id`]: newRemoteId,
            },
          };
          await this.localFeatureStore.writeMeta(featureId, meta);
        }
      }

      const specsDir = path.join(this.workspaceRoot, ".cv", "features", featureId, "specs");
      let specFiles: string[] = [];
      try {
        specFiles = (await fs.readdir(specsDir)).filter(f => f.endsWith(".md"));
      } catch {
        // No specs directory yet
      }

      for (const specFile of specFiles) {
        const localSpecId = specFile.replace(/\.md$/, "");
        let localContent: string;
        try {
          localContent = await this.localFeatureStore.readSpec(featureId, localSpecId);
        } catch {
          continue;
        }

        const remoteId = meta.remoteIds?.specIds?.[localSpecId];
        const newRemoteId = await this._reconcileArtifact({
          featureId,
          artifactType: "spec",
          localSpecId,
          remoteId,
          localContent,
          meta,
        });

        if (newRemoteId && !remoteId) {
          meta = {
            ...meta,
            remoteIds: {
              ...meta.remoteIds,
              specIds: {
                ...meta.remoteIds?.specIds,
                [localSpecId]: newRemoteId,
              },
            },
          };
          await this.localFeatureStore.writeMeta(featureId, meta);
        }
      }

      const hasConflict = [...this.pendingConflicts.values()].some(c => c.featureId === featureId);
      if (!hasConflict) {
        await this.localFeatureStore.clearPendingSync(featureId);
      }
    }

    const conflictCount = this.pendingConflicts.size;
    this.syncBlocked = conflictCount > 0;

    this.bridge?.postMessage({
      type: "SYNC_COMPLETED",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      conflictCount,
    });
  }

  async resolveConflict(
    artifactId: string,
    resolution: "local" | "remote" | "merge",
    mergedContent?: string,
  ): Promise<void> {
    const conflict = this.pendingConflicts.get(artifactId);
    if (!conflict) {
      console.warn(`[CodeVision] SyncService: no pending conflict for artifactId=${artifactId}`);
      return;
    }

    if (!this.supabase) return;

    const schema = ARTIFACT_SCHEMA[conflict.artifactType];

    if (resolution === "local") {
      const newHash = sha256(conflict.localContent);
      const { error } = await this.supabase
        .from(schema.table)
        .update({
          [schema.contentField]: serializeContent(conflict.localContent, schema.isJsonb),
          source_hash: newHash,
        })
        .eq("id", artifactId);
      if (error) {
        console.warn("[CodeVision] SyncService: resolveConflict(local) update failed:", error);
        await this.localFeatureStore.markPendingSync(conflict.featureId, error.message);
        return;
      }

    } else if (resolution === "remote") {
      // Write remote content to local store using the correct API (Fix 6).
      const writeError = await this._writeLocalArtifact(conflict, conflict.remoteContent);
      if (writeError) {
        console.warn("[CodeVision] SyncService: resolveConflict(remote) local write failed:", writeError);
        await this.localFeatureStore.markPendingSync(conflict.featureId, writeError);
        return;
      }
      const { error } = await this.supabase
        .from(schema.table)
        .update({ source_hash: conflict.remoteHash })
        .eq("id", artifactId);
      if (error) {
        console.warn("[CodeVision] SyncService: resolveConflict(remote) hash update failed:", error);
        await this.localFeatureStore.markPendingSync(conflict.featureId, error.message);
        return;
      }

    } else if (resolution === "merge") {
      if (mergedContent !== undefined) {
        // Explicit merged content provided (e.g. from the diff editor callback).
        const writeError = await this._writeLocalArtifact(conflict, mergedContent);
        if (writeError) {
          console.warn("[CodeVision] SyncService: resolveConflict(merge) local write failed:", writeError);
          await this.localFeatureStore.markPendingSync(conflict.featureId, writeError);
          return;
        }
        const newHash = sha256(mergedContent);
        const { error } = await this.supabase
          .from(schema.table)
          .update({
            [schema.contentField]: serializeContent(mergedContent, schema.isJsonb),
            source_hash: newHash,
          })
          .eq("id", artifactId);
        if (error) {
          console.warn("[CodeVision] SyncService: resolveConflict(merge) update failed:", error);
          await this.localFeatureStore.markPendingSync(conflict.featureId, error.message);
          return;
        }
      } else {
        // No content provided — attempt section-aware auto-merge first.
        const autoMerged = this._tryAutoMerge(conflict.localContent, conflict.remoteContent);
        if (autoMerged !== null) {
          // Unambiguous auto-merge succeeded: recurse with merged content.
          await this.resolveConflict(artifactId, "merge", autoMerged);
          return;
        }
        // Ambiguous merge: emit event for extension.ts to open the VS Code diff
        // editor. Do NOT delete the conflict — it stays pending until the user
        // confirms and the extension calls resolveConflict() again with content.
        this.emit("OPEN_MERGE_EDITOR", conflict);
        return;
      }
    }

    // Only remove the conflict entry after a successful persisted resolution.
    this.pendingConflicts.delete(artifactId);

    if (this.pendingConflicts.size === 0) {
      this.syncBlocked = false;
      this.bridge?.postMessage({
        type: "SYNC_COMPLETED",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        conflictCount: 0,
      });
    }
  }

  /**
   * Section-aware 2-way auto-merge. Splits both versions by markdown heading
   * boundaries and accepts sections that are identical on both sides. Returns
   * the merged string when all sections are unambiguous, or null when any
   * section differs (requiring a manual diff-editor merge).
   */
  private _tryAutoMerge(local: string, remote: string): string | null {
    const splitBySections = (text: string): string[] => {
      const lines = text.split("\n");
      const sections: string[] = [];
      let current: string[] = [];
      for (const line of lines) {
        if (line.match(/^#{1,6}\s/) && current.length > 0) {
          sections.push(current.join("\n"));
          current = [line];
        } else {
          current.push(line);
        }
      }
      if (current.length > 0) sections.push(current.join("\n"));
      return sections;
    };

    const localSections = splitBySections(local);
    const remoteSections = splitBySections(remote);

    if (localSections.length !== remoteSections.length) {
      return null;
    }

    const mergedSections: string[] = [];
    for (let i = 0; i < localSections.length; i++) {
      if (localSections[i] === remoteSections[i]) {
        mergedSections.push(localSections[i]);
      } else {
        return null;
      }
    }

    return mergedSections.join("\n");
  }

  /**
   * Write resolved content to the local store, using the correct API per
   * artifact type. Specs must go through writeSpec(); others use writeArtifact()
   * (Fix 6).
   *
   * Returns an error message string on failure, or undefined on success.
   */
  private async _writeLocalArtifact(
    conflict: SyncConflictArtifact,
    content: string,
  ): Promise<string | undefined> {
    try {
      if (conflict.artifactType === "spec") {
        const specId = conflict.specId ?? conflict.artifactId;
        await this.localFeatureStore.writeSpec(conflict.featureId, specId, content);
      } else {
        await this.localFeatureStore.writeArtifact(
          conflict.featureId,
          conflict.artifactType as Exclude<ArtifactType, "spec">,
          content,
        );
      }
      return undefined;
    } catch (err) {
      return String(err);
    }
  }

  /**
   * Reconcile a single artifact against the remote table using schema-accurate
   * column names and ID-based lookups (Fix 2).
   *
   * Returns the newly created remote row ID when a new row was inserted, or
   * undefined otherwise. Callers persist this ID in meta.remoteIds.
   */
  private async _reconcileArtifact(opts: {
    featureId: string;
    artifactType: ArtifactType;
    /** For spec artifacts only: the local file basename without .md */
    localSpecId?: string;
    /** Remote row UUID from meta.remoteIds, or undefined if not yet synced */
    remoteId: string | undefined;
    localContent: string;
    meta: FeatureSession;
  }): Promise<string | undefined> {
    if (!this.supabase) return undefined;

    const { featureId, artifactType, localSpecId, remoteId, localContent, meta } = opts;
    const schema = ARTIFACT_SCHEMA[artifactType];
    const localHash = sha256(localContent);

    if (remoteId) {
      // We have a known remote row — fetch by primary key.
      const { data, error } = await this.supabase
        .from(schema.table)
        .select(`id, source_hash, ${schema.contentField}`)
        .eq("id", remoteId)
        .maybeSingle();

      if (error) {
        console.warn(
          `[CodeVision] SyncService: query failed for ${schema.table} id=${remoteId}:`, error,
        );
        await this.localFeatureStore.markPendingSync(featureId, error.message);
        return undefined;
      }

      if (!data) {
        console.warn(
          `[CodeVision] SyncService: remote row missing for ${schema.table} id=${remoteId}, will re-insert.`,
        );
        return await this._insertArtifactRow(opts, localHash);
      }

      const row = data as unknown as Record<string, unknown>;
      const remoteHash = row["source_hash"] as string | null;
      const remoteContent = deserializeContent(row[schema.contentField], schema.isJsonb);

      if (!remoteHash || remoteHash === localHash) {
        const { error: updateError } = await this.supabase
          .from(schema.table)
          .update({
            [schema.contentField]: serializeContent(localContent, schema.isJsonb),
            source_hash: localHash,
          })
          .eq("id", remoteId);
        if (updateError) {
          console.warn(
            `[CodeVision] SyncService: update failed for ${schema.table} id=${remoteId}:`, updateError,
          );
          await this.localFeatureStore.markPendingSync(featureId, updateError.message);
        }
        return undefined;
      }

      // Hash mismatch — record as conflict.
      const conflictArtifact: SyncConflictArtifact = {
        artifactId: remoteId,
        artifactType,
        featureId,
        ...(artifactType === "spec" && localSpecId !== undefined ? { specId: localSpecId } : {}),
        localContent,
        remoteContent,
        localHash,
        remoteHash,
      };
      this.pendingConflicts.set(remoteId, conflictArtifact);
      this.bridge?.postMessage({
        type: "SYNC_CONFLICT",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        artifact: conflictArtifact,
      });
      return undefined;
    }

    // No remote ID — attempt to insert a new row.
    return await this._insertArtifactRow(opts, localHash);
  }

  /**
   * Insert a new artifact row in the remote table. Returns the new row's UUID
   * on success, or undefined on failure (marks .pending-sync).
   */
  private async _insertArtifactRow(
    opts: {
      featureId: string;
      artifactType: ArtifactType;
      localSpecId?: string;
      localContent: string;
      meta: FeatureSession;
    },
    localHash: string,
  ): Promise<string | undefined> {
    if (!this.supabase) return undefined;

    const { featureId, artifactType, localContent, meta } = opts;
    const schema = ARTIFACT_SCHEMA[artifactType];
    const { projectId, orgId, remoteIds } = meta;

    // Build the insert payload with required fields per artifact type.
    let insertPayload: Record<string, unknown>;
    const contentValue = serializeContent(localContent, schema.isJsonb);

    switch (artifactType) {
      case "chronicle":
        insertPayload = {
          project_id: projectId,
          org_id: orgId,
          title: `Feature ${featureId}`,
          [schema.contentField]: contentValue,
          source_hash: localHash,
        };
        break;
      case "prd": {
        if (!remoteIds?.chronicleId) {
          console.warn(
            `[CodeVision] SyncService: cannot insert prd for feature=${featureId}: no remoteIds.chronicleId`,
          );
          return undefined;
        }
        insertPayload = {
          project_id: projectId,
          org_id: orgId,
          chronicle_id: remoteIds.chronicleId,
          title: `Feature ${featureId} PRD`,
          [schema.contentField]: contentValue,
          source_hash: localHash,
        };
        break;
      }
      case "erd": {
        if (!remoteIds?.handoffId) {
          console.warn(
            `[CodeVision] SyncService: cannot insert erd for feature=${featureId}: no remoteIds.handoffId`,
          );
          return undefined;
        }
        insertPayload = {
          project_id: projectId,
          org_id: orgId,
          handoff_id: remoteIds.handoffId,
          title: `Feature ${featureId} ERD`,
          [schema.contentField]: contentValue,
          source_hash: localHash,
        };
        break;
      }
      case "spec": {
        if (!remoteIds?.erdId) {
          console.warn(
            `[CodeVision] SyncService: cannot insert spec for feature=${featureId}: no remoteIds.erdId`,
          );
          return undefined;
        }
        insertPayload = {
          project_id: projectId,
          org_id: orgId,
          erd_id: remoteIds.erdId,
          title: `Feature ${featureId} Spec`,
          [schema.contentField]: contentValue,
          source_hash: localHash,
        };
        break;
      }
    }

    const { data, error } = await this.supabase
      .from(schema.table)
      .insert(insertPayload)
      .select("id")
      .single();

    if (error) {
      console.warn(
        `[CodeVision] SyncService: insert failed for ${schema.table} feature=${featureId}:`, error,
      );
      await this.localFeatureStore.markPendingSync(featureId, error.message);
      return undefined;
    }

    return (data as Record<string, unknown>)["id"] as string;
  }
}

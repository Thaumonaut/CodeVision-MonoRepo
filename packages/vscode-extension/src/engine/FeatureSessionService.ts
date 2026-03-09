import * as vscode from "vscode";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AIRouter } from "./AIRouter.js";
import type { PolicyEngine } from "./PolicyEngine.js";
import type { StageStateMachine } from "./StageStateMachine.js";
import type { LocalFeatureStore } from "./LocalFeatureStore.js";
import type { WebviewBridge } from "../host/WebviewBridge.js";
import type {
  FeatureSession,
  FeatureStage,
  PolicyProfile,
  StageStatuses,
  TaskLifecycleState,
} from "../types/engine.js";

export class FeatureSessionService {
  private readonly supabase: SupabaseClient | null = null;
  private readonly sessions = new Map<string, FeatureSession>();
  private activeSessionId: string | null = null;

  constructor(
    private readonly aiRouter: AIRouter,
    private readonly policyEngine: PolicyEngine,
    private readonly stageStateMachine: StageStateMachine,
    private readonly authToken: string | null,
    private readonly localFeatureStore: LocalFeatureStore,
  ) {
    void this.aiRouter;
    void this.policyEngine;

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

  async create(projectId: string, orgId: string, bridge: WebviewBridge): Promise<FeatureSession> {
    const featureId = crypto.randomUUID();
    const sessionId = crypto.randomUUID();

    const policyProfileSnapshot: PolicyProfile =
      (vscode.workspace.getConfiguration("codevision").get<string>("policyProfile") as PolicyProfile | undefined)
      ?? "balanced";

    const stageStatuses: StageStatuses = {
      chronicle: "active",
      prd: "locked",
      erd: "locked",
      spec: "locked",
      tasks: "locked",
    };

    const session: FeatureSession = {
      sessionId,
      featureId,
      projectId,
      orgId,
      currentStage: "chronicle",
      stageStatuses,
      policyProfileSnapshot,
      messages: [],
      createdAt: new Date().toISOString(),
    };

    await this.localFeatureStore.ensureFeatureDir(featureId);
    await this.localFeatureStore.writeMeta(featureId, session);

    if (this.supabase) {
      const { data: authData } = await this.supabase.auth.getUser();
      const createdBy = authData?.user?.id;
      const { error: insertError } = await this.supabase
        .from("feature_sessions")
        .insert({
          id: sessionId,
          org_id: orgId,
          project_id: projectId,
          current_stage: session.currentStage,
          stage_statuses: stageStatuses,
          policy_profile_snapshot: policyProfileSnapshot,
          created_by: createdBy,
        });
      if (insertError) {
        console.warn("[CodeVision] FeatureSessionService: failed to insert feature_sessions row:", insertError);
        await this.localFeatureStore.markPendingSync(featureId, insertError.message);
      }
    }

    this.sessions.set(sessionId, session);
    this.activeSessionId = sessionId;

    bridge.postMessage({
      type: "FEATURE_SESSION_STARTED",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      sessionId,
      featureId,
      stages: this.stageStateMachine.buildStageLockInfos(session),
      currentStage: session.currentStage,
    });

    return session;
  }

  /**
   * Ensures a feature_sessions row exists for the given handoff (session-to-handoff link).
   * Returns the feature session id. Used when activating a handoff so the feature list
   * can join sessions to handoffs by handoff_id.
   */
  async ensureFeatureSessionForHandoff(
    handoffId: string,
    projectId: string,
    orgId: string,
  ): Promise<string | null> {
    if (!this.supabase) return null;
    const { data: existing } = await this.supabase
      .from("feature_sessions")
      .select("id")
      .eq("handoff_id", handoffId)
      .eq("project_id", projectId)
      .maybeSingle();
    if (existing && (existing as { id: string }).id) {
      return (existing as { id: string }).id;
    }
    const sessionId = crypto.randomUUID();
    const policyProfileSnapshot: PolicyProfile =
      (vscode.workspace.getConfiguration("codevision").get<string>("policyProfile") as PolicyProfile | undefined)
      ?? "balanced";
    const { data: authData } = await this.supabase.auth.getUser();
    const createdBy = authData?.user?.id;
    if (!createdBy) return null;
    const { error } = await this.supabase.from("feature_sessions").insert({
      id: sessionId,
      org_id: orgId,
      project_id: projectId,
      handoff_id: handoffId,
      current_stage: "chronicle",
      stage_statuses: {},
      policy_profile_snapshot: policyProfileSnapshot,
      created_by: createdBy,
    });
    if (error) {
      console.warn("[CodeVision] FeatureSessionService: ensureFeatureSessionForHandoff insert error:", error);
      return null;
    }
    return sessionId;
  }

  async openExistingFeatureSession(featureId: string, bridge: WebviewBridge): Promise<FeatureSession | null> {
    try {
      const session = await this.localFeatureStore.readMeta(featureId);
      this.sessions.set(session.sessionId, session);
      this.activeSessionId = session.sessionId;
      bridge.postMessage({
        type: "FEATURE_SESSION_STARTED",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        sessionId: session.sessionId,
        featureId: session.featureId,
        stages: this.stageStateMachine.buildStageLockInfos(session),
        currentStage: session.currentStage,
      });
      return session;
    } catch {
      return null;
    }
  }

  async selectStage(sessionId: string, targetStage: FeatureStage, bridge: WebviewBridge): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      console.warn("[CodeVision] FeatureSessionService: session not found:", sessionId);
      return;
    }

    const result = this.stageStateMachine.canTransitionTo(targetStage, session);

    if (!result.allowed) {
      bridge.postMessage({
        type: "STAGE_LOCK_STATE",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        stages: this.stageStateMachine.buildStageLockInfos(session),
        currentStage: session.currentStage,
        blocked: true,
        ...(result.blockedReason !== undefined ? { blockedReason: result.blockedReason } : {}),
      });
      return;
    }

    const fromStage = session.currentStage;
    session.currentStage = targetStage;

    bridge.postMessage({
      type: "STAGE_TRANSITION",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      fromStage,
      toStage: targetStage,
      stages: this.stageStateMachine.buildStageLockInfos(session),
    });

    bridge.postMessage({
      type: "STAGE_LOCK_STATE",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      stages: this.stageStateMachine.buildStageLockInfos(session),
      currentStage: session.currentStage,
      blocked: false,
    });

    await this._persistSession(session);
  }

  async advanceStage(sessionId: string, bridge: WebviewBridge): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      console.warn("[CodeVision] FeatureSessionService: session not found:", sessionId);
      return;
    }

    const { nextSession, result } = this.stageStateMachine.advanceStage(session);

    if (!result.allowed) {
      bridge.postMessage({
        type: "STAGE_LOCK_STATE",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        stages: this.stageStateMachine.buildStageLockInfos(session),
        currentStage: session.currentStage,
        blocked: true,
        ...(result.blockedReason !== undefined ? { blockedReason: result.blockedReason } : {}),
      });
      return;
    }

    const fromStage = session.currentStage;
    this.sessions.set(sessionId, nextSession);

    bridge.postMessage({
      type: "STAGE_TRANSITION",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      fromStage,
      toStage: nextSession.currentStage,
      stages: this.stageStateMachine.buildStageLockInfos(nextSession),
    });

    bridge.postMessage({
      type: "STAGE_LOCK_STATE",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      stages: this.stageStateMachine.buildStageLockInfos(nextSession),
      currentStage: nextSession.currentStage,
      blocked: false,
    });

    await this._persistSession(nextSession);
  }

  getSession(sessionId: string): FeatureSession | undefined {
    return this.sessions.get(sessionId);
  }

  /** Resolves the handoff ID linked to this feature session (from Supabase). Used to find the planning session for Request Changes. */
  async getHandoffIdForFeatureSession(sessionId: string): Promise<string | null> {
    if (!this.supabase) return null;
    const { data, error } = await this.supabase
      .from("feature_sessions")
      .select("handoff_id")
      .eq("id", sessionId)
      .maybeSingle();
    if (error || !data) return null;
    const handoffId = (data as { handoff_id?: string | null }).handoff_id;
    return handoffId ?? null;
  }

  getActiveSessionId(): string | null {
    return this.activeSessionId;
  }

  /**
   * Loads or reconstructs session data when the session is not in memory (e.g. after
   * restore from persisted state). Tries local store first (find feature whose meta
   * has sessionId), then Supabase feature_sessions row by id.
   */
  private async _hydrateSession(sessionId: string): Promise<FeatureSession | null> {
    const fromMap = this.sessions.get(sessionId);
    if (fromMap) return fromMap;

    const featureIds = await this.localFeatureStore.listFeatureIds();
    for (const featureId of featureIds) {
      try {
        const meta = await this.localFeatureStore.readMeta(featureId);
        if (meta.sessionId === sessionId) {
          this.sessions.set(sessionId, meta);
          return meta;
        }
      } catch {
        // skip missing or invalid meta
      }
    }

    if (!this.supabase) return null;
    const { data: row, error } = await this.supabase
      .from("feature_sessions")
      .select("id, org_id, project_id, current_stage, stage_statuses, policy_profile_snapshot, created_at")
      .eq("id", sessionId)
      .maybeSingle();
    if (error || !row) return null;

    const r = row as {
      id: string;
      org_id: string;
      project_id: string;
      current_stage: string;
      stage_statuses: unknown;
      policy_profile_snapshot: string;
      created_at: string;
    };
    const stageStatuses = (r.stage_statuses && typeof r.stage_statuses === "object" && !Array.isArray(r.stage_statuses))
      ? (r.stage_statuses as StageStatuses)
      : { chronicle: "locked", prd: "locked", erd: "locked", spec: "locked", tasks: "locked" as const };
    const session: FeatureSession = {
      sessionId: r.id,
      featureId: r.id,
      projectId: r.project_id,
      orgId: r.org_id,
      currentStage: (r.current_stage as FeatureStage) ?? "chronicle",
      stageStatuses,
      policyProfileSnapshot: (r.policy_profile_snapshot as PolicyProfile) ?? "balanced",
      messages: [],
      createdAt: r.created_at ?? new Date().toISOString(),
    };
    this.sessions.set(sessionId, session);
    return session;
  }

  /**
   * Sets the active feature session. If the session is not in memory, hydrates it
   * from local store or Supabase before emitting FEATURE_SESSION_STARTED so the
   * webview main panel reflects that feature's context. Only updates activeSessionId
   * and broadcasts after session data is loaded or reconstructed.
   */
  async switchActiveSession(sessionId: string, bridge: WebviewBridge): Promise<void> {
    let session = this.sessions.get(sessionId);
    if (!session) {
      session = await this._hydrateSession(sessionId);
    }
    if (session) {
      this.activeSessionId = sessionId;
      bridge.postMessage({
        type: "FEATURE_SESSION_STARTED",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        sessionId: session.sessionId,
        featureId: session.featureId,
        stages: this.stageStateMachine.buildStageLockInfos(session),
        currentStage: session.currentStage,
      });
    } else {
      console.warn("[CodeVision] FeatureSessionService: could not hydrate session:", sessionId);
    }
  }

  /**
   * Returns true only when the active session is in the tasks stage and a task
   * is specifically in the "review_ready" lifecycle state (Fix 4).
   */
  isTaskInReview(): boolean {
    if (!this.activeSessionId) return false;
    const session = this.sessions.get(this.activeSessionId);
    if (!session || session.currentStage !== "tasks") return false;
    return session.taskLifecycleState === "review_ready";
  }

  /**
   * Update the granular task lifecycle state for the active session. Call this
   * when tasks start implementation ("implementing") or are ready for review
   * ("review_ready"), and when review is approved ("idle") (Fix 4).
   */
  setTaskLifecycleState(sessionId: string, state: TaskLifecycleState): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    const updated: FeatureSession = { ...session, taskLifecycleState: state };
    this.sessions.set(sessionId, updated);
    void this._persistSession(updated);
  }

  private async _persistSession(session: FeatureSession): Promise<void> {
    try {
      await this.localFeatureStore.writeMeta(session.featureId, session);
    } catch (err) {
      console.warn("[CodeVision] FeatureSessionService: failed to write meta.json:", err);
    }

    if (this.supabase) {
      const { error } = await this.supabase
        .from("feature_sessions")
        .update({
          current_stage: session.currentStage,
          stage_statuses: session.stageStatuses,
          updated_at: new Date().toISOString(),
        })
        .eq("id", session.sessionId);
      if (error) {
        console.warn("[CodeVision] FeatureSessionService: failed to update feature_sessions:", error);
      }
    }
  }
}

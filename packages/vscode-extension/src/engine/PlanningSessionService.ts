import { promises as fs } from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AIRouter } from "./AIRouter.js";
import type { PolicyEngine } from "./PolicyEngine.js";
import type { DPLStateMachine } from "./DPLStateMachine.js";
import type { GitService } from "./GitService.js";
import type { WebviewBridge } from "../host/WebviewBridge.js";
import type {
  PlanningSession,
  DPLState,
  DPLChecklistItem,
  PolicyProfile,
} from "../types/engine.js";
import type { ChecklistItem, ChatMessage } from "../types/rpc.js";
import { parsePlannerOutput } from "./personas/PlannerPersona.js";
import type { ArtifactGenerator } from "./ArtifactGenerator.js";

interface ManifestJson {
  prd_id: string;
  chronicle_id: string;
  version: string;
}

export class PlanningSessionService {
  private readonly supabase: SupabaseClient | null = null;
  private readonly sessions = new Map<string, PlanningSession>();
  private readonly dplStates = new Map<string, DPLState>();

  constructor(
    private readonly aiRouter: AIRouter,
    private readonly policyEngine: PolicyEngine,
    private readonly dplStateMachine: DPLStateMachine,
    private readonly gitService: GitService,
    private readonly artifactGenerator: ArtifactGenerator,
    private readonly authToken: string | null,
  ) {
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

  async startSession(handoffId: string, bridge: WebviewBridge): Promise<string> {
    const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";
    const handoffDir = path.join(workspaceRoot, `.cv/handoffs/${handoffId}`);

    const [chronicleContent, prdContent, manifestRaw] = await Promise.all([
      fs.readFile(path.join(handoffDir, "chronicle.md"), "utf-8").catch(() => ""),
      fs.readFile(path.join(handoffDir, "prd.md"), "utf-8").catch(() => ""),
      fs.readFile(path.join(handoffDir, "manifest.json"), "utf-8").catch(() => "{}"),
    ]);

    let manifest: ManifestJson = { prd_id: "", chronicle_id: "", version: "" };
    try {
      manifest = JSON.parse(manifestRaw) as ManifestJson;
    } catch {
      // use defaults
    }

    this.aiRouter.invalidateCache();

    const sessionId = crypto.randomUUID();
    const dplState = this.dplStateMachine.restart(sessionId);
    this.dplStates.set(sessionId, dplState);

    const defaultChecklist: ChecklistItem[] = [
      { id: "intent_captured", label: "Intent clearly captured", complete: false, required: true },
      { id: "assumptions_documented", label: "Assumptions documented", complete: false, required: true },
      { id: "constraints_validated", label: "Constraints validated", complete: false, required: true },
      { id: "scope_agreed", label: "Scope agreed", complete: false, required: true },
      { id: "acceptance_criteria_defined", label: "Acceptance criteria defined", complete: false, required: true },
      { id: "erd_structure_agreed", label: "ERD structure agreed", complete: false, required: false },
      { id: "spec_tasks_defined", label: "Spec tasks defined", complete: false, required: false },
    ];

    const session: PlanningSession = {
      sessionId,
      handoffId,
      chronicleId: manifest.chronicle_id,
      prdId: manifest.prd_id,
      handoffVersion: manifest.version,
      phase: "intent",
      messages: [],
      checklistItems: dplState.checklist,
      isReady: false,
      unresolvedAssumptions: [],
      chronicleContent,
      prdContent,
    };

    this.sessions.set(sessionId, session);

    if (this.supabase) {
      const { error: chatInsertErr } = await this.supabase.from("chat_sessions").insert({
        id: sessionId,
        handoff_id: handoffId,
        loop_phase: "intent",
        messages_json: [],
        open_assumptions: [],
        source_hashes: {
          chronicle: this.aiRouter.contextCache.computeHash(chronicleContent),
          prd: this.aiRouter.contextCache.computeHash(prdContent),
        },
      });
      if (chatInsertErr) console.warn("[CodeVision] PlanningSessionService: failed to insert chat_sessions row:", chatInsertErr);
    }

    bridge.postMessage({
      type: "PLANNING_SESSION_STARTED",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      sessionId,
      handoffId,
      handoffTitle: `Handoff ${manifest.version ?? handoffId.slice(0, 8)}`,
      chronicleTitle: this._extractTitle(chronicleContent, "Chronicle"),
      prdTitle: this._extractTitle(prdContent, "PRD"),
      prdVersion: manifest.version ?? "",
      checklistItems: defaultChecklist,
    });

    await this._callPlanner(
      sessionId,
      `Start the planning session. Chronicle content:\n${chronicleContent}\n\nPRD content:\n${prdContent}\n\nBegin by understanding the feature intent and greeting the engineer.`,
      bridge,
    );

    return sessionId;
  }

  async sendMessage(sessionId: string, userMessage: string, bridge: WebviewBridge): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      console.warn("[CodeVision] PlanningSessionService: session not found:", sessionId);
      return;
    }

    const msg: ChatMessage = {
      role: "user",
      content: userMessage,
      timestamp: new Date().toISOString(),
    };
    session.messages.push(msg);

    bridge.postMessage({
      type: "PLANNING_MESSAGE",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      role: "user",
      content: userMessage,
    });

    await this._callPlanner(sessionId, userMessage, bridge);
  }

  private async _callPlanner(sessionId: string, userPrompt: string, bridge: WebviewBridge): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";
    const historyText = session.messages
      .map(m => `[${m.role.toUpperCase()}]: ${m.content}`)
      .join("\n\n");

    const prompt = historyText
      ? `${historyText}\n\n[USER]: ${userPrompt}`
      : userPrompt;

    const context = {
      workspaceRoot,
      handoffId: session.handoffId,
      additionalContext: {
        chronicle: session.chronicleContent,
        prd: session.prdContent,
      },
    };

    let fullText = "";

    for await (const chunk of this.aiRouter.stream("planner", prompt, context)) {
      fullText += chunk.delta;
      bridge.postMessage({
        type: "PLANNING_MESSAGE",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        role: "ai",
        content: fullText,
      });
    }

    const parsed = parsePlannerOutput(fullText);

    const aiMsg: ChatMessage = {
      role: "ai",
      content: parsed.text_response || fullText,
      timestamp: new Date().toISOString(),
    };
    session.messages.push(aiMsg);

    let dplState = this.dplStates.get(sessionId) ?? this.dplStateMachine.restart(sessionId);

    for (const update of parsed.checklist_updates) {
      dplState = this.dplStateMachine.updateChecklist(dplState, update.item, update.complete);
    }

    dplState = this.dplStateMachine.setAIReadinessSignal(
      dplState,
      parsed.readiness_state === "ready" ? "ready" : "not_ready",
    );

    session.unresolvedAssumptions = parsed.unresolved_assumptions;
    session.isReady = parsed.readiness_state === "ready";
    this.dplStates.set(sessionId, dplState);

    const profile: PolicyProfile =
      (vscode.workspace.getConfiguration("codevision").get<string>("policyProfile") as PolicyProfile | undefined) ?? "balanced";

    const checklistComplete = dplState.checklist.every(item => !item.required || item.complete);
    const aiReady = dplState.aiReadinessSignal === "ready";

    const gateResult = this.policyEngine.evaluateGate("dpl_exit", profile, {
      checklistComplete,
      aiReady,
    });

    bridge.postMessage({
      type: "DPL_GATE_STATE",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      canGenerate: gateResult.allowed,
      ...(gateResult.allowed ? {} : { blockedReason: gateResult.message }),
      requiresAcknowledgment: gateResult.requiresAcknowledgment,
    });

    const updatedChecklistItems: ChecklistItem[] = dplState.checklist.map(item => ({
      id: item.id,
      label: item.label,
      complete: item.complete,
      required: item.required,
    }));

    bridge.postMessage({
      type: "PLANNING_MESSAGE",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      role: "ai",
      content: parsed.text_response || fullText,
      checklistUpdates: updatedChecklistItems,
      readinessState: parsed.readiness_state,
      unresolvedAssumptions: parsed.unresolved_assumptions,
    });

    if (this.supabase) {
      const { error: persistErr } = await this.supabase
        .from("chat_sessions")
        .update({
          loop_phase: dplState.phase,
          messages_json: session.messages,
          open_assumptions: parsed.unresolved_assumptions,
          updated_at: new Date().toISOString(),
        })
        .eq("id", sessionId);
      if (persistErr) console.warn("[CodeVision] PlanningSessionService: failed to persist session:", persistErr);
    }
  }

  async generateArtifacts(
    sessionId: string,
    acknowledgedAssumptions: string[] | undefined,
    bridge: WebviewBridge,
  ): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    const dplState = this.dplStates.get(sessionId);
    if (!dplState) return;

    const profile: PolicyProfile =
      (vscode.workspace.getConfiguration("codevision").get<string>("policyProfile") as PolicyProfile | undefined) ?? "balanced";

    const checklistComplete = dplState.checklist.every(item => !item.required || item.complete);
    const aiReady = dplState.aiReadinessSignal === "ready";

    const dplGate = this.policyEngine.evaluateGate("dpl_exit", profile, { checklistComplete, aiReady });

    if (!dplGate.allowed && !acknowledgedAssumptions) {
      bridge.postMessage({
        type: "DPL_GATE_STATE",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        canGenerate: false,
        blockedReason: dplGate.message,
        requiresAcknowledgment: dplGate.requiresAcknowledgment,
      });
      return;
    }

    const erdGate = this.policyEngine.evaluateGate("erd_spec_generation", profile, {
      hasApprovedDocuments: true,
    });

    const advanceResult = this.dplStateMachine.advance(dplState, profile, {
      userAcknowledged: !!acknowledgedAssumptions,
    });
    this.dplStates.set(sessionId, advanceResult.nextState);

    const lastAiMessage = [...session.messages].reverse().find(m => m.role === "ai");
    const proposalRaw = lastAiMessage?.content ?? "";
    const parsed = parsePlannerOutput(proposalRaw);

    const proposal = parsed.artifact_proposal ?? {
      erds: [{ title: `ERD: ${session.handoffVersion}`, entities: "", relationships: "", constraints: "" }],
      specs: [],
    };

    const { erds, specs } = await this.artifactGenerator.generate(session, proposal);

    this.aiRouter.invalidateCache();

    bridge.postMessage({
      type: "SPECS_GENERATED",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      erds,
      specs,
    });

    void erdGate;
  }

  async resumeSession(handoffId: string, bridge: WebviewBridge): Promise<string | null> {
    if (!this.supabase) return null;

    const { data } = await this.supabase
      .from("chat_sessions")
      .select("id, loop_phase, messages_json, open_assumptions, source_hashes")
      .eq("handoff_id", handoffId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!data) return null;

    const row = data as Record<string, unknown>;
    const sessionId = row["id"] as string;

    const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";
    const handoffDir = path.join(workspaceRoot, `.cv/handoffs/${handoffId}`);

    const [chronicleContent, prdContent, manifestRaw] = await Promise.all([
      fs.readFile(path.join(handoffDir, "chronicle.md"), "utf-8").catch(() => ""),
      fs.readFile(path.join(handoffDir, "prd.md"), "utf-8").catch(() => "{}"),
      fs.readFile(path.join(handoffDir, "manifest.json"), "utf-8").catch(() => "{}"),
    ]);

    let manifest: ManifestJson = { prd_id: "", chronicle_id: "", version: "" };
    try {
      manifest = JSON.parse(manifestRaw) as ManifestJson;
    } catch {
      // use defaults
    }

    const storedHashes = (row["source_hashes"] as Record<string, string> | null) ?? {};
    const currentChronicleHash = this.aiRouter.contextCache.computeHash(chronicleContent);
    const currentPrdHash = this.aiRouter.contextCache.computeHash(prdContent);

    const hashesMatch =
      storedHashes["chronicle"] === currentChronicleHash &&
      storedHashes["prd"] === currentPrdHash;

    if (!hashesMatch) {
      this.aiRouter.invalidateCache();
      console.log("[CodeVision] PlanningSessionService: source hashes differ — context will refresh on next call");
    }

    const restoredDpl = await this.dplStateMachine.restore(sessionId, this.supabase as unknown as Parameters<typeof this.dplStateMachine.restore>[1]);

    if (restoredDpl) {
      this.dplStates.set(sessionId, restoredDpl);
    }

    const messages = (row["messages_json"] as ChatMessage[]) ?? [];
    const session: PlanningSession = {
      sessionId,
      handoffId,
      chronicleId: manifest.chronicle_id,
      prdId: manifest.prd_id,
      handoffVersion: manifest.version,
      phase: (row["loop_phase"] as PlanningSession["phase"]) ?? "intent",
      messages,
      checklistItems: restoredDpl?.checklist ?? [],
      isReady: restoredDpl?.aiReadinessSignal === "ready",
      unresolvedAssumptions: (row["open_assumptions"] as string[]) ?? [],
      chronicleContent,
      prdContent,
    };

    this.sessions.set(sessionId, session);

    const checklistItems = (restoredDpl?.checklist ?? []).map(item => ({
      id: item.id,
      label: item.label,
      complete: item.complete,
      required: item.required,
    }));

    bridge.postMessage({
      type: "PLANNING_SESSION_STARTED",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      sessionId,
      handoffId,
      handoffTitle: `Handoff ${manifest.version ?? handoffId.slice(0, 8)}`,
      chronicleTitle: this._extractTitle(chronicleContent, "Chronicle"),
      prdTitle: this._extractTitle(prdContent, "PRD"),
      prdVersion: manifest.version ?? "",
      checklistItems,
    });

    return sessionId;
  }

  /**
   * Restarts DPL state for the given session (e.g. on Request Changes).
   * Reinitializes phase/checklist/open assumptions and persists to chat_sessions.
   */
  async restartDplForSession(sessionId: string, bridge: WebviewBridge): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    let dplState = this.dplStateMachine.restart(sessionId);
    const defaultChecklist: DPLChecklistItem[] = [
      { id: "intent_captured", label: "Intent clearly captured", complete: false, required: true },
      { id: "assumptions_documented", label: "Assumptions documented", complete: false, required: true },
      { id: "constraints_validated", label: "Constraints validated", complete: false, required: true },
      { id: "scope_agreed", label: "Scope agreed", complete: false, required: true },
      { id: "acceptance_criteria_defined", label: "Acceptance criteria defined", complete: false, required: true },
      { id: "erd_structure_agreed", label: "ERD structure agreed", complete: false, required: false },
      { id: "spec_tasks_defined", label: "Spec tasks defined", complete: false, required: false },
    ];
    dplState = { ...dplState, checklist: defaultChecklist };
    this.dplStates.set(sessionId, dplState);

    session.phase = dplState.phase;
    session.checklistItems = dplState.checklist;
    session.isReady = false;
    session.unresolvedAssumptions = [];

    if (this.supabase) {
      const { error: persistErr } = await this.supabase
        .from("chat_sessions")
        .update({
          loop_phase: dplState.phase,
          messages_json: session.messages,
          open_assumptions: dplState.openAssumptions,
          updated_at: new Date().toISOString(),
        })
        .eq("id", sessionId);
      if (persistErr) console.warn("[CodeVision] PlanningSessionService: failed to persist DPL restart:", persistErr);
    }

    const checklistItems = defaultChecklist.map(item => ({
      id: item.id,
      label: item.label,
      complete: item.complete,
      required: item.required,
    }));

    bridge.postMessage({
      type: "DPL_GATE_STATE",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      canGenerate: false,
      blockedReason: "Returned to planning for revision",
      requiresAcknowledgment: false,
    });
    bridge.postMessage({
      type: "PLANNING_SESSION_STARTED",
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      sessionId,
      handoffId: session.handoffId,
      handoffTitle: `Handoff ${session.handoffVersion ?? session.handoffId.slice(0, 8)}`,
      chronicleTitle: this._extractTitle(session.chronicleContent, "Chronicle"),
      prdTitle: this._extractTitle(session.prdContent, "PRD"),
      prdVersion: session.handoffVersion ?? "",
      checklistItems,
    });
  }

  invalidateSessionCache(reason: string, bridge: WebviewBridge): void {
    console.log(`[CodeVision] PlanningSessionService: invalidating cache — reason: ${reason}`);
    this.aiRouter.invalidateCache();

    const hasActiveSession = this.sessions.size > 0;
    if (hasActiveSession) {
      bridge.postMessage({
        type: "DPL_GATE_STATE",
        requestId: crypto.randomUUID(),
        timestamp: Date.now(),
        canGenerate: false,
        blockedReason: `Context refreshed (${reason}) — continue planning to re-evaluate readiness`,
        requiresAcknowledgment: false,
      });
    }
  }

  getActiveSessionId(): string | null {
    const entry = [...this.sessions.entries()][0];
    return entry ? entry[0] : null;
  }

  /** Returns the planning session ID for the given handoff, or null if none in memory. */
  getSessionIdByHandoffId(handoffId: string): string | null {
    for (const [sessionId, session] of this.sessions) {
      if (session.handoffId === handoffId) return sessionId;
    }
    return null;
  }

  getSession(sessionId: string): PlanningSession | undefined {
    return this.sessions.get(sessionId);
  }

  private _extractTitle(content: string, fallback: string): string {
    const match = content.match(/^#\s+(.+)$/m);
    return match ? match[1].trim() : fallback;
  }
}

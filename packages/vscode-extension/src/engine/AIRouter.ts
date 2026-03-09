import type {
  AIRouter as IAIRouter,
  AIPersona,
  AIContext,
  AIResponse,
  AIProvider,
} from "../types/engine.js";
import type { LLMStreamChunk } from "./providers/types.js";
import { ProviderRouter } from "./providers/ProviderRouter.js";
import { ContextCache } from "./ContextCache.js";
import type { SecretStorageService } from "../host/SecretStorageService.js";
import { PLANNER_SYSTEM_PROMPT } from "./personas/PlannerPersona.js";
import { IMPLEMENTER_SYSTEM_PROMPT } from "./personas/ImplementerPersona.js";

const PERSONA_SYSTEM_PROMPTS: Record<AIPersona, string> = {
  planner: PLANNER_SYSTEM_PROMPT,
  implementer: IMPLEMENTER_SYSTEM_PROMPT,
  reviewer: "You are the Reviewer — a meticulous code reviewer. Identify correctness issues, edge cases, and style violations. Be concise and actionable.",
  git_steward: "You are the Git Steward — responsible for clean commit history. Craft clear commit messages, detect merge conflicts, and ensure branch hygiene.",
};

export class AIRouter implements IAIRouter {
  private readonly providerRouter: ProviderRouter;
  readonly contextCache: ContextCache;

  constructor(secretStorage: SecretStorageService) {
    this.providerRouter = new ProviderRouter(secretStorage);
    this.contextCache = new ContextCache();
  }

  async call(persona: AIPersona, prompt: string, context: AIContext): Promise<AIResponse> {
    const documentId = context.workspaceRoot;
    const contextContent = JSON.stringify(context.additionalContext ?? {});

    const needsRefresh = this.contextCache.shouldFullRefresh(documentId, contextContent);
    const isFirstCall = !this.contextCache.hasEntry(documentId);

    let enrichedPrompt: string;
    let changedSections: string[] = [];

    if (!needsRefresh) {
      enrichedPrompt = `[No changes to workspace since last read]\n\n${prompt}`;
    } else if (isFirstCall) {
      enrichedPrompt = `[Full workspace context]:\n${contextContent}\n\n${prompt}`;
    } else {
      changedSections = this.contextCache.getChangedSections(documentId, contextContent);
      enrichedPrompt = `[Changed sections since last read]:\n${changedSections.join("\n")}\n\n${prompt}`;
    }

    const provider = await this.providerRouter.getProvider(persona);
    const systemPrompt = PERSONA_SYSTEM_PROMPTS[persona];

    const response = await provider.complete({
      systemPrompt,
      messages: [{ role: "user", content: enrichedPrompt }],
      ...(context.signal !== undefined ? { signal: context.signal } : {}),
    });

    this.contextCache.updateCache(documentId, contextContent, changedSections);

    return {
      content: response.content,
      tokensUsed: response.tokensUsed,
      provider: { name: provider.name, model: provider.model },
    };
  }

  async *stream(
    persona: AIPersona,
    prompt: string,
    context: AIContext,
  ): AsyncIterable<LLMStreamChunk> {
    const documentId = context.workspaceRoot;
    const contextContent = JSON.stringify(context.additionalContext ?? {});

    const needsRefresh = this.contextCache.shouldFullRefresh(documentId, contextContent);
    const isFirstCall = !this.contextCache.hasEntry(documentId);

    let enrichedPrompt: string;
    let changedSections: string[] = [];

    if (!needsRefresh) {
      enrichedPrompt = `[No changes to workspace since last read]\n\n${prompt}`;
    } else if (isFirstCall) {
      enrichedPrompt = `[Full workspace context]:\n${contextContent}\n\n${prompt}`;
    } else {
      changedSections = this.contextCache.getChangedSections(documentId, contextContent);
      enrichedPrompt = `[Changed sections since last read]:\n${changedSections.join("\n")}\n\n${prompt}`;
    }

    const provider = await this.providerRouter.getProvider(persona);
    const systemPrompt = PERSONA_SYSTEM_PROMPTS[persona];

    yield* provider.stream({
      systemPrompt,
      messages: [{ role: "user", content: enrichedPrompt }],
    });

    this.contextCache.updateCache(documentId, contextContent, changedSections);
  }

  async getProviderForPersona(persona: AIPersona): Promise<AIProvider> {
    const provider = await this.providerRouter.getProvider(persona);
    return { name: provider.name, model: provider.model };
  }

  invalidateCache(documentId?: string): void {
    this.contextCache.invalidate(documentId);
  }

  dispose(): void {
    this.providerRouter.dispose();
  }
}

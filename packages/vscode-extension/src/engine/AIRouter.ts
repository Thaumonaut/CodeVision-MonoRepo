import type {
  AIRouter as IAIRouter,
  AIPersona,
  AIContext,
  AIResponse,
  AIProvider,
} from "../types/engine.js";

export class AIRouter implements IAIRouter {
  async call(persona: AIPersona, prompt: string, context: AIContext): Promise<AIResponse> {
    console.log(`[CodeVision Engine] AIRouter.call(persona=${persona}, workspaceRoot=${context.workspaceRoot})`);
    throw new Error("Not implemented");
  }

  getProviderForPersona(persona: AIPersona): AIProvider {
    console.log(`[CodeVision Engine] AIRouter.getProviderForPersona(${persona})`);
    throw new Error("Not implemented");
  }
}

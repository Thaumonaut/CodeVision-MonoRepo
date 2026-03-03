import type { HandoffService as IHandoffService, HandoffActivationResult } from "../types/engine.js";
import type { HandoffPackageSummary } from "../types/rpc.js";

export class HandoffService implements IHandoffService {
  async activateHandoff(handoffId: string): Promise<HandoffActivationResult> {
    console.log(`[CodeVision Engine] HandoffService.activateHandoff(${handoffId})`);
    throw new Error("Not implemented");
  }

  async getQueuedHandoffs(): Promise<HandoffPackageSummary[]> {
    console.log("[CodeVision Engine] HandoffService.getQueuedHandoffs()");
    return [];
  }

  async getHandoffVersion(handoffId: string): Promise<number> {
    console.log(`[CodeVision Engine] HandoffService.getHandoffVersion(${handoffId})`);
    throw new Error("Not implemented");
  }
}

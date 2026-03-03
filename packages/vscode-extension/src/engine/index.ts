import { HandoffService } from "./HandoffService.js";
import { GitService } from "./GitService.js";
import { PolicyEngine } from "./PolicyEngine.js";
import { AIRouter } from "./AIRouter.js";
import { DPLStateMachine } from "./DPLStateMachine.js";
import * as checklistDefaults from "./ChecklistDefaults.js";

import type {
  HandoffService as IHandoffService,
  GitService as IGitService,
  PolicyEngine as IPolicyEngine,
  AIRouter as IAIRouter,
} from "../types/engine.js";

export class Engine {
  readonly handoffService: IHandoffService;
  readonly gitService: IGitService;
  readonly policyEngine: IPolicyEngine;
  readonly aiRouter: IAIRouter;
  readonly dplStateMachine: DPLStateMachine;
  readonly checklistDefaults: typeof checklistDefaults;

  constructor() {
    this.handoffService = new HandoffService();
    this.gitService = new GitService();
    this.policyEngine = new PolicyEngine();
    this.aiRouter = new AIRouter();
    this.dplStateMachine = new DPLStateMachine();
    this.checklistDefaults = checklistDefaults;
    console.log("[CodeVision Engine] Engine instantiated — T9 policy and DPL state machine ready.");
  }
}

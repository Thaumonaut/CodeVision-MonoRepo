export interface Project {
  id: string;
  org_id: string;
  name: string;
  created_at: string;
}

export interface ProjectWithStats {
  id: string;
  org_id: string;
  name: string;
  created_at: string;
  chronicleCount: number;
  prdCount: number;
  activeHandoffCount: number;
  /** Distinct statuses across all documents in this project */
  statuses: string[];
  /** Aggregate status derived from highest-priority active status */
  aggregateStatus: string;
}

export interface DocumentRow {
  id: string;
  title: string;
  status: string;
  updated_at: string;
  author_id: string;
}

export interface Chronicle extends DocumentRow {
  project_id: string;
}

export interface PRD extends DocumentRow {
  project_id: string;
}

export type ChronicleContent = {
  persona: string;
  before: string;
  entryPoint: string;
  journey: string;
  emotionalMoments: string;
  success: string;
  failureModes: string;
  featuresTouched: string;
  openQuestions: string;
  futureVersions: string;
};

export type PrdContent = {
  whatIsThis: string;
  contextAndIncentive: string;
  goals: string;
  nonGoals: string;
  chronicleReference: string;
  userFlow: string;
  featureDetails: string;
  edgeCases: string;
  risksAndMitigation: string;
  scopingAndTimeline: string;
  conceptMocks: string;
  research: string;
  tbdAndFuture: string;
};

export type DocumentPatch = {
  patch_id: string;
  base_revision: number;
  seq: number;
  section: string;
  field: string;
  value: string;
};

/** V2 document patch event; includes isIncremental for streaming patches */
export type DocumentPatchEvent = DocumentPatch & { isIncremental?: boolean };

export type ChecklistItem = {
  item: string;
  complete: boolean;
  label?: string;
};

/** Constitution as 5-section jsonb (project_context.constitution) */
export type ConstitutionSchema = {
  architectural: string;
  security: string;
  design_system: string;
  testing: string;
  immutability: string;
};

export type QuestionCardOption = {
  id: string;
  label: string;
  value: string;
};

export type QuestionCardEvent = {
  type: 'question_card';
  questionId: string;
  question: string;
  step: number;
  totalSteps: number;
  extensionStepsRemaining?: number;
  section: string;
  options?: QuestionCardOption[];
  allowFreeText?: boolean;
};

export type V2SSEEvent =
  | { type: 'text_chunk'; token: string }
  | QuestionCardEvent
  | ({ type: 'document_patch' } & DocumentPatchEvent)
  | { type: 'checklist_update'; item: string; complete: boolean; label?: string }
  | { type: 'readiness_signal'; ready: boolean }
  | { type: 'wizard_complete' }
  | { type: 'complete'; message: string; [k: string]: unknown }
  | { type: 'error'; message: string }
  | { type: 'quarantine'; reason: string }
  | { type: 'warming' };

export type ConflictPatch = {
  id: string;
  patch_id: string;
  section: string;
  field: string;
  value: string;
  base_revision: number;
  status: 'pending' | 'accepted' | 'rejected';
};

export type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  questionCard?: QuestionCardEvent;
};

export type EditorState = {
  contentJson: ChronicleContent | PrdContent;
  revision: number;
  conflictPatches: ConflictPatch[];
  checklistItems: ChecklistItem[];
};

export type ApprovalConfig = {
  id: string;
  project_id: string;
  document_type: 'chronicle' | 'prd' | null;
  chronicle_self_approve_roles: string[] | null;
  chronicle_peer_review_required: boolean;
  prd_self_approve_roles: string[] | null;
  prd_peer_review_required: boolean;
  reviewer_user_ids: string[] | null;
};

export type ReviewRequest = {
  id: string;
  document_id: string;
  document_type: 'chronicle' | 'prd';
  requester_id: string;
  reviewer_id: string;
  author_id: string | null;
  status: 'pending' | 'approved' | 'returned';
  comments: string | null;
  created_at: string;
  resolved_at: string | null;
};

export type ExportJob = {
  id: string;
  document_id: string;
  approval_attempt_id: string;
  status: 'pending' | 'in_progress' | 'succeeded' | 'failed';
  retry_count: number;
  last_error: string | null;
  created_at: string;
};

export type HandoffPackage = {
  id: string;
  chronicle_id: string;
  prd_id: string | null;
  project_id: string;
  org_id: string;
  status: string;
  version: string | null;
  sequence: string | null;
  created_at: string;
};

export type AiGenerationJob = {
  id: string;
  org_id: string;
  project_id: string;
  chronicle_id: string | null;
  prd_id: string | null;
  job_type: 'erd' | 'spec';
  status: 'queued' | 'running' | 'succeeded' | 'failed';
  input_json: Record<string, unknown> | null;
  result_json: Record<string, unknown> | null;
  error_message: string | null;
  claimed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type SoftClaim = {
  id: string;
  feature_id: string;
  engineer_id: string;
  engineer_name: string;
  status: 'active' | 'cleared';
  created_at: string;
};

export type FeatureHandoffStatus = {
  chronicleId: string;
  chronicleTitle: string;
  prdId: string | null;
  prdTitle: string | null;
  prdVersion: string | null;
  chronicleStatus: string;
  prdStatus: string;
  latestHandoff: HandoffPackage | null;
  erdApproved: boolean;
  implementationStarted: boolean;
  tasksTotal: number;
  tasksDone: number;
  featureComplete: boolean;
  softClaims: SoftClaim[];
  erdId: string | null;
  erdStatus: string | null;
  specCount: number;
  blockedTaskCount: number;
};

export type DashboardStats = {
  planning: number;
  inEngineering: number;
  complete: number;
  needsAttention: number;
};

export type NeedsAttentionItem = {
  chronicleId: string;
  chronicleTitle: string;
  reason: string;
  resolveHref: string;
};

/** Selection-action request contract for /api/ai/selection-action */
export interface SelectionActionRequest {
  documentId: string;
  documentType: 'chronicle' | 'prd';
  sectionKey: string;
  action: SelectionAction;
  selectedText: string;
  expectedRevision: number;
  selectionFingerprint: string;
}

export type SelectionAction = 'improve' | 'expand' | 'shorten' | 'rewrite';

export interface SelectionActionSuccess {
  replacementText: string;
  appliedRevision: number;
}

export interface SelectionActionConflict {
  code: 'revision_conflict' | 'selection_mismatch';
  latestRevision: number;
}

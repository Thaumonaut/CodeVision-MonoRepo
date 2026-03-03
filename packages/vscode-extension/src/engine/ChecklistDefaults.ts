import type { DPLChecklistItem } from "../types/engine.js";

export function getChronicleChecklist(): DPLChecklistItem[] {
  return [
    { id: "chr_persona", label: "Persona defined", complete: false, required: true },
    { id: "chr_before", label: "Before state described", complete: false, required: true },
    { id: "chr_entry_point", label: "Entry point described", complete: false, required: true },
    { id: "chr_journey", label: "Journey steps defined (min. 4 steps)", complete: false, required: true },
    { id: "chr_emotional_moments", label: "Key emotional moments identified", complete: false, required: true },
    { id: "chr_success", label: "Success defined (functional, emotional, behavioral)", complete: false, required: true },
    { id: "chr_failure_modes", label: "Failure modes documented", complete: false, required: true },
    { id: "chr_features_touched", label: "Features touched listed with PRD/ERD links", complete: false, required: true },
    { id: "chr_open_questions_resolved", label: "At least 1 open question resolved", complete: false, required: true },
    { id: "chr_future_versions", label: "Future versions section complete", complete: false, required: true },
  ];
}

export function getPRDChecklist(): DPLChecklistItem[] {
  return [
    { id: "prd_what", label: "Feature description written", complete: false, required: true },
    { id: "prd_context", label: "Context and incentive explained", complete: false, required: true },
    { id: "prd_goals", label: "Measurable goals defined", complete: false, required: true },
    { id: "prd_non_goals", label: "Non-goals explicitly stated", complete: false, required: true },
    { id: "prd_chronicle_ref", label: "Chronicle reference linked and summarized", complete: false, required: true },
    { id: "prd_user_flow", label: "User flow (happy path) complete", complete: false, required: true },
    { id: "prd_core_behavior", label: "Core behavior described", complete: false, required: true },
    { id: "prd_constraints", label: "Constraints documented", complete: false, required: true },
    { id: "prd_technical_interaction", label: "Technical interaction described", complete: false, required: true },
    { id: "prd_edge_cases", label: "Top 3 edge cases covered", complete: false, required: true },
    { id: "prd_risks", label: "Risks and mitigations documented", complete: false, required: true },
    { id: "prd_scoping", label: "Scoping and timeline defined", complete: false, required: true },
    { id: "prd_no_blank_sections", label: "No required sections left blank", complete: false, required: true },
  ];
}

export function getERDChecklist(): DPLChecklistItem[] {
  return [
    { id: "erd_goal", label: "Technical goal documented", complete: false, required: true },
    { id: "erd_constraints", label: "Constraints and non-goals stated", complete: false, required: true },
    { id: "erd_tasks", label: "Implementation phases/tasks defined", complete: false, required: true },
    { id: "erd_acceptance", label: "Acceptance criteria specified", complete: false, required: true },
  ];
}

export function getSpecChecklist(): DPLChecklistItem[] {
  return [
    { id: "spec_intent", label: "@intent block non-empty", complete: false, required: true },
    { id: "spec_constraints", label: "@constraints block non-empty", complete: false, required: true },
    { id: "spec_tasks", label: "@tasks block non-empty", complete: false, required: true },
    { id: "spec_acceptance", label: "@acceptance block non-empty", complete: false, required: true },
  ];
}

# Gmango Document System — Quick Reference

**Version:** 1.0
**Status:** DRAFT

---

## The Three Document Types

| Document | ID Prefix | Answers | Written By | Required Before |
|----------|-----------|---------|------------|-----------------|
| Chronicle | CHR-XXX | Who needs this and why? | Product / Design | PRD |
| PRD | PRD-XXX | What are we building? | Product | ERD |
| ERD | ERD-XXX | How are we building it? | Engineering | Implementation |

---

## How They Connect

```
Chronicle (CHR)
│
│   "Herman needs to manage his HBP over time"
│
▼
PRD (PRD)
│
│   "Here is the Health Management feature that serves him"
│
▼
ERD (ERD)
│
│   "Here is the data model, API, and agent design that implements it"
│
▼
Implementation (branch, PR, sprint)
```

Every document links both up and down the chain. A PRD without a Chronicle is a feature without a human reason. An ERD without a PRD is engineering without a product decision.

---

## Naming Conventions

### IDs

- Chronicles: `CHR-001`, `CHR-002`, …
- PRDs: `PRD-001`, `PRD-002`, …
- ERDs: `ERD-001`, `ERD-002`, …

### File Names

```
CHR-001-hbp-patient-long-term-management.md
PRD-001-health-management-logger.md
ERD-001-health-management-logger.md
```

### Folder Structure (in repo)

```
/planning
  /chronicles
    CHR-001-hbp-patient-long-term-management.md
    CHR-002-first-time-user-acute-concern.md
  /prds
    PRD-001-health-management-logger.md
    PRD-002-diagnosis-pathway.md
  /erds
    ERD-001-health-management-logger.md
    ERD-002-diagnosis-agent-architecture.md
```

---

## Status Lifecycle

### Chronicle

```
Draft → Review → Approved
```

A Chronicle is approved when the team agrees it accurately represents a real user segment. It can be updated as user research evolves but should never be deleted.

### PRD

```
Draft → Review → Approved → Implemented → Archived
```

A PRD moves to Approved only when: it has a linked Chronicle, all `??` and blank goals are filled, and the team has reviewed it. It moves to Implemented when the linked ERD sprint is complete.

### ERD

```
Draft → Review → Approved → In Progress → Complete
```

An ERD moves to Approved only when: it has a linked PRD, all Open Questions are resolved, and engineering has reviewed the data model and API design.

---

## Traceability Rules

1. **Every PRD must link to at least one Chronicle.** If no Chronicle exists yet, write one before writing the PRD.
2. **Every ERD must link to exactly one PRD.** If a feature needs multiple ERDs (e.g. mobile + backend), each ERD links to the same PRD.
3. **Chronicles can link to many PRDs.** Herman's Chronicle may touch Diagnosis, Health Management, and E-Commerce PRDs.
4. **PRDs can link to many Chronicles.** The Diagnosis PRD is relevant to almost every Chronicle.

---

## Section Completeness Checklist

### Chronicle is ready for PRD when:

- [ ] Persona has name, age, location, health context
- [ ] "Before Gmango" section is filled
- [ ] Entry point is defined
- [ ] Journey has at least 4 steps with emotional beats
- [ ] Success and failure modes are defined
- [ ] Features touched are linked

### PRD is ready for ERD when:

- [ ] Linked Chronicle is Approved
- [ ] Goals have at least one measurable success metric
- [ ] Non-goals are explicit
- [ ] User flow covers the happy path end-to-end
- [ ] Edge cases cover the top 3 realistic failure scenarios
- [ ] V1 scope is clearly separated from future versions
- [ ] No `??` or blank required sections remain

### ERD is ready for implementation when:

- [ ] Linked PRD is Approved
- [ ] Data model is fully defined with field types
- [ ] All API endpoints have request/response schemas
- [ ] Phase 1 Definition of Done is specific and verifiable
- [ ] Testing requirements are defined
- [ ] All Open Questions are resolved
- [ ] Security section is complete for any feature touching health data

---

## Writing Tips

### Chronicles

- Write the journey in first person ("I open the app and…")
- Include the emotional beat at each step, not just the action
- Reference real places (Jakarta, a local pharmacy) — specificity makes it real
- The best Chronicles feel like you interviewed a real person

### PRDs

- If you can't write a one-sentence answer to "What is this feature?" — the scope isn't clear yet
- Non-goals are as important as goals — they prevent scope creep during engineering
- The Chronicle Reference section should give anyone reading the PRD immediate human context
- Fill in success metrics even if they're rough estimates — `??` is not acceptable in an approved PRD

### ERDs

- Phase 1 should be the smallest thing that is independently testable — don't bundle too much
- Every agent should have a defined failure behavior — what happens when it errors?
- Security and privacy sections are mandatory for any feature that touches health data, consultation history, or user identity
- Open Questions must be resolved before implementation starts, not during it

---

*Gmango Document System v1.0*

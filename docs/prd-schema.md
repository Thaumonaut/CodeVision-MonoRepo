# PRD Schema

**Document Type:** PRD
**Version:** 1.0
**Status:** DRAFT

A PRD defines what we are building and why. It is the contract between product and engineering. No feature moves to implementation without an approved PRD. Every PRD must trace back to at least one Chronicle.

---

## Metadata

| Field | Value |
|-------|-------|
| ID | PRD-XXX |
| Title | Feature name |
| Author | |
| Last Updated | YYYY-MM-DD |
| Status | Draft / Review / Approved / Implemented |
| Version | vX.X |
| Linked Chronicles | CHR-XXX, CHR-XXX |
| Linked ERDs | ERD-XXX |
| Sprint / Version | v1.X |

---

## 1. What Is This Feature?

One or two sentences. If you can't explain it simply, the scope isn't clear yet.

(What does it do and for whom?)

---

## 2. Context & Incentive

Why does this feature exist? What human problem does it solve?

- **Problem being solved:** (What is painful, inefficient, or missing without this feature?)
- **Why the user wants it:** (What motivates them to use it? What do they gain?)
- **Why we are building it now:** (Strategic reason — user retention, core loop, regulatory, etc.)

---

## 3. Goals

What does success look like? Goals must be measurable where possible.

**Goals:**
- (e.g. Users can complete a consultation without needing to re-enter profile data)

**Success metrics:**
- (e.g. X% of users who start a consultation reach the report stage)
- (e.g. Average consultation duration drops from X to Y minutes)

---

## 4. Non-Goals

Explicitly state what this feature does NOT do. This prevents scope creep.

- (e.g. This feature does not replace an in-person doctor visit)
- (e.g. This feature does not handle pediatric cases)

---

## 5. Chronicle Reference

Which Chronicle(s) does this PRD serve? Summarize the relevant persona and moment in 2–3 sentences so anyone reading this PRD has human context without needing to open the Chronicle.

**Chronicle:** CHR-XXX — [Title]

**Relevant moment:** (e.g. Herman has just been told by Vida that his chest pain may relate to his HBP. He needs clear next steps and medication options he can trust.)

---

## 6. User Flow

The ideal step-by-step path through this feature. Focus on the happy path first. Edge cases go in Section 8.

1. (e.g. User taps "Start Consultation" from the home screen)
2.
3.
4. (End state — what has the user accomplished?)

---

## 7. Feature Details

The specifics of how this feature works. Be precise. Vague details become engineering assumptions.

### 7.1 Core Behavior

(What happens when everything works as expected?)

### 7.2 Constraints

(What can the user NOT do from this feature?)

### 7.3 Technical Interaction

(How does the user interact? Voice / touch / upload / other. What triggers what?)

### 7.4 AI Behavior (if applicable)

(What should Vida say or do? What context does she need? What should she never do here?)

### 7.5 Design & UX Notes

(Key visual or interaction requirements. Reference Figma links if available.)

- **User flow diagram:** (link)
- **Figma / mockup:** (link)
- **Key components:** (list existing components to reuse, flag new ones needed)

---

## 8. Edge Cases

What could go wrong from the user's perspective? Cover the realistic scenarios, not every theoretical one.

| Scenario | Expected Behavior |
|----------|------------------|
| (e.g. User exits mid-consultation) | (e.g. Session saved as incomplete, resumable from home screen) |
| (e.g. No internet connection) | (e.g. Show offline message, preserve unsent input locally) |

---

## 9. Risks & Mitigation

What could go wrong from the development or business perspective?

| Risk | Likelihood | Mitigation |
|------|-----------|------------|
| (e.g. AI gives inaccurate diagnosis for edge-case symptoms) | Medium | (e.g. Add confidence threshold; escalate to triage if below threshold) |

---

## 10. Scoping & Timeline

What's in V1 vs. later? How big is this?

**V1 includes:**
-

**Explicitly deferred to later versions:**
-

- **Estimated size:** (Small / Medium / Large / XL)
- **Target sprint/version:** v1.X
- **Rollout plan:** (e.g. Internal testing → exec users → general release)

---

## 11. Concept Mocks

Attach or link any wireframes, sketches, or mockups here. Even rough ones. A description is better than nothing.

(Figma link / image / description of what the screen should show)

---

## 12. Research

### User Research

(Feedback from real users, interviews, usability tests — anything from outside the team)

### Academic / Clinical Research

(For health features: cite sources that validate the clinical approach)

---

## 13. TBD & Future Considerations

Parking lot for ideas that came up during planning but aren't being built now.

---

*PRD template v1.0 — Gmango*

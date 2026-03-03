# Chronicle Schema

**Document Type:** CHR
**Version:** 1.0
**Status:** DRAFT

A Chronicle captures the full human journey behind a feature — who the person is, what their life looks like before the app, how they move through it, and how things change over time. Every PRD should trace back to at least one Chronicle.

---

## Metadata

| Field | Value |
|-------|-------|
| ID | CHR-XXX |
| Title | Short descriptive title (e.g. "HBP Patient — Long-Term Management") |
| Author | |
| Last Updated | YYYY-MM-DD |
| Status | Draft / Review / Approved |
| Linked PRDs | PRD-XXX, PRD-XXX |
| Linked ERDs | ERD-XXX |

---

## 1. Persona

Who is this person? Be specific. Vague personas produce vague features.

- **Name:** (first name only or alias)
- **Age:**
- **Location:** (city, country — matters for cultural and infrastructure context)
- **Occupation:**
- **Tech Comfort:** (low / medium / high)
- **Language(s):**

### Health Context

- **Relevant conditions:** (chronic diseases, past diagnoses, medications)
- **Relationship with healthcare:** (avoids doctors / goes regularly / can't access easily)
- **Health literacy:** (low / medium / high — do they understand medical terms?)

### Life Context

- **Living situation:** (alone / family / caregiver)
- **Financial situation:** (relevant if cost affects decisions)
- **Relevant habits:** (exercise, diet, smoking, drinking — only what matters for this Chronicle)

---

## 2. Before Gmango

What does this person's life look like before they encounter the app? What problem exists that they may not even have named yet?

**Situation:**
(2–4 sentences describing their current reality)

**Pain points:**
- What is frustrating, inconvenient, or scary?
- What workarounds are they using?
- What are they not doing that they should be?

**Emotional state:**
(Are they anxious? Resigned? Unaware? In denial? Motivated?)

---

## 3. Entry Point

How and why do they first encounter Gmango? This matters for onboarding and trust.

- **Discovery method:** (friend recommendation / store poster / employer / ad / other)
- **Initial motivation:** (What specific thing made them download/open the app?)
- **Initial skepticism:** (What doubts do they have? What would make them close it immediately?)
- **Trust signals they need:** (What would make them feel safe enough to continue?)

---

## 4. The Journey

Walk through their experience step by step, written in first person. Include emotional beats — not just actions. Each step should feel like something a real person would actually do.

### Step 1 — [Label]
- **Action:** What they do
- **Thought/Feeling:** What they think or feel in this moment

### Step 2 — [Label]
- **Action:**
- **Thought/Feeling:**

### Step 3 — [Label]
- **Action:**
- **Thought/Feeling:**

> Add as many steps as needed. Key moments to always include: first meaningful AI interaction, first moment of trust or doubt, the moment the core value is delivered, any handoff to another feature or external provider.

---

## 5. Key Emotional Moments

These are the moments that define whether this person becomes a loyal user or churns. Flag them explicitly so design and AI prompt work can prioritize them.

| Moment | Emotion | Risk if Handled Poorly |
|--------|---------|------------------------|
| (e.g. First time Vida asks about their family history) | (e.g. Surprised, slightly uncomfortable) | (e.g. Feels surveilled, closes app) |

---

## 6. Success

What does this person say, think, feel, or do when this works exactly as intended?

- **Functional success:** (They accomplished X)
- **Emotional success:** (They feel Y)
- **Behavioral signal:** (They do Z — e.g. return next week, tell a friend, upgrade, upload a document)

---

## 7. Failure Modes

What breaks this experience? Be honest about what could go wrong.

| Failure | Trigger | Consequence |
|---------|---------|-------------|
| (e.g. Vida gives generic advice that ignores their HBP history) | (Profile not filled in / not referenced) | (Loses trust, uninstalls) |

---

## 8. Features Touched

Which parts of the app does this Chronicle exercise? Link to the relevant PRDs and ERDs.

| Feature | Role in This Chronicle | PRD | ERD |
|---------|----------------------|-----|-----|
| (e.g. Diagnosis) | (Primary — where most of the journey happens) | PRD-001 | ERD-001 |
| (e.g. Health Management) | (Secondary — set up at end of consultation) | PRD-004 | — |

---

## 9. Open Questions

Unresolved decisions that affect how this Chronicle should be implemented. These must be answered before linked PRDs move to implementation.

- (e.g. Does Vida proactively reference family history during the first consultation, or only if the user brings it up?)

---

## 10. Future Versions

Parts of this Chronicle that are out of scope for now but should be revisited.

- (e.g. In a future version, Vida could proactively reach out to this persona before their medication runs out)

---

*Chronicle template v1.0 — Gmango*

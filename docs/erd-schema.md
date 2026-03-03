# ERD Schema

**Document Type:** ERD
**Version:** 1.0
**Status:** DRAFT

An ERD (Engineering Requirements Document) defines how we are building a feature. It is the technical contract between engineering and the rest of the team. No implementation begins without an approved ERD. Every ERD must trace back to a PRD.

---

## Metadata

| Field | Value |
|-------|-------|
| ID | ERD-XXX |
| Title | Technical system or feature name |
| Author | |
| Last Updated | YYYY-MM-DD |
| Status | Draft / Review / Approved / In Progress / Complete |
| Version | vX.X |
| Linked PRD | PRD-XXX |
| Linked Chronicles | CHR-XXX |
| Sprint / Version | v1.X |
| Repos affected | (e.g. mobile, backend-fastapi, backend-spring, admin-site) |

---

## 1. Overview

What is being built technically? One paragraph. Include the system context — what this connects to and depends on.

(e.g. This ERD defines the backend and mobile implementation of the SDUI versioning system. It connects the Flutter client to DynamoDB routing rules and S3 JSON templates via an AppSync/Lambda API layer.)

---

## 2. System Context

Where does this fit in the broader architecture? Reference existing systems.

- **Upstream dependencies:** (What must exist or be complete before this can be built?)
- **Downstream dependents:** (What will break or be affected if this changes?)
- **External services used:** (AWS, OpenAI, Deepgram, ElevenLabs, Stripe, etc.)
- **Architecture diagram:** (link to Figma / draw.io / embedded)
- **Flow chart:** (link)

---

## 3. Technical Architecture

The system design. Be explicit about where data lives, how it moves, and who owns what.

### 3.1 Stack

| Layer | Technology | Notes |
|-------|-----------|-------|
| Mobile | Flutter | |
| AI / Gateway | FastAPI (Python) | |
| Core Service | Spring Boot (Java) | |
| Database | DynamoDB | |
| Storage | S3 | |
| Auth | (e.g. JWT via Spring Boot) | |

(add rows as needed)

### 3.2 Architecture Summary

(Describe the data flow in plain language. How does a request travel from the user's device to a response?)

---

## 4. Data Model

Define the data structures. Be specific about field names, types, and constraints.

### 4.1 [Table / Collection Name]

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| (e.g. PK) | String | Yes | (e.g. "USER#\<uuid\>") |

**Example record:**

```json
{
  "field": "value"
}
```

### 4.2 [Add additional tables/schemas as needed]

---

## 5. API Design

Define each endpoint. Be specific about request/response shapes.

### 5.1 [Endpoint Name]

- **Route:** `METHOD /api/vX/path`
- **Auth required:** Yes / No
- **Description:** (What does this do?)

**Request:**

```json
{
  "field": "type — description"
}
```

**Response:**

```json
{
  "field": "type — description"
}
```

**Error cases:**

| Code | Condition | Response |
|------|-----------|----------|
| 400 | | |
| 401 | | |
| 500 | | |

(Add additional endpoints as needed)

---

## 6. Agent Design (if applicable)

For AI-powered features, define each agent's role, inputs, outputs, and failure behavior.

### 6.1 [Agent Name]

- **Role:** (What decision or task does this agent own?)
- **Triggered by:** (What event or condition activates it?)
- **Inputs:** (What context does it receive?)

**Output schema:**

```json
{
  "field": "type"
}
```

- **Failure behavior:** (What happens if this agent errors or times out?)

---

## 7. Security & Privacy

Address security requirements explicitly. Do not leave this section blank for features that handle health data.

- **Auth model:** (How is the user authenticated for this feature?)
- **Data sensitivity:** (What PII or PHI is involved?)
- **Encryption:** (At rest / in transit)
- **PII handling:** (How is sensitive data masked, scrubbed, or excluded from logs?)
- **Rate limiting:** (Applied where?)
- **Known threat vectors:** (What could be abused? How is it mitigated?)

---

## 8. Implementation Plan

Break the work into phases. Each phase should be independently testable and deployable.

### Phase 1 — [Name]

- **Goal:** (What is working at the end of this phase?)
- **Definition of Done:** (Specific, verifiable criteria)
- **Backend tasks:**
- **Mobile tasks:**
- **Infrastructure tasks:**

### Phase 2 — [Name]

- **Goal:**
- **Definition of Done:**
- **Tasks:**

(Add phases as needed)

---

## 9. Testing Requirements

What must be tested and how? Define this during planning, not after implementation.

| Test Type | What to Test | Pass Criteria |
|-----------|-------------|---------------|
| Unit | | |
| Integration | (e.g. Flutter → FastAPI → DynamoDB round trip) | |
| E2E | (e.g. Full consultation flow from voice input to report generation) | |
| Performance | (e.g. Response latency under load) | |
| Security | (e.g. Cannot access another user's consultation history) | |

---

## 10. Edge Cases & Failure Modes

Technical edge cases distinct from the product-level ones in the PRD.

| Scenario | Handling |
|----------|----------|
| (e.g. S3 template fetch fails) | (e.g. Serve bundled fallback.json from app assets) |
| (e.g. LLM stream times out mid-response) | (e.g. Emit error event, show partial transcript, allow retry) |
| (e.g. DynamoDB throttling under traffic spike) | (e.g. Exponential backoff, fallback to cached config) |

---

## 11. Observability

How will we know this is working in production?

**Key metrics to track:**
- (e.g. Consultation completion rate)
- (e.g. Average TTS latency)
- (e.g. Error rate on `/api/v1/consultation`)

- **Logging:** (What events should be logged? At what level?)
- **Alerting:** (What conditions should trigger a Slack/PagerDuty alert?)
- **Dashboard:** (Link to Honeycomb / PostHog board if exists)

---

## 12. Future Roadmap

Explicitly out of scope for this sprint but documented for future planning.

| Item | Reason Deferred | Target Phase |
|------|----------------|--------------|
| | | |

---

## 13. Open Questions

Unresolved technical decisions that must be answered before or during implementation.

- (e.g. Should the TTS service be called client-side or server-side for Phase 1?)

---

*ERD template v1.0 — Gmango*

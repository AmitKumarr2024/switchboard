# B5-B8 Implementation Work Log

**Artifact type:** Implementation work log, not an exported AI conversation
transcript. Actual Copilot transcript exports must remain separate, unedited
submission artifacts. No transcript is represented or fabricated here.

**Implementation status:** Code for B5-B8 was added and connected to the
existing backend. It remains unverified: the requested tests, typechecks,
builds, and assessment checks were not run.

## 1. Scope and objectives

Complete the mandatory B5-B8 backend work for the Switchboard shared support
inbox while preserving the existing B1-B4 architecture:

- B5: workspace-scoped conversation listing, history, claims, close, and reopen.
- B6: persistent, idempotent outbound messaging through Pigeon.
- B7: authenticated workspace WebSockets with shared event sequencing and replay.
- B8: protected grader endpoints that invoke application services.
- Add the required implementation work log without changing assessment
  documents, simulators, or the grading harness.

## 2. Assessment documents and code consulted

`BRIEF.md` was treated as the primary specification. The implementation work
consulted:

- `BRIEF.md`
- `START_HERE.md`
- `SUBMISSION.md`
- `PIGEON.md`
- `REFERENCE.html`
- `switchboard.json`
- Docker Compose configuration and environment configuration
- Existing B1-B4 server bootstrap, modules, repositories, types, indexes,
  authentication, Redis/database helpers, and package configuration
- The assessment harness and provider simulator source for the relevant
  request and response contracts

`REFERENCE.pdf` was identified but could not be text-extracted with the
available tools. It was not treated as independently reviewed evidence; the
readable HTML reference and other project contracts were used instead.

## 3. Implementation details and progress record

The work proceeded in the requested B5, B6, B7, B8 order. The earlier
`B5-B8-backend-implementation.md` file records the initial implementation
summary; this file is the required, more complete batch log.

### B5 — Conversation APIs

- Added workspace-member-authorized conversation listing at
  `GET /api/conversations?workspace=<id>` with newest-activity ordering and
  cursor-based pagination.
- Added workspace-scoped conversation message history.
- Added atomic claim, close, and reopen operations. Identity and ownership are
  derived from authenticated membership rather than browser-supplied user or
  role values.
- Used the existing conversation and message repositories; workspace-scoped
  lookups prevent cross-workspace access.

### B6 — Outbound messaging

- Added `POST /api/messages?workspace=<id>` for authenticated replies.
- Added persistent MongoDB idempotency records and a durable outbound queue.
  The application persists work before returning acceptance to the caller.
- Added a background sender using the workspace's configured Pigeon
  credentials and the documented send contract.
- Retries reuse the persisted idempotency key and client reference, including
  after ambiguous outcomes. Retryable provider responses are rescheduled;
  message state records terminal provider failures.
- Added a shared Redis per-workspace rate limiter. Provider credentials remain
  server-side.

### B7 — WebSockets

- Added `GET /ws?workspace=<id>&after=<sequence>`.
- Upgrade handling checks the existing HTTP session and workspace membership
  before subscribing.
- Added Redis-backed per-workspace sequence allocation, event deduplication,
  persistence, and Pub/Sub so multiple application instances can deliver
  workspace events.
- Added replay from the supplied sequence and event publication for
  conversation/message creation and changes, assignment, and delivery status.

### B8 — Grader endpoints

- Added `POST /__grader/reset`, `GET /__grader/snapshot`,
  `POST /__grader/reply`, and `POST /__grader/claim`.
- Routes require the configured grader token in `x-grader-token` and compare
  it using a constant-time comparison.
- Grader reply and claim operations call the same outbound and conversation
  services as the application.
- Reset removes application records and namespaced `switchboard:*` Redis
  state; it does not drop databases or collections. The reset endpoint was not
  invoked during implementation.

## 4. Architecture and design decisions

- Preserved Express, MongoDB, Redis, and the existing B1-B4 modules.
- Kept route handlers thin and placed workflows in service modules.
- Used MongoDB records and existing indexes for durable outbound queueing,
  idempotency, and concurrent operation safety.
- Used Redis Lua operations for shared rate limiting and atomic event
  sequencing/persistence/publication.
- Kept only live WebSocket connection objects process-local; workspace
  membership, event history, sequencing, and cross-instance delivery use
  shared infrastructure.
- Added `ws` and `@types/ws` because the existing backend had no WebSocket
  server dependency.
- No new environment variables were added; existing configuration is reused.

## 5. Prompts and instructions used

This section summarizes actual user-provided instructions; it does not
reconstruct or invent a conversation transcript:

- Implement the remaining mandatory B5-B8 backend scope in that order and
  preserve B1-B4.
- Follow `BRIEF.md` and documented provider/harness contracts; do not invent
  provider behavior.
- Reuse existing repositories, authentication, MongoDB, Redis, and services.
- Keep grader actions on shared application business logic.
- Do not modify the grader harness, provider simulator, assessment documents,
  or frontend; exclude optional billing and search work.
- Do not run tests, typechecks, builds, assessment checks, or destructive
  database operations; do not claim unrun checks passed.
- Maintain implementation work logs, distinguish them from transcript exports,
  and do not record secrets.

## 6. Files created and modified

### Created for B5-B8

- `scaffold/server/src/services/conversation.service.ts`
- `scaffold/server/src/services/grader.service.ts`
- `scaffold/server/src/services/outbound-message.service.ts`
- `scaffold/server/src/services/workspace-event.service.ts`
- `scaffold/server/src/services/workspace-websocket.service.ts`
- `ai-logs/B5-B8-IMPLEMENTATION-LOG.md` (this work log)

### Modified for B5-B8

- `scaffold/server/src/index.ts`
- `scaffold/server/src/modules/conversations/conversation.repository.ts`
- `scaffold/server/src/modules/conversations/routes.ts`
- `scaffold/server/src/modules/grader/routes.ts`
- `scaffold/server/src/modules/messages/idempotency.repository.ts`
- `scaffold/server/src/modules/messages/idempotency.types.ts`
- `scaffold/server/src/modules/messages/message.repository.ts`
- `scaffold/server/src/modules/messages/routes.ts`
- `scaffold/server/src/modules/webhooks/pigeon/pigeon-webhook.service.ts`
- `scaffold/server/src/modules/webhooks/pigeon/routes.ts`
- `scaffold/server/src/shared/database/indexes.ts`
- `scaffold/server/package.json`
- `scaffold/server/package-lock.json`

The Pigeon webhook changes connect existing inbound/status processing to the
shared event service. No earlier B4 work log was overwritten.

## 7. Security and resilience decisions

- Conversation operations check membership and scope database access by
  workspace.
- Outbound work is persisted before request acceptance and retries retain the
  same provider idempotency key, avoiding a new key after an ambiguous result.
- Pigeon credentials are used server-side and are not returned to clients.
- Redis provides shared rate-limit and event coordination rather than
  process-local counters or locks.
- WebSocket connections are authenticated and authorized before workspace
  subscription; replay queries are workspace-scoped.
- Grader routes reject missing or incorrect tokens with constant-time
  comparison.
- Logs avoid recording tokens, credentials, cookies, signatures, or message
  payloads.
- Reset was not executed, and no database was dropped or cleared during this
  work.

## 8. Known limitations and unresolved issues

- No tests, typechecks, builds, or assessment checks were run. Compilation,
  runtime behavior, and exact grading compatibility therefore remain
  unverified.
- `REFERENCE.pdf` could not be text-extracted; its contents were not
  independently verified against the HTML reference.
- Redis event history is unbounded and relies on Redis retaining its data.
  Application-process restarts do not clear it, but Redis data loss/restart
  behavior depends on the supplied Redis persistence configuration.
- Grader reset does not coordinate cancellation of a Pigeon request already
  in flight on another server.
- Actual Copilot transcript exports are still a separate submission task and
  are not included or replaced by this work log.

## 9. Assumptions recorded

- Existing project configuration supplies the Pigeon URL/credentials, Redis
  connection, and grader token required by these features.
- The contracts in `BRIEF.md`, `PIGEON.md`, the readable reference, simulator,
  and harness are authoritative where they are available; `BRIEF.md` takes
  precedence.
- Redis is shared by the application instances that need cross-instance
  rate-limit and WebSocket coordination.
- The grader invokes reset between assessment phases rather than concurrently
  with application traffic. Concurrent in-flight sends are still a known
  limitation.

## 10. Intentionally excluded

- Frontend development or UI changes.
- Optional Paybox/billing, Elasticsearch/search, and encrypted private notes.
- Pigeon simulator, grader harness, Docker Compose, or assessment document
  changes.
- Test users, fake production data, or database reset execution.
- Exporting or fabricating AI conversation transcripts.

## Verification statement

Implementation files and this log were created/updated. No test, typecheck,
build, or assessment result is claimed.

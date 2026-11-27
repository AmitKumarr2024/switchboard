# B5-B8 backend implementation work log

This file is an implementation summary, not an exported Copilot conversation
transcript. Keep actual transcript exports as separate, unedited files in
`ai-logs/` before assessment submission.

## Scope implemented

- B5: workspace-member-only conversation listing and history, stable cursor
  pagination, atomic claims tied to the authenticated subject, and close/reopen
  transitions.
- B6: authenticated reply queueing, persistent MongoDB idempotency records,
  a background Pigeon sender, shared Redis workspace rate limiting, retry
  backoff, and reuse of the same Pigeon idempotency key after ambiguous
  outcomes.
- B7: authenticated workspace WebSocket upgrades, Redis-backed per-workspace
  sequence numbers and replay history, Pub/Sub delivery between instances,
  and frames for inbound/outbound messages, status, assignment, creation, and
  conversation state changes.
- B8: constant-time grader-token checks, application-scoped reset, the
  specified snapshot shape, and grader reply/claim operations routed through
  the shared application services.

## Architectural decisions

- The application reply endpoint is `POST /api/messages?workspace=<id>` with
  an `Idempotency-Key` header and `{ "contact", "text", "client_ref"? }`.
- MongoDB remains the durable outbound queue and operation-claim store.
  Pigeon retries reuse the persisted request and idempotency key.
- Redis Lua scripts atomically reserve per-workspace send capacity and append,
  sequence, deduplicate, and publish WebSocket events.
- WebSocket clients are held in a per-process connection registry; data,
  sequencing, and cross-instance event distribution are shared through Redis.
- Grader reset deletes application collection documents and `switchboard:*`
  Redis keys. It does not drop databases or collections.
- No new environment variables were needed. The existing Pigeon URL, API-key
  mappings, Redis URL, and grader token settings are reused.

## Files created

- `scaffold/server/src/services/conversation.service.ts`
- `scaffold/server/src/services/outbound-message.service.ts`
- `scaffold/server/src/services/workspace-event.service.ts`
- `scaffold/server/src/services/workspace-websocket.service.ts`
- `scaffold/server/src/services/grader.service.ts`
- Runtime dependency `ws` and development dependency `@types/ws` were added
  to the server package manifest and lockfile.

## Files modified

- `scaffold/server/src/index.ts`
- `scaffold/server/src/modules/conversations/conversation.repository.ts`
- `scaffold/server/src/modules/conversations/routes.ts`
- `scaffold/server/src/modules/messages/idempotency.repository.ts`
- `scaffold/server/src/modules/messages/idempotency.types.ts`
- `scaffold/server/src/modules/messages/message.repository.ts`
- `scaffold/server/src/modules/messages/routes.ts`
- `scaffold/server/src/modules/grader/routes.ts`
- `scaffold/server/src/modules/webhooks/pigeon/routes.ts`
- `scaffold/server/src/modules/webhooks/pigeon/pigeon-webhook.service.ts`
- `scaffold/server/src/shared/database/indexes.ts`
- `scaffold/server/package.json`
- `scaffold/server/package-lock.json`

## Known limitations and outstanding work

- No tests, typechecks, builds, or assessment checks were run, as instructed.
- `REFERENCE.pdf` could not be text-extracted with the available tools;
  `REFERENCE.html`, `BRIEF.md`, `PIGEON.md`, the harness, and simulator source
  were used for the corresponding contracts.
- Redis event history is retained without a configured cap and depends on
  Redis remaining available across application-process restarts. Restarting
  Redis itself may remove that history with the supplied Redis configuration.
- Grader reset is intended to run between check phases; it does not coordinate
  cancellation of a provider request already in flight on another server.
- Exported AI transcripts are still required; this summary is not a substitute.

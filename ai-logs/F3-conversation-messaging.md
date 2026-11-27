# F3 — Conversation Details and Messaging Work Log

**Artifact type:** Implementation work log, not an exported AI conversation
transcript. No transcript content is fabricated here.

**Status:** Implemented in source; unverified. No tests, typechecks, builds,
assessment checks, or visual viewport inspections were run.

## Objective and scope

Add the F3 conversation details/history and outbound reply interface using the
existing React, TypeScript, Redux Toolkit, and RTK Query setup. Use only actual
backend contracts; do not add backend features or synthetic messages/statuses.

## Backend contracts consulted and used

- `GET /api/conversations/:conversationId/messages?workspace=<id>&limit=<n>&after=<cursor>`
  requires session authentication and workspace membership. The response is
  `{ messages, nextCursor }`; messages are chronological (oldest first), and
  the opaque `after` cursor advances to newer messages.
- `POST /api/messages?workspace=<id>` requires authentication, workspace
  membership, same-origin validation, an `Idempotency-Key` header, and
  `{ contact, text }`. The backend returns `202 { message }` after queuing the
  reply; this is not a delivery confirmation.
- Message records expose backend `direction`, `text`, timestamps, optional
  provider/client references, and a nullable delivery status (`queued`,
  `sent`, `delivered`, or `failed` for outbound messages).
- There is no separate conversation-details route or latest-message endpoint.
  The selected conversation's contact, assignment, and status therefore come
  from the workspace-scoped conversation listing.

## Implementation details

- Added a typed `messageApi` infinite query and reply mutation, injected into
  the existing `baseApi`. Both use its cookie-credentialed `fetchBaseQuery`.
- Added response parsers for actual message pages and reply envelopes, plus
  workspace/conversation-scoped `Message` cache tags.
- Added message history with inbound/outbound distinction, timestamps,
  backend-reported delivery statuses, loading skeletons, empty/error/retry
  states, and a cursor-based “Load more messages” control.
- Added a reply composer that trims input, disables empty/pending submissions,
  guards against rapid duplicate submits, and generates an
  `Idempotency-Key`. An ambiguous network/server failure retains the same key
  for retries. A definite client rejection leaves the draft editable.
- RTK Query invalidates the relevant message and conversation tags after a
  reply. The accepted server response is added to an already fully-loaded
  history cache only when it can be placed in order without skipping unloaded
  pages. No optimistic or fabricated delivery state is shown.
- Composer draft/retry state is temporary component state keyed by conversation
  in the mounted inbox, cleared on workspace change. It is not stored in
  browser storage and does not survive a full page reload.
- Existing conversation selection remains in Redux. RTK Query owns server
  history and mutation state; message records are not copied into a Redux
  slice.

## Files created

- `scaffold/web/src/features/inbox/message.types.ts`
- `scaffold/web/src/features/inbox/messageApi.ts`
- `scaffold/web/src/features/inbox/ConversationDetails.tsx`
- `scaffold/web/src/features/inbox/conversation-details.css`

## Files modified

- `scaffold/web/src/features/inbox/ConversationInbox.tsx` — mounts details for
  selected conversations and keeps temporary composer state keyed by ID.
- `scaffold/web/src/features/inbox/conversationApi.ts` — shared conversation
  action endpoints and cache-tag helpers used by F4.
- `scaffold/web/src/services/baseApi.ts` — added the message cache tag type.
- `scaffold/web/src/features/auth/authSlice.ts`,
  `scaffold/web/src/features/workspaces/workspaceSlice.ts`, and
  `scaffold/web/src/features/inbox/conversationSlice.ts` — clear session or
  selection state on API `401` responses.
- `scaffold/web/src/layouts/AppShell.tsx` and `scaffold/web/src/styles.css` —
  integrated the details layout, responsive shell, and notifications.
- `scaffold/web/src/store/store.ts` and `scaffold/web/src/store/selectors.ts`
  — registered/selected shared UI state used by the integrated application.

No backend files, dependency manifests, `.env` files, or final files were
deleted.

## Design and responsive decisions

- Desktop uses a list/details layout; narrower layouts replace the list screen
  with a navigable details screen and a back-to-inbox control.
- Message bubbles use backend direction values and are constrained to readable
  widths. The composer remains at the bottom of the details panel.
- The details heading receives focus when the narrow-screen details screen
  opens; returning to the list restores focus to its heading.
- No customer profile fields, agent names, or delivery states are invented.
  Available identifiers are shown as supplied by the backend.

## Limitations and incomplete work

- The backend history endpoint starts at the oldest message and paginates
  forward. It has no newest-message lookup or conversation-detail API. For a
  long history, reaching the newest inbound message requires loading pages;
  after a reply, the new record is appended locally only if all pages were
  already loaded.
- WebSocket message event frames omit message text and use invalidation rather
  than synthesizing message records. A newly arrived inbound message outside
  the currently loaded history pages may not be visible until the user loads
  more history; this backend contract limitation is also recorded in F4.
- Drafts and retry keys are in memory only. Reloading during an ambiguous send
  loses the retry key; no browser storage was introduced.
- Requested viewport sizes were not inspected.
- No tests, typechecks, builds, or assessment checks were run.

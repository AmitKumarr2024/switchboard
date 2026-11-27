# F4 — Conversation Actions and Realtime Work Log

**Artifact type:** Implementation work log, not an exported AI conversation
transcript. No transcript content is fabricated here.

**Status:** Implemented in source; unverified. No tests, typechecks, builds,
assessment checks, or visual viewport inspections were run.

## Objective and scope

Integrate the existing backend conversation actions and authenticated
workspace WebSocket stream. Keep backend authorization authoritative and do
not expose session cookies or tokens to JavaScript.

## Backend contracts consulted and used

- `POST /api/conversations/:conversationId/claim?workspace=<id>` returns
  `{ conversation }`; the server derives the claimant from the authenticated
  session and returns `409` if another agent already holds the conversation.
- `POST /api/conversations/:conversationId/close?workspace=<id>` and
  `POST /api/conversations/:conversationId/reopen?workspace=<id>` return
  `{ conversation }`.
- These POST routes require a session, workspace membership, and same-origin
  validation. Requests use the existing RTK Query base API with credentials
  included.
- The WebSocket endpoint is `GET /ws?workspace=<id>&after=<sequence>`.
  The server authenticates through the HTTP-only session cookie on the
  same-origin browser handshake, verifies workspace membership, replays frames
  after the supplied sequence, and then streams live frames.
- Frames contain increasing `seq` and `type` values. Known events cover
  conversation creation/update/assignment/status and message inbound/outbound
  /delivery-status changes. Event payloads are sparse; message events do not
  include the message text.

## Implementation details

- Added RTK Query mutations for claim, close, and reopen, with workspace and
  conversation-scoped invalidation. The UI disables conflicting/duplicate
  actions, displays assignment/status from backend data, and reports success
  or failure through accessible notifications.
- Added `realtimeSlice` to retain connection status and last sequence per
  workspace in Redux. It resets stream state on logout, session expiry, or
  subject change; it stores no event message payloads.
- Added `RealtimeBridge`, which constructs a same-origin `ws:`/`wss:` URL with
  workspace and `after` parameters. The browser handles the HTTP-only cookie
  handshake; JavaScript never reads or sends the cookie.
- Duplicate/stale sequence frames are ignored. Sequence gaps trigger
  workspace-scoped conversation and message cache invalidation before the
  observed sequence is recorded. Relevant frames invalidate RTK Query tags;
  no frame creates duplicate conversation/message records.
- Unexpected closes reconnect with exponential backoff capped at 15 seconds.
  Offline/online events update connection state and resume the stream.
  Connection states displayed in the shell are Connecting, Connected,
  Reconnecting, and Disconnected.

## Files created

- `scaffold/web/src/features/realtime/realtimeSlice.ts`
- `scaffold/web/src/features/realtime/RealtimeBridge.tsx`

## Files modified

- `scaffold/web/src/features/inbox/conversationApi.ts` — claim/close/reopen
  mutations and scoped cache invalidation.
- `scaffold/web/src/features/inbox/ConversationDetails.tsx` and
  `conversation-details.css` — conversation actions and status/assignment
  presentation.
- `scaffold/web/src/store/store.ts` and `scaffold/web/src/store/selectors.ts`
  — register and select realtime state.
- `scaffold/web/src/layouts/AppShell.tsx` and `scaffold/web/src/styles.css`
  — mount the bridge and show connection status.
- `scaffold/web/src/features/auth/authSlice.ts`,
  `scaffold/web/src/features/workspaces/workspaceSlice.ts`, and
  `scaffold/web/src/features/inbox/conversationSlice.ts` — clear auth,
  membership, or selection state on API `401` results.

No backend files, dependency manifests, `.env` files, or final files were
deleted.

The message cache tags consumed by the bridge were introduced with the F3
`messageApi` in this same coordinated implementation batch.

## Resilience and security decisions

- Workspace IDs are sent as routing parameters, never accepted as proof of
  authorization. Every API and WebSocket request remains subject to backend
  membership checks.
- No session cookie or authentication token is placed in a URL, Redux, or
  browser storage.
- Sequence state is in-memory Redux state. On a page reload it starts at zero
  and asks the backend to replay the stream; it is not persisted to browser
  storage.
- A sequence gap is repaired by re-fetching canonical workspace-scoped API
  data rather than attempting to synthesize missed server records.

## Limitations and incomplete work

- The browser WebSocket API does not expose the HTTP status when an upgrade is
  rejected. A session-expired handshake can therefore appear as a failed
  connection and continue through reconnect backoff until the app's normal
  session state changes.
- Sparse message events carry IDs/references but not message text. Cache
  invalidation cannot show an inbound message newer than the loaded history
  cursor when the backend history API has no latest-message query. The user
  may need to load additional history pages. No fake messages are created.
- A sequence gap triggers canonical query invalidation and advances to the
  observed sequence; it does not individually replay missing events in the
  client.
- WebSocket reconnection behavior and event handling were not runtime-tested.
- No tests, typechecks, builds, assessment checks, or requested viewport
  inspections were run.

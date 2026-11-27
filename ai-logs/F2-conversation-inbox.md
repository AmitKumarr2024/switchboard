# F2 — Conversation Inbox Work Log

**Artifact type:** Implementation work log, not an exported AI conversation
transcript. Actual session transcript exports must remain separate, unedited
submission artifacts.

**Status:** F2 implementation and the subsequent master frontend integration are
present in source. They remain unverified: no tests, typechecks, builds,
assessment checks, or viewport inspections were run.

## Scope

Implement the conversation inbox only, using the existing authenticated F1
frontend and the actual backend conversation API. Do not implement F3 message
history/details or replies, or F4 real-time functionality.

## Sources consulted

- `BRIEF.md`
- `REFERENCE.html`
- `ai-logs/F1-frontend-foundation.md`
- Existing F1 app shell, Redux store, slices, selectors, typed hooks, and
  `baseApi`
- `scaffold/server/src/modules/conversations/routes.ts`
- `scaffold/server/src/modules/conversations/conversation.repository.ts`
- `scaffold/server/src/modules/conversations/conversation.types.ts`
- `scaffold/server/src/services/conversation.service.ts`
- `scaffold/server/src/modules/messages/message.repository.ts` and
  `message.types.ts` to determine whether the list contract supplied previews

## Actual backend contract used

The backend mounts `GET /api/conversations` and requires both an authenticated
session and workspace membership. The actual request supports:

- `workspace=<id>` — required and checked by backend membership middleware.
- `limit=<number>` — optional; defaults to 50 and accepts values from 1 to 99.
- `before=<opaque cursor>` — optional base64url cursor for the next page.

The response is `{ conversations, nextCursor }`; `nextCursor` is either an
opaque string or `null`. The repository sorts by `lastActivityAt` descending
and then `_id` descending. Each conversation contains `id`, `workspaceId`,
`contact`, `status` (`open` or `closed`), `assigneeId`, `createdAt`,
`lastActivityAt`, and `updatedAt`.

The listing endpoint does not accept search or status-filter parameters. It
does not return a latest-message preview. Although a separate history endpoint
exists, it pages messages oldest-first and does not provide a latest-message
lookup contract; F2 does not issue one request per conversation or fabricate a
preview.

## Implementation details

- Added an RTK Query `getConversations` infinite query injected into the
  existing `baseApi`. It requests pages with `workspace`, `limit`, and
  `before`, uses credentials from the shared `fetchBaseQuery`, and validates
  the backend response shape.
- The opaque `nextCursor` is used as the next page parameter. Cache tags cover
  the workspace list and individual conversations. Query cache keys are
  workspace-scoped. The query refetches when mounted or when its workspace
  argument changes, and the UI reads `currentData` to avoid displaying a
  previous workspace's results while a new workspace request is loading.
- Added Redux UI state for the selected conversation ID, clearing it when the
  active workspace changes or authentication is lost.
- A `401` from the conversation endpoint returns the application to its
  unauthenticated state. A `403` shows an access error without displaying a
  previously cached list.
- The inbox renders backend-provided contact, activity time, status, and
  assignee fields, plus loading skeletons, empty state, retry states, and a
  cursor-based “Load more” control.
- Search and status filter controls were omitted because the list route does
  not implement those query parameters.

## Initial responsive design decisions

- Inbox styles use a mobile-first single-column conversation row and
  progressively switch to a wider desktop row layout.
- The existing shell stacks its sidebar above the content on narrow screens;
  larger screens retain the persistent sidebar.
- Contact identifiers can wrap, metadata is constrained, and workspace labels
  truncate to reduce horizontal overflow.
- The requested viewport sizes were not opened or visually inspected. No
  responsive verification is claimed.
  The later drawer and list/details breakpoints are recorded in the master
  integration update below.

## Files created

- `scaffold/web/src/features/inbox/conversation.types.ts`
- `scaffold/web/src/features/inbox/conversationApi.ts`
- `scaffold/web/src/features/inbox/conversationSlice.ts`
- `scaffold/web/src/features/inbox/ConversationInbox.tsx`
- `scaffold/web/src/features/inbox/inbox.css`
- `ai-logs/F2-conversation-inbox.md` (this work log)

## Files modified

- `scaffold/web/src/services/baseApi.ts` — added conversation and message tag
  types during the integrated batch.
- `scaffold/web/src/store/store.ts` — registered conversation UI state.
- `scaffold/web/src/store/selectors.ts` — selected-conversation selector.
- `scaffold/web/src/features/auth/authSlice.ts` — handles session expiry from
  authenticated API requests.
- `scaffold/web/src/features/workspaces/workspaceSlice.ts` — clears
  memberships when an authenticated API request returns `401`.
- `scaffold/web/src/layouts/AppShell.tsx` — mounts the inbox in the existing
  application shell.

No backend, `.env`, dependency manifest, or assessment harness changes were
made for F2.

## Initial F2 implementation limitations

- No tests, typechecks, builds, assessment checks, or visual viewport checks
  were run; implementation remains unverified.
- The conversation list response does not provide a latest-message preview.
- The backend list route offers no search or status-filter query contract, so
  neither is implemented.
- At the time of the initial F2 implementation, details/history, reply
  composer, claims/status actions, and real-time updates remained for F3-F5.

## Security and exclusions

- Workspace IDs are taken from the F1 membership selector and sent as a
  request parameter, but backend membership checks remain authoritative.
- The UI displays only data returned by the workspace-scoped backend route.
- During the original F2 phase, F3 messaging/details, F4 real-time features,
  backend changes, destructive operations, and transcript fabrication were
  excluded. The later master-batch implementation is recorded below.

## Master frontend integration update

The later F2-F5 integration batch extended the inbox layout with a selected
conversation panel. This section records the final F2-facing behavior without
changing the original phase scope above:

- The listing remains the actual workspace-scoped cursor API described above.
  Search, status filters, and latest-message previews remain omitted because
  the backend list response does not provide those contracts.
- Selecting an item opens the details panel on desktop and a separate
  navigable detail screen at narrower widths. The selected ID remains in the
  existing Redux UI slice; clearing selection and workspace switching remain
  supported.
- The list retains cursor-based load-more, loading, empty, retry, and
  authorization states. Workspace-scoped `currentData` is used so a prior
  workspace list is not rendered as the active workspace's data.
- F2-associated source changes in this master batch include
  `scaffold/web/src/features/inbox/ConversationInbox.tsx`,
  `scaffold/web/src/features/inbox/conversationApi.ts`,
  `scaffold/web/src/features/inbox/inbox.css`, and
  `scaffold/web/src/features/inbox/conversation.types.ts`. Related details
  and messaging behavior is documented in `F3-conversation-messaging.md`.
- No final files were removed. The prior `ConversationInbox.tsx` implementation
  was replaced with the integrated version at the same path.

Current remaining F2 limitations: the backend list has no search or status
filters and returns no latest-message preview. The requested viewport matrix
has not been visually inspected. All verification remains unperformed.

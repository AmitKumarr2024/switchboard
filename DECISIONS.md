# Switchboard — Technical Decisions

## What We Built
Switchboard is a multi-workspace customer support inbox built with **Node.js, Express, TypeScript, MongoDB, Redis, React, Vite, and Redux Toolkit**.

- OIDC authentication with secure cookie-based sessions and workspace-level authorization.
- MongoDB persistence for workspaces, memberships, conversations, messages, webhook events, and idempotency records.
- Secure Pigeon inbound webhooks with HMAC signature and timestamp verification.
- Outbound messaging with persistent idempotency, retries, and delivery status tracking.
- Conversation management: listing, pagination, claiming, closing, and reopening.
- Authenticated WebSockets with workspace isolation, event sequencing, and replay.
- Protected grader endpoints for reset, snapshot, reply, and claim.
- Responsive React support inbox with conversation history, reply composer, real-time updates, and conversation actions.
- Redux Toolkit and RTK Query for centralized client state and server data management.

## What We Did Not Build

- Optional billing and Paybox integration.
- Elasticsearch-based search.
- Encrypted private notes.
- Conversation search and status filters, because the current backend listing API does not support them.
- Latest-message previews in the inbox, because the listing response does not provide them.

## Known Limitations and Issues

- Automated tests, typechecks, production builds, and assessment checks have not yet been completed.
- Responsive layouts have not been visually verified at all required viewport sizes.
- WebSocket replay history depends on Redis persistence; Redis data loss can remove replay history.
- Workspace event history currently has no retention limit.
- A grader reset overlapping an in-flight provider send remains a coordination edge case.
- The WebSocket client may retry after a rejected handshake until authentication state is refreshed.

## Verification Status
Infrastructure checks using `npm run doctor` passed for Node.js, Docker, MongoDB, Redis, Pigeon, Mock IdP, and Paybox.

Application correctness and assessment compliance remain unverified. No passing assessment score is claimed.

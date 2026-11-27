# Switchboard

Switchboard is a multi-workspace customer support inbox where support agents can manage conversations, send replies, and receive real-time updates.

The application integrates with the Pigeon messaging simulator and uses OIDC authentication through the provided Mock Identity Provider.

## Tech Stack

### Backend

- Node.js
- Express
- TypeScript
- MongoDB
- Redis
- WebSockets

### Frontend

- React
- Vite
- TypeScript
- Redux Toolkit
- RTK Query

### Supporting Services

- Pigeon messaging simulator
- Mock OIDC Identity Provider
- Paybox simulator
- Docker Compose

## Core Features

- Multi-workspace support with workspace-level data isolation.
- OIDC login and session management.
- Conversation inbox with pagination.
- Message history and outbound replies.
- Idempotent message sending.
- Pigeon webhook signature verification.
- Message delivery status tracking.
- Conversation claiming, closing, and reopening.
- Real-time updates using authenticated WebSockets.
- Event sequencing and replay.
- Protected grader endpoints for assessment and testing.

## Project Structure

```
starter/
├── scaffold/
│   ├── server/       # Express backend
│   └── web/          # React frontend
├── harness/          # Assessment and verification scripts
├── ai-logs/          # Implementation work logs
├── README.md
├── DECISIONS.md
└── switchboard.json
```

## Prerequisites

- Node.js 22 or compatible version
- npm
- Docker Desktop with Docker Compose
- Git

MongoDB and Redis must be available before starting the application.

## Local Development

Run commands from the repository root unless otherwise specified.

### 1. Start supporting services

```sh
npm run up
```

This starts the supporting Docker services, including Pigeon, Mock Identity Provider, Redis, and Paybox.

If MongoDB cannot start because host port `27017` is already occupied, check the existing MongoDB service and its connection configuration before changing ports or stopping containers.

### 2. Start the backend

Open a separate terminal:

```sh
npm run scaffold:server
```

The backend listens on port `4000`.

### 3. Start the frontend

Open another terminal:

```sh
cd scaffold/web
npm run dev
```

The frontend is available at [http://localhost:5173/](http://localhost:5173/).

### 4. Check infrastructure

From the repository root:

```sh
npm run doctor
```

The doctor script checks the development environment and supporting services. Passing this check does not prove that all application features or assessment requirements work correctly.

## Local Service Ports

| Service | Port |
|---|---:|
| Frontend | 5173 |
| Backend API | 4000 |
| Pigeon | 4010 |
| Mock Identity Provider | 4020 |
| Paybox | 4030 |
| Redis | 6379 |
| MongoDB | 27017 |

The frontend uses the Vite development proxy for backend API and authentication requests.

## Authentication Flow

The expected browser authentication flow is:

1. The user opens the frontend on port `5173`.
2. The frontend initiates login through the backend.
3. The backend redirects the user to the Mock Identity Provider on port `4020`.
4. The Identity Provider authenticates the selected assessment user.
5. The backend handles the authentication callback on port `4000`.
6. The user is redirected back to the frontend.

The frontend should ultimately return to port `5173` after successful authentication.

## Main API Endpoints

### Application

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/healthz` | Health check |
| POST | `/webhooks/pigeon` | Receive Pigeon webhook events |

### Authentication

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/auth/login` | Start authentication |
| GET | `/auth/callback` | Handle OIDC callback |
| GET | `/api/me` | Get current user |

### Conversations

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/conversations?workspace=<id>` | List conversations |
| GET | `/api/conversations/:conversationId/messages?workspace=<id>&limit=<n>&after=<cursor>` | Get message history |
| POST | `/api/conversations/:conversationId/claim?workspace=<id>` | Claim a conversation |
| POST | `/api/conversations/:conversationId/close?workspace=<id>` | Close a conversation |
| POST | `/api/conversations/:conversationId/reopen?workspace=<id>` | Reopen a conversation |
| POST | `/api/messages?workspace=<id>` | Send a message |

Message sending uses an `Idempotency-Key` request header.

### Grader Endpoints

Grader endpoints require the configured `x-grader-token`.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/__grader/reset` | Reset assessment state |
| GET | `/__grader/snapshot` | Inspect assessment state |
| POST | `/__grader/reply` | Simulate a reply |
| POST | `/__grader/claim` | Simulate a claim |

### WebSocket

```text
/ws?workspace=<id>&after=<sequence>
```

The WebSocket connection is authenticated and scoped to the selected workspace.

## Assessment Verification

The repository provides these assessment commands:

```sh
npm run check
npm run check:full
```

Run them only after confirming the configured test database and reset behavior. The full assessment harness may reset application and simulator state.

Also run the relevant frontend checks and inspect the application manually before submission.

## Known Limitations

- Optional Elasticsearch search is not part of the current core implementation.
- Optional billing integration is not implemented.
- Encrypted private notes are not implemented.
- Conversation search and status filters are not available through the current listing API.
- WebSocket replay history depends on Redis persistence.
- Event history currently has no retention limit.
- A reset overlapping an in-flight provider send remains a coordination edge case.
- Responsive behavior and all application flows still require final verification.

## Verification Status

Infrastructure checks have previously passed using `npm run doctor`.

This is an infrastructure result, not a passing application test or assessment score. Application tests, production build, complete harness checks, and visual responsive verification must be recorded only after they have actually been run.

## Additional Documentation

- `DECISIONS.md` — technical decisions, omitted features, and known limitations.
- `ai-logs/` — implementation work logs.
- `switchboard.json` — assessment configuration.

# F1 — Frontend Foundation and Authentication Work Log

**Artifact type:** Implementation work log, not an exported AI conversation
transcript. Actual session transcript exports must remain separate, unedited
submission artifacts.

**Status:** F1 frontend code and its Redux Toolkit + RTK Query correction were
implemented. They are unverified: no tests, typechecks, builds, or assessment
harness commands were run.

## Objective

Establish the React + Vite + TypeScript frontend shell and integrate it with
the existing backend's cookie-based OIDC login/session endpoints. Support
multiple workspace memberships without treating frontend selection as
authorization. Do not implement F2-F5 inbox functionality.

## Assessment and implementation sources consulted

- `BRIEF.md` — primary product, authentication, workspace, and UI requirements.
- `START_HERE.md` — scaffold and test-user context.
- `SUBMISSION.md` — submission and AI-log distinction requirements.
- `switchboard.json` — preserved start/install contract.
- `scaffold/server/src/modules/auth/routes.ts`
- `scaffold/server/src/middleware/authentication.ts`
- `scaffold/server/src/middleware/csrf.ts`
- `scaffold/server/src/services/oidc.service.ts`
- `scaffold/server/src/shared/auth.types.ts`
- `scaffold/server/src/config.ts`
- `scaffold/server/src/index.ts` — route mounts, CORS, and Vite-origin integration.
- Existing frontend `App.tsx`, `main.tsx`, `index.html`, `package.json`,
  `tsconfig.json`, and `vite.config.ts`.

## Implemented

### Authentication and API integration

- Session restoration uses the RTK Query `getCurrentUser` endpoint for
  `GET /api/me`. The shared `baseApi` uses `fetchBaseQuery` with
  `credentials: 'include'`, so browser-managed session cookies are sent.
- Login uses browser navigation to `GET /auth/login`. Vite already proxies
  `/auth` to the backend.
- The backend handles `GET /auth/callback`, sets its HTTP-only session cookie,
  and redirects to the configured web origin on success. No frontend callback
  route was added because the callback is served by the backend.
- Logout calls `POST /auth/logout`, includes credentials, and displays a
  failure in the application if the request does not complete.
- No session credentials are stored in localStorage or sessionStorage.
- `/api/me` data is runtime-validated before it is used by the UI. Loading,
  unauthenticated, authentication/API error, and retry states are provided.
- `logout` is an RTK Query mutation for `POST /auth/logout`. The mutation state
  provides the pending indicator and the auth slice exposes logout errors.

### Workspace selection and application shell

- Workspace choices and roles come only from the authenticated `/api/me`
  response.
- Multiple memberships can be selected. The active selection is held in
  the workspace slice and checked against the returned membership list.
- The shell shows Switchboard branding, workspace selector, active role,
  identity, navigation, sign-out, and a responsive main content area.
- A dedicated state explains when a signed-in user has no workspace membership.
- The dashboard is foundation-only. It does not fetch or display conversations
  or implement inbox actions.

## API contracts used

- `GET /auth/login` — initiates OIDC login; opened as browser navigation.
- `GET /auth/callback` — backend callback that establishes the session and
  redirects to the configured web origin.
- `GET /api/me` — returns `{ "sub": string, "workspaces": [{ "id": string,
  "role": "admin" | "agent" }] }`, or `401` without a session.
- `POST /auth/logout` — invalidates the session and clears its cookie; the
  backend requires a same-origin request.

No backend behavior or API contract was changed.

## Decisions

- Reused the existing Vite `/auth` and `/api` development proxies and the
  backend-configured web origin; no environment or secret changes were needed.
- Used `configureStore` with `auth`, `workspace`, and RTK Query API reducers;
  added the API middleware and typed `useAppDispatch`/`useAppSelector` hooks.
- The auth slice stores the authenticated subject and session status; the
  workspace slice stores membership records and the active workspace ID.
  RTK Query remains the request/cache layer. The slices hold the small
  application state explicitly required by this architecture, rather than a
  second copy of the full `/api/me` response.
- Workspace selection is held in Redux memory, not browser storage. A page
  reload therefore selects the first membership returned by `/api/me`.
- Added `@reduxjs/toolkit` and `react-redux`; no other dependencies were added.
- Replaced the application-owned AuthContext/WorkspaceContext with the Redux
  Provider and typed Redux hooks. React Redux's Provider remains the only
  provider used for shared frontend state.
- Removed the placeholder health-check UI in favor of session restoration.

## Files created

- `scaffold/web/src/types/auth.ts`
- `scaffold/web/src/services/baseApi.ts`
- `scaffold/web/src/features/auth/authApi.ts`
- `scaffold/web/src/features/auth/authSlice.ts`
- `scaffold/web/src/features/workspaces/workspaceSlice.ts`
- `scaffold/web/src/store/store.ts`
- `scaffold/web/src/store/hooks.ts`
- `scaffold/web/src/store/selectors.ts`
- `scaffold/web/src/components/SessionState.tsx`
- `scaffold/web/src/pages/LoginPage.tsx`
- `scaffold/web/src/pages/NoWorkspacePage.tsx`
- `scaffold/web/src/layouts/AppShell.tsx`
- `scaffold/web/src/styles.css`
- `ai-logs/F1-frontend-foundation.md` (this work log)

## Files modified

- `scaffold/web/src/App.tsx`
- `scaffold/web/src/main.tsx`
- `scaffold/web/src/layouts/AppShell.tsx`
- `scaffold/web/src/pages/NoWorkspacePage.tsx`
- `scaffold/web/package.json`
- `scaffold/web/package-lock.json`

## Files removed during the Redux migration

- `scaffold/web/src/features/auth/AuthContext.tsx`
- `scaffold/web/src/features/workspaces/WorkspaceContext.tsx`
- `scaffold/web/src/services/api.ts` (its session request logic is now in
  `baseApi`/`authApi`; login remains browser navigation)

No backend, `.env`, or assessment files were modified.

## Limitations and unverified work

- No tests, typechecks, builds, or assessment checks were run, as instructed.
  No verification result is claimed.
- Redux Toolkit and React Redux were installed through the frontend package
  manager because they were not present in the frontend manifest. This was
  dependency setup, not validation.
- Workspace choice is not persisted across reloads; it defaults to the first
  workspace in the authenticated response.
- The visible inbox navigation and workspace shell are placeholders for
  subsequent phases; conversation listing, details, realtime updates, replies,
  claims, and settings are not implemented.
- Identity display uses the `sub` value because the current `/api/me` contract
  does not provide a display name.

## Intentionally excluded

- F2-F5 inbox features and any backend business-logic changes.
- Conversation APIs, message sending UI, WebSockets, private notes, settings,
  and billing UI.
- New environment variables or browser storage of credentials.
- AI transcript fabrication or edits. This file is a work log only.

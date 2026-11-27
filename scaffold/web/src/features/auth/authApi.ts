import { baseApi } from '../../services/baseApi';
import type { CurrentUser, WorkspaceMembership } from '../../types/auth';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseMembership(value: unknown): WorkspaceMembership | null {
  if (!isRecord(value) || typeof value.id !== 'string' || value.id.length === 0) {
    return null;
  }
  if (value.role !== 'admin' && value.role !== 'agent') {
    return null;
  }
  return { id: value.id, role: value.role };
}

function parseCurrentUser(value: unknown): CurrentUser {
  if (
    !isRecord(value)
    || typeof value.sub !== 'string'
    || value.sub.length === 0
    || !Array.isArray(value.workspaces)
  ) {
    throw new Error('The server returned an unexpected session response.');
  }

  const workspaces: WorkspaceMembership[] = [];
  const seen = new Set<string>();
  for (const entry of value.workspaces) {
    const membership = parseMembership(entry);
    if (!membership || seen.has(membership.id)) {
      throw new Error('The server returned invalid workspace membership data.');
    }
    seen.add(membership.id);
    workspaces.push(membership);
  }

  return { sub: value.sub, workspaces };
}

export const authApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getCurrentUser: builder.query<CurrentUser, void>({
      query: () => 'api/me',
      transformResponse: parseCurrentUser,
    }),
    logout: builder.mutation<void, void>({
      query: () => ({
        url: 'auth/logout',
        method: 'POST',
        responseHandler: 'text',
      }),
      transformResponse: () => undefined,
    }),
  }),
});

export const {
  useGetCurrentUserQuery,
  useLogoutMutation,
} = authApi;

import { baseApi } from '../../services/baseApi';
import type {
  ConversationPage,
  ConversationQuery,
  ConversationSummary,
} from './conversation.types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isDateString(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function parseConversation(value: unknown): ConversationSummary {
  if (
    !isRecord(value)
    || typeof value.id !== 'string'
    || typeof value.workspaceId !== 'string'
    || typeof value.contact !== 'string'
    || (value.status !== 'open' && value.status !== 'closed')
    || (value.assigneeId !== null && typeof value.assigneeId !== 'string')
    || !isDateString(value.createdAt)
    || !isDateString(value.lastActivityAt)
    || !isDateString(value.updatedAt)
  ) {
    throw new Error('The server returned an invalid conversation.');
  }

  return {
    id: value.id,
    workspaceId: value.workspaceId,
    contact: value.contact,
    status: value.status,
    assigneeId: value.assigneeId,
    createdAt: value.createdAt,
    lastActivityAt: value.lastActivityAt,
    updatedAt: value.updatedAt,
  };
}

function parseConversationPage(value: unknown): ConversationPage {
  if (
    !isRecord(value)
    || !Array.isArray(value.conversations)
    || (value.nextCursor !== null && typeof value.nextCursor !== 'string')
  ) {
    throw new Error('The server returned an invalid conversation page.');
  }

  return {
    conversations: value.conversations.map(parseConversation),
    nextCursor: value.nextCursor,
  };
}

export const conversationApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getConversations: builder.infiniteQuery<
      ConversationPage,
      ConversationQuery,
      string | null
    >({
      infiniteQueryOptions: {
        initialPageParam: null,
        getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
      },
      query: ({ queryArg, pageParam }) => ({
        url: 'api/conversations',
        params: {
          workspace: queryArg.workspaceId,
          limit: queryArg.limit ?? 50,
          ...(pageParam ? { before: pageParam } : {}),
        },
      }),
      transformResponse: parseConversationPage,
      providesTags: (result, _error, { workspaceId }) => [
        { type: 'Conversation', id: `workspace:${workspaceId}` },
        ...(result?.pages.flatMap((page) => page.conversations.map(({ id }) => ({
          type: 'Conversation' as const,
          id,
        }))) ?? []),
      ],
    }),
  }),
});

export const { useGetConversationsInfiniteQuery } = conversationApi;

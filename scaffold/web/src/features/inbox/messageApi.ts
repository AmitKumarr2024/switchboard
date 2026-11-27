import { baseApi } from '../../services/baseApi';
import type {
  ConversationMessage,
  MessageHistoryQuery,
  MessagePage,
  SendReplyArgs,
} from './message.types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isDateString(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function parseMessage(value: unknown): ConversationMessage {
  if (
    !isRecord(value)
    || typeof value.id !== 'string'
    || typeof value.workspaceId !== 'string'
    || typeof value.conversationId !== 'string'
    || (value.direction !== 'inbound' && value.direction !== 'outbound')
    || typeof value.text !== 'string'
    || (
      value.deliveryStatus !== null
      && value.deliveryStatus !== 'queued'
      && value.deliveryStatus !== 'sent'
      && value.deliveryStatus !== 'delivered'
      && value.deliveryStatus !== 'failed'
    )
    || !isDateString(value.createdAt)
    || !isDateString(value.updatedAt)
    || (value.providerMessageId !== undefined && typeof value.providerMessageId !== 'string')
    || (value.clientRef !== undefined && typeof value.clientRef !== 'string')
    || (value.providerStatusAt !== undefined && !isDateString(value.providerStatusAt))
  ) {
    throw new Error('The server returned an invalid message.');
  }

  return {
    id: value.id,
    workspaceId: value.workspaceId,
    conversationId: value.conversationId,
    direction: value.direction,
    text: value.text,
    ...(typeof value.providerMessageId === 'string'
      ? { providerMessageId: value.providerMessageId }
      : {}),
    ...(typeof value.clientRef === 'string' ? { clientRef: value.clientRef } : {}),
    deliveryStatus: value.deliveryStatus,
    ...(typeof value.providerStatusAt === 'string'
      ? { providerStatusAt: value.providerStatusAt }
      : {}),
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

function parseMessagePage(value: unknown): MessagePage {
  if (
    !isRecord(value)
    || !Array.isArray(value.messages)
    || (value.nextCursor !== null && typeof value.nextCursor !== 'string')
  ) {
    throw new Error('The server returned an invalid message page.');
  }
  return {
    messages: value.messages.map(parseMessage),
    nextCursor: value.nextCursor,
  };
}

function parseMessageEnvelope(value: unknown): ConversationMessage {
  if (!isRecord(value) || !('message' in value)) {
    throw new Error('The server returned an invalid reply response.');
  }
  return parseMessage(value.message);
}

function messageListTag(workspaceId: string, conversationId: string) {
  return {
    type: 'Message' as const,
    id: `conversation:${workspaceId}:${conversationId}`,
  };
}

export const messageApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getConversationMessages: builder.infiniteQuery<
      MessagePage,
      MessageHistoryQuery,
      string | null
    >({
      infiniteQueryOptions: {
        initialPageParam: null,
        getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
      },
      query: ({ queryArg, pageParam }) => ({
        url: `api/conversations/${encodeURIComponent(queryArg.conversationId)}/messages`,
        params: {
          workspace: queryArg.workspaceId,
          limit: queryArg.limit ?? 50,
          ...(pageParam ? { after: pageParam } : {}),
        },
      }),
      transformResponse: parseMessagePage,
      providesTags: (result, _error, { workspaceId, conversationId }) => [
        { type: 'Message', id: `workspace:${workspaceId}` },
        messageListTag(workspaceId, conversationId),
        ...(result?.pages.flatMap((page) => page.messages.map(({ id }) => ({
          type: 'Message' as const,
          id: `message:${workspaceId}:${id}`,
        }))) ?? []),
      ],
    }),
    sendReply: builder.mutation<ConversationMessage, SendReplyArgs>({
      query: ({ workspaceId, contact, text, idempotencyKey }) => ({
        url: 'api/messages',
        params: { workspace: workspaceId },
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: { contact, text },
      }),
      transformResponse: parseMessageEnvelope,
      invalidatesTags: (_result, _error, { workspaceId, conversationId }) => [
        messageListTag(workspaceId, conversationId),
        { type: 'Message', id: `workspace:${workspaceId}` },
        { type: 'Conversation', id: `workspace:${workspaceId}` },
        { type: 'Conversation', id: `conversation:${workspaceId}:${conversationId}` },
      ],
    }),
  }),
});

export const {
  useGetConversationMessagesInfiniteQuery,
  useSendReplyMutation,
} = messageApi;

import { useEffect, useRef, type FormEvent } from 'react';
import {
  useClaimConversationMutation,
  useCloseConversationMutation,
  useReopenConversationMutation,
} from './conversationApi';
import {
  messageApi,
  useGetConversationMessagesInfiniteQuery,
  useSendReplyMutation,
} from './messageApi';
import type { ConversationSummary } from './conversation.types';
import type { ConversationMessage } from './message.types';
import { notificationAdded } from '../ui/uiSlice';
import { useAppDispatch } from '../../store/hooks';
import './conversation-details.css';

interface ComposerState {
  draft: string;
  retry: { text: string; idempotencyKey: string } | null;
  error: string | null;
}

interface ConversationDetailsProps {
  conversation: ConversationSummary;
  workspaceId: string;
  userSub: string;
  composerState: ComposerState;
  onComposerStateChange: (state: ComposerState) => void;
  onBack: () => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requestError(error: unknown): { message: string; status?: number | string } {
  if (isRecord(error)) {
    const status = typeof error.status === 'number' || typeof error.status === 'string'
      ? error.status
      : undefined;
    if (isRecord(error.data) && typeof error.data.error === 'string') {
      return { message: error.data.error, status };
    }
    if (typeof error.error === 'string') return { message: error.error, status };
    if (typeof error.message === 'string') return { message: error.message, status };
    if (status === 403) {
      return { message: 'You do not have permission to change this conversation.', status };
    }
    if (status === 409) {
      return { message: 'This conversation changed before the action completed. Refresh and try again.', status };
    }
  }
  return { message: 'The request could not be completed. Please try again.' };
}

function formatTime(value: string): { text: string; dateTime: string | null } {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return { text: 'Time unavailable', dateTime: null };
  return {
    text: new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date),
    dateTime: date.toISOString(),
  };
}

function statusLabel(status: ConversationMessage['deliveryStatus']): string {
  if (status === 'queued') return 'Queued';
  if (status === 'sent') return 'Sent';
  if (status === 'delivered') return 'Delivered';
  if (status === 'failed') return 'Failed';
  return '';
}

function MessageBubble({ message }: { message: ConversationMessage }) {
  const time = formatTime(message.createdAt);
  return (
    <article className={`message-bubble message-bubble--${message.direction}`}>
      <p>{message.text}</p>
      <footer>
        {time.dateTime
          ? <time dateTime={time.dateTime}>{time.text}</time>
          : <span>{time.text}</span>}
        {message.direction === 'outbound' && message.deliveryStatus && (
          <span className={`delivery-status delivery-status--${message.deliveryStatus}`}>
            {statusLabel(message.deliveryStatus)}
          </span>
        )}
      </footer>
    </article>
  );
}

function ConversationActions({
  conversation,
  workspaceId,
  userSub,
}: {
  conversation: ConversationSummary;
  workspaceId: string;
  userSub: string;
}) {
  const dispatch = useAppDispatch();
  const [claim, claimState] = useClaimConversationMutation();
  const [close, closeState] = useCloseConversationMutation();
  const [reopen, reopenState] = useReopenConversationMutation();
  const pending = claimState.isLoading || closeState.isLoading || reopenState.isLoading;
  const assignedToOther = Boolean(
    conversation.assigneeId && conversation.assigneeId !== userSub,
  );

  const notify = (kind: 'success' | 'error', message: string) => {
    dispatch(notificationAdded({ id: crypto.randomUUID(), kind, message }));
  };

  const runAction = async (
    action: () => Promise<unknown>,
    successMessage: string,
  ) => {
    try {
      await action();
      notify('success', successMessage);
    } catch (error) {
      notify('error', requestError(error).message);
    }
  };

  return (
    <div className="conversation-actions" role="group" aria-label="Conversation actions">
      {conversation.assigneeId === userSub ? (
        <button className="detail-button detail-button--quiet" type="button" disabled>
          Assigned to you
        </button>
      ) : (
        <button
          className="detail-button detail-button--quiet"
          type="button"
          disabled={pending || assignedToOther}
          title={assignedToOther ? `Assigned to ${conversation.assigneeId}` : undefined}
          onClick={() => void runAction(
            () => claim({ workspaceId, conversationId: conversation.id }).unwrap(),
            'Conversation claimed.',
          )}
        >
          {claimState.isLoading
            ? 'Claiming…'
            : assignedToOther
              ? 'Assigned to another agent'
              : 'Claim'}
        </button>
      )}
      {conversation.status === 'open' ? (
        <button
          className="detail-button detail-button--danger"
          type="button"
          disabled={pending}
          onClick={() => void runAction(
            () => close({ workspaceId, conversationId: conversation.id }).unwrap(),
            'Conversation closed.',
          )}
        >
          {closeState.isLoading ? 'Closing…' : 'Close'}
        </button>
      ) : (
        <button
          className="detail-button detail-button--primary"
          type="button"
          disabled={pending}
          onClick={() => void runAction(
            () => reopen({ workspaceId, conversationId: conversation.id }).unwrap(),
            'Conversation reopened.',
          )}
        >
          {reopenState.isLoading ? 'Reopening…' : 'Reopen'}
        </button>
      )}
    </div>
  );
}

function ConversationMessages({
  workspaceId,
  conversationId,
}: {
  workspaceId: string;
  conversationId: string;
}) {
  const query = useGetConversationMessagesInfiniteQuery(
    { workspaceId, conversationId },
    { refetchOnMountOrArgChange: true },
  );
  const messages = query.currentData?.pages.flatMap((page) => page.messages) ?? [];

  if (query.isError && messages.length === 0) {
    return (
      <div className="message-history-state" role="alert">
        <h3>Messages couldn’t be loaded</h3>
        <p>{requestError(query.error).message}</p>
        <button className="detail-button detail-button--quiet" type="button" onClick={() => void query.refetch()}>
          Try again
        </button>
      </div>
    );
  }

  if (query.isLoading && messages.length === 0) {
    return (
      <div
        className="message-skeleton-list"
        role="status"
        aria-label="Loading messages"
        aria-busy="true"
      >
        {Array.from({ length: 4 }, (_, index) => (
          <span className={`message-skeleton message-skeleton--${index % 2}`} key={index} />
        ))}
      </div>
    );
  }

  return (
    <div className="message-history" role="region" aria-label="Conversation message history">
      {messages.length === 0 && !query.isError && (
        <p className="message-history-empty">No messages in this conversation yet.</p>
      )}
      {query.hasNextPage && (
        <div className="message-history-pagination">
          <button
            className="detail-button detail-button--quiet"
            type="button"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {query.isFetchingNextPage ? 'Loading more messages…' : 'Load more messages'}
          </button>
        </div>
      )}
      {query.isError && messages.length > 0 && (
        <div className="message-inline-error" role="alert">
          <span>{requestError(query.error).message}</span>
          <button
            className="detail-button detail-button--quiet"
            type="button"
            onClick={() => void query.refetch()}
          >
            Retry
          </button>
        </div>
      )}
      {messages.map((message) => <MessageBubble key={message.id} message={message} />)}
    </div>
  );
}

function MessageComposer({
  workspaceId,
  conversation,
  composerState,
  onComposerStateChange,
}: {
  workspaceId: string;
  conversation: ConversationSummary;
  composerState: ComposerState;
  onComposerStateChange: (state: ComposerState) => void;
}) {
  const dispatch = useAppDispatch();
  const [sendReply, sendState] = useSendReplyMutation();
  const submissionInFlight = useRef(false);
  const textToSend = composerState.retry?.text ?? composerState.draft.trim();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!textToSend || sendState.isLoading || submissionInFlight.current) return;

    const retry = composerState.retry ?? {
      text: textToSend,
      idempotencyKey: crypto.randomUUID(),
    };
    submissionInFlight.current = true;
    onComposerStateChange({ ...composerState, retry, error: null });
    try {
      const sentMessage = await sendReply({
        workspaceId,
        conversationId: conversation.id,
        contact: conversation.contact,
        text: retry.text,
        idempotencyKey: retry.idempotencyKey,
      }).unwrap();
      dispatch(messageApi.util.updateQueryData(
        'getConversationMessages',
        { workspaceId, conversationId: conversation.id },
        (cachedHistory) => {
          const lastPage = cachedHistory.pages[cachedHistory.pages.length - 1];
          if (
            !lastPage
            || lastPage.nextCursor !== null
            || cachedHistory.pages.some((page) => page.messages.some(
              ({ id }) => id === sentMessage.id,
            ))
          ) return;
          lastPage.messages.push(sentMessage);
          lastPage.messages.sort((left, right) => (
            left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id)
          ));
        },
      ));
      onComposerStateChange({ draft: '', retry: null, error: null });
      dispatch(notificationAdded({
        id: crypto.randomUUID(),
        kind: 'success',
        message: 'Reply queued for delivery.',
      }));
    } catch (error) {
      const failure = requestError(error);
      const serverRejected = typeof failure.status === 'number' && failure.status < 500;
      onComposerStateChange({
        ...composerState,
        retry: serverRejected ? null : retry,
        error: failure.message,
      });
    } finally {
      submissionInFlight.current = false;
    }
  };

  return (
    <form className="message-composer" onSubmit={(event) => void submit(event)}>
      {composerState.error && (
        <div className="composer-error" role="alert">
          <span>{composerState.error}</span>
          {composerState.retry && (
            <span className="composer-retry-note">
              Retrying will reuse the same idempotency key.
            </span>
          )}
        </div>
      )}
      <label className="visually-hidden" htmlFor={`reply-${conversation.id}`}>
        Reply to {conversation.contact}
      </label>
      <textarea
        id={`reply-${conversation.id}`}
        value={composerState.draft}
        rows={3}
        placeholder="Write a reply…"
        disabled={sendState.isLoading || Boolean(composerState.retry)}
        onChange={(event) => onComposerStateChange({
          draft: event.currentTarget.value,
          retry: null,
          error: null,
        })}
      />
      <div className="composer-footer">
        <span>Replies are sent to {conversation.contact}</span>
        <button
          className="detail-button detail-button--primary"
          type="submit"
          disabled={!textToSend || sendState.isLoading}
        >
          {sendState.isLoading
            ? 'Sending…'
            : composerState.retry
              ? 'Retry send'
              : 'Send reply'}
        </button>
      </div>
    </form>
  );
}

export function ConversationDetails({
  conversation,
  workspaceId,
  userSub,
  composerState,
  onComposerStateChange,
  onBack,
}: ConversationDetailsProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (window.matchMedia('(max-width: 1179px)').matches) {
      headingRef.current?.focus();
    }
  }, [conversation.id]);

  return (
    <section className="conversation-details" aria-label={`Conversation with ${conversation.contact}`}>
      <header className="detail-header">
        <div className="detail-heading">
          <button
            className="detail-back-button"
            type="button"
            onClick={onBack}
            aria-label="Back to conversations"
          >
            ← <span>Inbox</span>
          </button>
          <div className="detail-contact">
            <span className="detail-avatar" aria-hidden="true">
              {conversation.contact.slice(0, 1).toUpperCase()}
            </span>
            <div>
              <h2 ref={headingRef} tabIndex={-1}>{conversation.contact}</h2>
              <p>
                <span className={`conversation-status conversation-status--${conversation.status}`}>
                  {conversation.status}
                </span>
                <span>{conversation.assigneeId ? `Assigned to ${conversation.assigneeId}` : 'Unassigned'}</span>
              </p>
            </div>
          </div>
        </div>
        <ConversationActions
          conversation={conversation}
          workspaceId={workspaceId}
          userSub={userSub}
        />
      </header>

      <ConversationMessages workspaceId={workspaceId} conversationId={conversation.id} />
      <MessageComposer
        workspaceId={workspaceId}
        conversation={conversation}
        composerState={composerState}
        onComposerStateChange={onComposerStateChange}
      />
    </section>
  );
}

export type { ComposerState };

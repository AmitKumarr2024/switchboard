import { useGetConversationsInfiniteQuery } from './conversationApi';
import { conversationSelected } from './conversationSlice';
import { useAppDispatch, useAppSelector } from '../../store/hooks';
import { selectSelectedConversationId } from '../../store/selectors';
import type { ConversationSummary } from './conversation.types';
import './inbox.css';

interface ConversationInboxProps {
  workspaceId: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function errorText(error: unknown): string {
  if (isRecord(error)) {
    if (error.status === 403) {
      return 'You do not have access to this workspace. Choose a workspace you belong to.';
    }
    if (isRecord(error.data) && typeof error.data.error === 'string') {
      return error.data.error;
    }
    if (typeof error.error === 'string') return error.error;
    if (typeof error.message === 'string') return error.message;
  }
  return 'Conversations could not be loaded. Please try again.';
}

function isAccessDenied(error: unknown): boolean {
  return isRecord(error) && error.status === 403;
}

function formatActivity(value: string): { label: string; dateTime: string } {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    return { label: 'Activity time unavailable', dateTime: '' };
  }

  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return {
    label: sameDay
      ? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date)
      : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date),
    dateTime: date.toISOString(),
  };
}

function ConversationRow({
  conversation,
  selected,
  onSelect,
}: {
  conversation: ConversationSummary;
  selected: boolean;
  onSelect: () => void;
}) {
  const activity = formatActivity(conversation.lastActivityAt);
  return (
    <li>
      <button
        className={`conversation-row${selected ? ' conversation-row--selected' : ''}`}
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
      >
        <span className="conversation-primary">
          <span className="conversation-contact">{conversation.contact}</span>
          <span className="conversation-activity">
            {activity.dateTime
              ? <time dateTime={activity.dateTime}>{activity.label}</time>
              : activity.label}
          </span>
        </span>
        <span className="conversation-metadata">
          <span className={`conversation-status conversation-status--${conversation.status}`}>
            {conversation.status}
          </span>
          <span className="conversation-assignee">
            {conversation.assigneeId
              ? `Assigned to ${conversation.assigneeId}`
              : 'Unassigned'}
          </span>
        </span>
      </button>
    </li>
  );
}

function ConversationSkeletons() {
  return (
    <ul className="conversation-list" aria-label="Loading conversations" aria-busy="true">
      {Array.from({ length: 5 }, (_, index) => (
        <li className="conversation-skeleton" key={index} aria-hidden="true">
          <span className="skeleton-line skeleton-line--contact" />
          <span className="skeleton-line skeleton-line--meta" />
          <span className="skeleton-line skeleton-line--meta-short" />
        </li>
      ))}
    </ul>
  );
}

export function ConversationInbox({ workspaceId }: ConversationInboxProps) {
  const dispatch = useAppDispatch();
  const selectedConversationId = useAppSelector(selectSelectedConversationId);
  const query = useGetConversationsInfiniteQuery(
    { workspaceId },
    { refetchOnMountOrArgChange: true },
  );
  const pages = query.currentData?.pages ?? [];
  const conversations = pages.flatMap((page) => page.conversations);

  if (query.isError && (!query.currentData || isAccessDenied(query.error))) {
    return (
      <section className="inbox-content" aria-labelledby="inbox-heading">
        <InboxHeading workspaceId={workspaceId} />
        <div className="inbox-state inbox-state--error" role="alert">
          <span className="inbox-state-icon" aria-hidden="true">!</span>
          <h2>Couldn’t load conversations</h2>
          <p>{errorText(query.error)}</p>
          <button className="inbox-button" type="button" onClick={() => void query.refetch()}>
            Try again
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="inbox-content" aria-labelledby="inbox-heading">
      <InboxHeading workspaceId={workspaceId} />
      {query.isLoading || (query.isFetching && !query.isFetchingNextPage)
        ? <ConversationSkeletons />
        : conversations.length === 0
          ? (
            <div className="inbox-state inbox-state--empty">
              <span className="inbox-state-icon" aria-hidden="true">↗</span>
              <h2>No conversations yet</h2>
              <p>Conversations for this workspace will appear here.</p>
            </div>
          )
          : (
            <ul className="conversation-list" aria-label="Conversations">
              {conversations.map((conversation) => (
                <ConversationRow
                  key={conversation.id}
                  conversation={conversation}
                  selected={conversation.id === selectedConversationId}
                  onSelect={() => dispatch(conversationSelected(conversation.id))}
                />
              ))}
            </ul>
          )}

      {query.isError && query.currentData && (
        <div className="inbox-inline-error" role="alert">
          <span>{errorText(query.error)}</span>
          <button
            className="inbox-button inbox-button--quiet"
            type="button"
            onClick={() => {
              if (query.hasNextPage) void query.fetchNextPage();
              else void query.refetch();
            }}
          >
            Retry
          </button>
        </div>
      )}

      {query.hasNextPage && (
        <div className="inbox-load-more">
          <button
            className="inbox-button inbox-button--quiet"
            type="button"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {query.isFetchingNextPage ? 'Loading more…' : 'Load more'}
          </button>
        </div>
      )}
    </section>
  );
}

function InboxHeading({ workspaceId }: { workspaceId: string }) {
  return (
    <div className="inbox-heading">
      <div>
        <p className="inbox-kicker">INBOX</p>
        <h2 id="inbox-heading">Conversations</h2>
        <p className="inbox-subtitle">Sorted by most recent activity</p>
      </div>
      <span className="inbox-workspace" title={`Active workspace: ${workspaceId}`}>
        <span aria-hidden="true" />
        {workspaceId}
      </span>
    </div>
  );
}

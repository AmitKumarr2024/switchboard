export type ConversationStatus = 'open' | 'closed';

export interface ConversationSummary {
  id: string;
  workspaceId: string;
  contact: string;
  status: ConversationStatus;
  assigneeId: string | null;
  createdAt: string;
  lastActivityAt: string;
  updatedAt: string;
}

export interface ConversationPage {
  conversations: ConversationSummary[];
  nextCursor: string | null;
}

export interface ConversationQuery {
  workspaceId: string;
  limit?: number;
}

export interface ConversationActionArgs {
  workspaceId: string;
  conversationId: string;
}

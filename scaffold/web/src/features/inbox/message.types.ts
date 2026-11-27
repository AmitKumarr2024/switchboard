export type MessageDirection = 'inbound' | 'outbound';
export type MessageDeliveryStatus = 'queued' | 'sent' | 'delivered' | 'failed';

export interface ConversationMessage {
  id: string;
  workspaceId: string;
  conversationId: string;
  direction: MessageDirection;
  text: string;
  providerMessageId?: string;
  clientRef?: string;
  deliveryStatus: MessageDeliveryStatus | null;
  providerStatusAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MessagePage {
  messages: ConversationMessage[];
  nextCursor: string | null;
}

export interface MessageHistoryQuery {
  workspaceId: string;
  conversationId: string;
  limit?: number;
}

export interface SendReplyArgs extends MessageHistoryQuery {
  contact: string;
  text: string;
  idempotencyKey: string;
}

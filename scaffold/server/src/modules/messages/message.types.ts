import type { Document, ObjectId } from 'mongodb';

export type MessageDirection = 'inbound' | 'outbound';
export type MessageDeliveryStatus = 'queued' | 'sent' | 'delivered' | 'failed';

export interface MessageDocument extends Document {
  _id: ObjectId;
  workspaceId: string;
  conversationId: ObjectId;
  direction: MessageDirection;
  text: string;
  providerMessageId?: string;
  clientRef?: string;
  deliveryStatus: MessageDeliveryStatus | null;
  providerStatusAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface Message {
  id: ObjectId;
  workspaceId: string;
  conversationId: ObjectId;
  direction: MessageDirection;
  text: string;
  providerMessageId?: string;
  clientRef?: string;
  deliveryStatus: MessageDeliveryStatus | null;
  providerStatusAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface MessagePageCursor {
  createdAt: Date;
  id: ObjectId;
}

export interface StoredMessage {
  message: Message;
  inserted: boolean;
}

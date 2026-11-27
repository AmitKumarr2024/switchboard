import type { Document, ObjectId } from 'mongodb';

export type ConversationStatus = 'open' | 'closed';

export interface ConversationDocument extends Document {
  _id: ObjectId;
  workspaceId: string;
  contact: string;
  status: ConversationStatus;
  assigneeId: string | null;
  createdAt: Date;
  lastActivityAt: Date;
  updatedAt: Date;
}

export interface Conversation {
  id: ObjectId;
  workspaceId: string;
  contact: string;
  status: ConversationStatus;
  assigneeId: string | null;
  createdAt: Date;
  lastActivityAt: Date;
  updatedAt: Date;
}

export interface ConversationPageCursor {
  lastActivityAt: Date;
  id: ObjectId;
}

export interface ConversationClaimResult {
  claimed: boolean;
  conversation: Conversation;
}

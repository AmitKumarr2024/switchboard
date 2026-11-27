import type { Document, ObjectId } from 'mongodb';

export interface PigeonSendRequest {
  to: string;
  text: string;
  client_ref: string;
}

export type OutboundOperationState =
  | 'queued'
  | 'processing'
  | 'accepted'
  | 'failed'
  | 'rejected';

export interface IdempotencyDocument extends Document {
  _id: ObjectId;
  workspaceId: string;
  provider: 'pigeon';
  operation: 'message.send';
  key: string;
  request: PigeonSendRequest;
  state: OutboundOperationState;
  attempts: number;
  createdAt: Date;
  updatedAt: Date;
  leaseUntil?: Date;
  nextAttemptAt?: Date;
  providerMessageId?: string;
}

export interface IdempotencyRecord {
  id: ObjectId;
  workspaceId: string;
  provider: 'pigeon';
  operation: 'message.send';
  key: string;
  request: PigeonSendRequest;
  state: OutboundOperationState;
  attempts: number;
  createdAt: Date;
  updatedAt: Date;
  leaseUntil?: Date;
  nextAttemptAt?: Date;
  providerMessageId?: string;
}

export interface StoredIdempotencyRecord {
  record: IdempotencyRecord;
  created: boolean;
}

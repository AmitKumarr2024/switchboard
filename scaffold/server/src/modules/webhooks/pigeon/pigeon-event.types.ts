import type { Document, ObjectId } from 'mongodb';

export interface PigeonInboundMessageData {
  message_id: string;
  from: string;
  text: string;
}

export interface PigeonMessageStatusData {
  message_id: string;
  client_ref: string;
  status: 'sent' | 'delivered' | 'failed';
}

export interface PigeonWebhookEvent {
  id: string;
  type: string;
  workspace: string;
  occurred_at: string;
  data?: unknown;
}

export interface PigeonInboundMessageEvent extends PigeonWebhookEvent {
  type: 'message.inbound';
  data: PigeonInboundMessageData;
}

export interface PigeonMessageStatusEvent extends PigeonWebhookEvent {
  type: 'message.status';
  data: PigeonMessageStatusData;
}

export type PigeonKnownWebhookEvent =
  | PigeonInboundMessageEvent
  | PigeonMessageStatusEvent;

export type PigeonEventProcessingState =
  | 'received'
  | 'processing'
  | 'processed'
  | 'failed';

export interface PigeonEventDocument extends Document {
  _id: ObjectId;
  eventId: string;
  payload: PigeonWebhookEvent;
  state: PigeonEventProcessingState;
  attempts: number;
  receivedAt: Date;
  processingStartedAt?: Date;
  leaseUntil?: Date;
  processedAt?: Date;
  lastErrorName?: string;
}

export interface PigeonEventRecord {
  id: ObjectId;
  eventId: string;
  payload: PigeonWebhookEvent;
  state: PigeonEventProcessingState;
  attempts: number;
  receivedAt: Date;
  processingStartedAt?: Date;
  leaseUntil?: Date;
  processedAt?: Date;
  lastErrorName?: string;
}

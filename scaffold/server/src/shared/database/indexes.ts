import type { Db, IndexDescription } from 'mongodb';
import { COLLECTIONS } from './collections.js';

const indexes: ReadonlyArray<readonly [string, IndexDescription]> = [
  [
    COLLECTIONS.workspaceMemberships,
    {
      key: { workspaceId: 1, userId: 1 },
      name: 'workspace_user_unique',
      unique: true,
    },
  ],
  [
    COLLECTIONS.workspaceMemberships,
    {
      key: { userId: 1, workspaceId: 1 },
      name: 'user_workspaces',
    },
  ],
  [
    COLLECTIONS.conversations,
    {
      key: { workspaceId: 1, contact: 1 },
      name: 'workspace_contact_unique',
      unique: true,
    },
  ],
  [
    COLLECTIONS.conversations,
    {
      key: { workspaceId: 1, lastActivityAt: -1, _id: -1 },
      name: 'workspace_recent_activity',
    },
  ],
  [
    COLLECTIONS.messages,
    {
      key: { workspaceId: 1, conversationId: 1, createdAt: 1, _id: 1 },
      name: 'conversation_message_order',
    },
  ],
  [
    COLLECTIONS.messages,
    {
      key: { workspaceId: 1, providerMessageId: 1 },
      name: 'workspace_provider_message_unique',
      unique: true,
      partialFilterExpression: { providerMessageId: { $type: 'string' } },
    },
  ],
  [
    COLLECTIONS.messages,
    {
      key: { workspaceId: 1, clientRef: 1 },
      name: 'workspace_client_ref_unique',
      unique: true,
      partialFilterExpression: { clientRef: { $type: 'string' } },
    },
  ],
  [
    COLLECTIONS.pigeonEvents,
    {
      key: { eventId: 1 },
      name: 'pigeon_event_id_unique',
      unique: true,
    },
  ],
  [
    COLLECTIONS.pigeonEvents,
    {
      key: { state: 1, leaseUntil: 1, receivedAt: 1 },
      name: 'pigeon_event_retry_claim',
    },
  ],
  [
    COLLECTIONS.idempotencyKeys,
    {
      key: { workspaceId: 1, provider: 1, operation: 1, key: 1 },
      name: 'outbound_idempotency_unique',
      unique: true,
    },
  ],
  [
    COLLECTIONS.idempotencyKeys,
    {
      key: { workspaceId: 1, provider: 1, operation: 1, 'request.client_ref': 1 },
      name: 'outbound_client_ref_unique',
      unique: true,
    },
  ],
  [
    COLLECTIONS.idempotencyKeys,
    {
      key: { workspaceId: 1, state: 1, leaseUntil: 1, createdAt: 1 },
      name: 'outbound_operation_claim',
    },
  ],
  [
    COLLECTIONS.idempotencyKeys,
    {
      key: { state: 1, nextAttemptAt: 1, leaseUntil: 1, createdAt: 1 },
      name: 'outbound_ready_queue',
    },
  ],
];

export async function initializeDatabaseIndexes(database: Db): Promise<void> {
  for (const [collectionName, index] of indexes) {
    const options = {
      name: index.name,
      ...(index.unique ? { unique: true } : {}),
      ...(index.partialFilterExpression
        ? { partialFilterExpression: index.partialFilterExpression }
        : {}),
    };
    await database.collection(collectionName).createIndex(index.key, {
      ...options,
    });
  }
}

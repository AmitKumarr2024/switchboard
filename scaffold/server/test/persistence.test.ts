import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { MongoClient, type Db } from 'mongodb';
import { ConversationRepository } from '../src/modules/conversations/conversation.repository.js';
import { IdempotencyRepository } from '../src/modules/messages/idempotency.repository.js';
import { MessageRepository } from '../src/modules/messages/message.repository.js';
import { PigeonEventRepository } from '../src/modules/webhooks/pigeon/pigeon-event.repository.js';
import { WorkspaceRepository } from '../src/modules/workspaces/workspace.repository.js';
import { COLLECTIONS } from '../src/shared/database/collections.js';
import { initializeDatabaseIndexes } from '../src/shared/database/indexes.js';
import type { PigeonWebhookEvent } from '../src/modules/webhooks/pigeon/pigeon-event.types.js';

const testMongoUrl = process.env.SWITCHBOARD_TEST_MONGO_URL;
const persistenceSuite = testMongoUrl ? describe : describe.skip;

persistenceSuite('MongoDB persistence', () => {
  let client: MongoClient;
  let database: Db;
  let workspaces: WorkspaceRepository;
  let conversations: ConversationRepository;
  let messages: MessageRepository;
  let pigeonEvents: PigeonEventRepository;
  let idempotency: IdempotencyRepository;

  before(async () => {
    if (!testMongoUrl) throw new Error('SWITCHBOARD_TEST_MONGO_URL is required.');
    const databaseName = decodeURIComponent(new URL(testMongoUrl).pathname.slice(1));
    if (!databaseName.startsWith('switchboard_b2_test_')) {
      throw new Error('Integration tests require a database named switchboard_b2_test_*.');
    }

    client = new MongoClient(testMongoUrl);
    await client.connect();
    database = client.db();
    await initializeDatabaseIndexes(database);
    await initializeDatabaseIndexes(database);
    workspaces = new WorkspaceRepository(database);
    conversations = new ConversationRepository(database);
    messages = new MessageRepository(database);
    pigeonEvents = new PigeonEventRepository(database);
    idempotency = new IdempotencyRepository(database);
  });

  after(async () => {
    if (client) await client.close();
  });

  it('creates safe workspace projections and supports users in multiple workspaces', async () => {
    const suffix = randomUUID();
    const secret = `pk_test_${randomUUID()}`;
    const firstWorkspaceId = `ws_test_${suffix}_a`;
    const secondWorkspaceId = `ws_test_${suffix}_b`;
    await workspaces.createWorkspace(firstWorkspaceId, secret);
    await workspaces.createWorkspace(secondWorkspaceId);
    await workspaces.addOrUpdateMember(firstWorkspaceId, `u_test_${suffix}`, 'agent');
    await workspaces.addOrUpdateMember(secondWorkspaceId, `u_test_${suffix}`, 'admin');

    const workspace = await workspaces.findById(firstWorkspaceId);
    const memberships = await workspaces.findForUser(`u_test_${suffix}`);

    assert.equal(workspace?.pigeonConfigured, true);
    assert.equal(JSON.stringify(workspace).includes(secret), false);
    assert.deepEqual(
      memberships.map(({ membership }) => membership.role).sort(),
      ['admin', 'agent'],
    );
    assert.equal(await workspaces.getPigeonApiKey(firstWorkspaceId), secret);
  });

  it('isolates conversations by workspace and allows only one concurrent claimant', async () => {
    const suffix = randomUUID();
    const workspaceId = `ws_test_${suffix}`;
    const otherWorkspaceId = `ws_other_${suffix}`;
    const contact = `+1${suffix.replace(/\D/g, '').slice(0, 10).padEnd(10, '0')}`;
    const conversation = await conversations.upsertForContact(
      workspaceId,
      contact,
      new Date('2026-01-01T00:00:00.000Z'),
    );

    assert.equal(await conversations.findById(otherWorkspaceId, conversation.id), null);
    assert.deepEqual(await conversations.listRecent(otherWorkspaceId, 10), []);

    const claimContact = `${contact}1`;
    const claimAt = new Date('2026-01-01T00:00:01.000Z');
    const claims = await Promise.all([
      conversations.claim(workspaceId, claimContact, 'agent_a', claimAt),
      conversations.claim(workspaceId, claimContact, 'agent_b', claimAt),
    ]);
    assert.equal(claims.filter(({ claimed }) => claimed).length, 1);
    const holder = claims.find(({ claimed }) => claimed)?.conversation.assigneeId;
    assert.ok(holder);
    assert.equal((await conversations.claim(workspaceId, claimContact, holder, claimAt)).claimed, true);

    const newer = await conversations.upsertForContact(
      workspaceId,
      `${contact}2`,
      new Date('2026-01-02T00:00:00.000Z'),
    );
    const recent = await conversations.listRecent(workspaceId, 10);
    assert.equal(recent[0]?.id.toHexString(), newer.id.toHexString());
  });

  it('stores ordered messages once and rejects cross-workspace conversation access', async () => {
    const suffix = randomUUID();
    const workspaceId = `ws_test_${suffix}`;
    const firstAt = new Date('2026-02-01T00:00:00.000Z');
    const secondAt = new Date('2026-02-01T00:00:01.000Z');
    const conversation = await conversations.upsertForContact(
      workspaceId,
      `+1${suffix.slice(0, 10)}`,
      new Date(firstAt.getTime() - 1_000),
    );

    const first = await messages.insertInbound({
      workspaceId,
      conversationId: conversation.id,
      providerMessageId: `pmsg_${suffix}_1`,
      text: 'first',
      occurredAt: firstAt,
    });
    const duplicate = await messages.insertInbound({
      workspaceId,
      conversationId: conversation.id,
      providerMessageId: `pmsg_${suffix}_1`,
      text: 'first',
      occurredAt: firstAt,
    });
    const outbound = await messages.insertOutbound({
      workspaceId,
      conversationId: conversation.id,
      clientRef: `ref_${suffix}`,
      text: 'second',
      createdAt: secondAt,
    });
    const providerMessageId = `pm_${suffix}`;
    assert.equal(
      (await messages.updateDeliveryStatus({
        workspaceId,
        clientRef: `ref_${suffix}`,
        providerMessageId,
        status: 'delivered',
        occurredAt: new Date(secondAt.getTime() + 2_000),
      }))?.deliveryStatus,
      'delivered',
    );
    assert.equal(
      await messages.updateDeliveryStatus({
        workspaceId,
        clientRef: `ref_${suffix}`,
        providerMessageId,
        status: 'sent',
        occurredAt: new Date(secondAt.getTime() + 1_000),
      }),
      null,
    );

    assert.equal(first.inserted, true);
    assert.equal(duplicate.inserted, false);
    assert.deepEqual(
      (await messages.listForConversation(workspaceId, conversation.id, 10)).map(({ text }) => text),
      ['first', 'second'],
    );
    assert.equal(outbound.message.deliveryStatus, 'queued');
    assert.equal((await conversations.findById(workspaceId, conversation.id))?.lastActivityAt.toISOString(), secondAt.toISOString());
    await assert.rejects(
      messages.listForConversation(`ws_other_${suffix}`, conversation.id, 10),
      /Conversation not found in the requested workspace/,
    );
  });

  it('deduplicates Pigeon events and reclaims failed or expired processing leases', async () => {
    const suffix = randomUUID();
    const eventId = `evt_${suffix}`;
    const payload: PigeonWebhookEvent = {
      id: eventId,
      type: 'message.inbound',
      workspace: `ws_test_${suffix}`,
      occurred_at: '2026-03-01T00:00:00.000Z',
      data: {
        message_id: `pmsg_${suffix}`,
        from: '+14155550101',
        text: 'hello',
        api_key: 'pk_should_not_be_persisted',
      },
    };
    const first = await pigeonEvents.storeOnce({ eventId, payload });
    const duplicate = await pigeonEvents.storeOnce({ eventId, payload });
    assert.equal(first.inserted, true);
    assert.equal(duplicate.inserted, false);
    assert.equal(JSON.stringify(first.event).includes('pk_should_not_be_persisted'), false);

    const now = new Date('2026-03-01T00:00:01.000Z');
    const claimed = await pigeonEvents.claimForProcessing(eventId, now, 1_000);
    assert.equal(claimed?.attempts, 1);
    assert.equal(await pigeonEvents.claimForProcessing(eventId, now), null);
    assert.equal(await pigeonEvents.markFailed(eventId, new Error('temporary failure')), true);
    assert.equal((await pigeonEvents.claimForProcessing(eventId, now))?.attempts, 2);
    assert.equal(await pigeonEvents.markProcessed(eventId, now), true);
    assert.equal(await pigeonEvents.claimForProcessing(eventId, now), null);

    const interruptedId = `evt_interrupted_${suffix}`;
    await pigeonEvents.storeOnce({ eventId: interruptedId, payload: { ...payload, id: interruptedId } });
    await pigeonEvents.claimForProcessing(interruptedId, now, 1_000);
    assert.equal(
      (await pigeonEvents.claimForProcessing(
        interruptedId,
        new Date(now.getTime() + 1_001),
      ))?.attempts,
      2,
    );
  });

  it('scopes idempotency keys and persists retryable outbound state', async () => {
    const suffix = randomUUID();
    const workspaceId = `ws_test_${suffix}`;
    const request = {
      to: '+14155550101',
      text: 'hello',
      client_ref: `ref_${suffix}`,
    };
    const key = `idempotency_${suffix}`;

    const records = await Promise.all([
      idempotency.createOrGet({ workspaceId, key, request }),
      idempotency.createOrGet({ workspaceId, key, request }),
    ]);
    assert.equal(records.filter(({ created }) => created).length, 1);
    assert.equal(records[0]?.record.id.toHexString(), records[1]?.record.id.toHexString());
    const sameClientRef = await idempotency.createOrGet({
      workspaceId,
      key: `${key}_different`,
      request,
    });
    assert.equal(sameClientRef.created, false);
    assert.equal(sameClientRef.record.id.toHexString(), records[0]?.record.id.toHexString());
    assert.equal((await idempotency.createOrGet({
      workspaceId: `ws_other_${suffix}`,
      key,
      request,
    })).created, true);

    assert.equal((await idempotency.claimForSending(workspaceId, key))?.attempts, 1);
    assert.equal(await idempotency.claimForSending(workspaceId, key), null);
    assert.equal(await idempotency.markFailed(workspaceId, key), true);
    assert.equal((await idempotency.claimForSending(workspaceId, key))?.attempts, 2);
    assert.equal(await idempotency.markAccepted(workspaceId, key, `pm_${suffix}`), true);
    assert.equal((await idempotency.findByKey(workspaceId, key))?.state, 'accepted');
    assert.equal(await idempotency.claimForSending(workspaceId, key), null);
  });

  it('keeps index creation idempotent', async () => {
    const names = new Set(
      await database
        .collection(COLLECTIONS.pigeonEvents)
        .listIndexes()
        .map(({ name }) => name)
        .toArray(),
    );
    assert.ok(names.has('pigeon_event_id_unique'));
  });
});

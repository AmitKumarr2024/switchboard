import { createHash } from 'node:crypto';
import type { Redis } from 'ioredis';

const publishWorkspaceEventScript = `
local previous = redis.call('GET', KEYS[3])
if previous then
  local existing = redis.call('ZRANGEBYSCORE', KEYS[2], previous, previous, 'LIMIT', 0, 1)
  return {0, previous, existing[1] or ''}
end
local sequence = redis.call('INCR', KEYS[1])
local frame = cjson.decode(ARGV[1])
frame.seq = sequence
local serialized = cjson.encode(frame)
redis.call('ZADD', KEYS[2], sequence, serialized)
redis.call('SET', KEYS[3], sequence)
redis.call('PUBLISH', KEYS[4], serialized)
return {1, sequence, serialized}
`;

export interface WorkspaceEventFrame extends Record<string, unknown> {
  seq: number;
  type: string;
}

export function encodedWorkspaceId(workspaceId: string): string {
  return Buffer.from(workspaceId, 'utf8').toString('base64url');
}

function eventKeys(workspaceId: string, eventId: string) {
  const workspaceKey = encodedWorkspaceId(workspaceId);
  const eventHash = createHash('sha256').update(eventId).digest('hex');
  return {
    sequence: `switchboard:events:seq:${workspaceKey}`,
    history: `switchboard:events:history:${workspaceKey}`,
    deduplication: `switchboard:events:dedupe:${workspaceKey}:${eventHash}`,
    channel: `switchboard:events:channel:${workspaceKey}`,
  };
}

export class WorkspaceEventService {
  constructor(private readonly redis: Redis) {}

  async publish(
    workspaceId: string,
    eventId: string,
    frame: Omit<WorkspaceEventFrame, 'seq'>,
  ): Promise<WorkspaceEventFrame> {
    const keys = eventKeys(workspaceId, eventId);
    const result: unknown = await this.redis.eval(
      publishWorkspaceEventScript,
      4,
      keys.sequence,
      keys.history,
      keys.deduplication,
      keys.channel,
      JSON.stringify(frame),
    );
    if (!Array.isArray(result) || result.length < 3 || typeof result[2] !== 'string' || !result[2]) {
      throw new Error('Workspace event was not persisted to Redis.');
    }

    let decoded: unknown;
    try {
      decoded = JSON.parse(result[2]) as unknown;
    } catch (error) {
      throw new Error('Persisted workspace event could not be decoded.', { cause: error });
    }
    if (
      decoded === null
      || typeof decoded !== 'object'
      || typeof (decoded as Record<string, unknown>).type !== 'string'
      || typeof (decoded as Record<string, unknown>).seq !== 'number'
    ) {
      throw new Error('Persisted workspace event has an invalid shape.');
    }
    return decoded as WorkspaceEventFrame;
  }

  async listAfter(workspaceId: string, sequence: number): Promise<WorkspaceEventFrame[]> {
    const key = `switchboard:events:history:${encodedWorkspaceId(workspaceId)}`;
    const serialized = await this.redis.zrangebyscore(key, `(${sequence}`, '+inf');
    const frames: WorkspaceEventFrame[] = [];
    for (const value of serialized) {
      let decoded: unknown;
      try {
        decoded = JSON.parse(value) as unknown;
      } catch (error) {
        throw new Error('Persisted workspace event could not be decoded.', { cause: error });
      }
      if (
        decoded === null
        || typeof decoded !== 'object'
        || typeof (decoded as Record<string, unknown>).type !== 'string'
        || typeof (decoded as Record<string, unknown>).seq !== 'number'
      ) {
        throw new Error('Persisted workspace event has an invalid shape.');
      }
      frames.push(decoded as WorkspaceEventFrame);
    }
    return frames;
  }

  async currentSequence(workspaceId: string): Promise<number> {
    const key = `switchboard:events:seq:${encodedWorkspaceId(workspaceId)}`;
    const value = await this.redis.get(key);
    if (value === null) return 0;
    const sequence = Number(value);
    if (!Number.isSafeInteger(sequence) || sequence < 0) {
      throw new Error('Workspace event sequence is invalid.');
    }
    return sequence;
  }
}

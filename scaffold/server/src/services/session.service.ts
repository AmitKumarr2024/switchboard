import { createHash, randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { AuthSession } from '../shared/auth.types.js';

const sessionIdPattern = /^[A-Za-z0-9_-]{43}$/;

function sessionRedisKey(sessionId: string): string {
  const digest = createHash('sha256').update(sessionId).digest('hex');
  return `switchboard:session:${digest}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isAuthSession(value: unknown): value is AuthSession {
  if (!isRecord(value)) return false;
  const record = value;
  return typeof record.sub === 'string'
    && record.sub.length > 0
    && typeof record.createdAt === 'number'
    && Number.isSafeInteger(record.createdAt);
}

export class SessionService {
  constructor(
    private readonly redis: Redis,
    private readonly ttlSeconds: number,
  ) {}

  async create(sub: string): Promise<{ sessionId: string; session: AuthSession }> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const sessionId = randomBytes(32).toString('base64url');
      const session: AuthSession = { sub, createdAt: Date.now() };
      const result = await this.redis.set(
        sessionRedisKey(sessionId),
        JSON.stringify(session),
        'EX',
        this.ttlSeconds,
        'NX',
      );
      if (result === 'OK') return { sessionId, session };
    }
    throw new Error('Could not allocate a unique authentication session.');
  }

  async get(sessionId: string | undefined): Promise<AuthSession | null> {
    if (!sessionId || !sessionIdPattern.test(sessionId)) return null;

    const key = sessionRedisKey(sessionId);
    const serialized = await this.redis.get(key);
    if (serialized === null) return null;

    let value: unknown;
    try {
      value = JSON.parse(serialized);
    } catch {
      await this.redis.del(key);
      return null;
    }
    if (isAuthSession(value)) return value;

    await this.redis.del(key);
    return null;
  }

  async destroy(sessionId: string | undefined): Promise<void> {
    if (!sessionId || !sessionIdPattern.test(sessionId)) return;
    await this.redis.del(sessionRedisKey(sessionId));
  }
}

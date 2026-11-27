import {
  createHash,
  createPublicKey,
  randomBytes,
  timingSafeEqual,
  verify,
} from 'node:crypto';
import type { Redis } from 'ioredis';
import type { CurrentUser, WorkspaceClaim } from '../shared/auth.types.js';
import type { WorkspaceRepository } from '../modules/workspaces/workspace.repository.js';
import { AuthFlowError } from './auth.errors.js';
import type { SessionService } from './session.service.js';

interface OidcConfiguration {
  issuer: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

interface OidcMetadata {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  userinfoEndpoint: string;
  jwksUri: string;
}

interface OidcTransaction {
  verifier: string;
  nonce: string;
  browserBinding: string;
}

interface VerifiedIdentity {
  sub: string;
  workspaces: WorkspaceClaim[];
}

interface VerifiedIdToken {
  sub: string;
}

interface OidcTokens {
  accessToken: string;
  idToken: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requiredString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new AuthFlowError(502, 'Identity provider returned an invalid response.');
  }
  return value;
}

function decodeJsonSegment(segment: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
    if (isRecord(value)) return value;
  } catch {
    throw new AuthFlowError(401, 'Identity token is invalid.');
  }
  throw new AuthFlowError(401, 'Identity token is invalid.');
}

function constantTimeEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

function stateKey(state: string): string {
  const digest = createHash('sha256').update(state).digest('hex');
  return `switchboard:oidc:state:${digest}`;
}

export function oidcStateCookieName(state: string): string {
  const digest = createHash('sha256').update(state).digest('hex').slice(0, 24);
  return `switchboard_oidc_${digest}`;
}

function parseTransaction(serialized: string | null): OidcTransaction {
  if (!serialized) throw new AuthFlowError(400, 'Login state is missing or expired.');
  try {
    const value: unknown = JSON.parse(serialized);
    if (
      isRecord(value)
      && typeof value.verifier === 'string'
      && typeof value.nonce === 'string'
      && typeof value.browserBinding === 'string'
    ) {
      return {
        verifier: value.verifier,
        nonce: value.nonce,
        browserBinding: value.browserBinding,
      };
    }
  } catch {
    throw new AuthFlowError(400, 'Login state is invalid or expired.');
  }
  throw new AuthFlowError(400, 'Login state is invalid or expired.');
}

function parseWorkspaces(value: unknown): WorkspaceClaim[] {
  if (!Array.isArray(value)) {
    throw new AuthFlowError(401, 'Identity token has invalid workspace claims.');
  }

  const seen = new Set<string>();
  return value.map((entry) => {
    if (!isRecord(entry)) {
      throw new AuthFlowError(401, 'Identity token has invalid workspace claims.');
    }
    const id = entry.id;
    const role = entry.role;
    if (
      typeof id !== 'string'
      || id.length === 0
      || (role !== 'admin' && role !== 'agent')
      || seen.has(id)
    ) {
      throw new AuthFlowError(401, 'Identity token has invalid workspace claims.');
    }
    seen.add(id);
    return { id, role };
  });
}

export class OidcService {
  constructor(
    private readonly redis: Redis,
    private readonly sessions: SessionService,
    private readonly workspaces: WorkspaceRepository,
    private readonly oidc: OidcConfiguration,
    private readonly pigeonApiKeys: Readonly<Record<string, string>>,
    private readonly transactionTtlSeconds: number,
  ) {}

  async startLogin(): Promise<{
    authorizationUrl: string;
    stateCookie: { name: string; value: string };
  }> {
    const metadata = await this.getMetadata();
    const state = randomBytes(32).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    const browserBinding = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const transaction: OidcTransaction = { verifier, nonce, browserBinding };

    const stored = await this.redis.set(
      stateKey(state),
      JSON.stringify(transaction),
      'EX',
      this.transactionTtlSeconds,
      'NX',
    );
    if (stored !== 'OK') throw new Error('Could not store OIDC login transaction.');

    const authorizationUrl = new URL(metadata.authorizationEndpoint);
    authorizationUrl.searchParams.set('client_id', this.oidc.clientId);
    authorizationUrl.searchParams.set('redirect_uri', this.oidc.redirectUri);
    authorizationUrl.searchParams.set('response_type', 'code');
    authorizationUrl.searchParams.set('scope', 'openid profile email');
    authorizationUrl.searchParams.set('state', state);
    authorizationUrl.searchParams.set('nonce', nonce);
    authorizationUrl.searchParams.set('code_challenge', challenge);
    authorizationUrl.searchParams.set('code_challenge_method', 'S256');
    return {
      authorizationUrl: authorizationUrl.toString(),
      stateCookie: { name: oidcStateCookieName(state), value: browserBinding },
    };
  }

  async completeLogin(
    code: string,
    state: string,
    browserBinding: string | undefined,
    previousSessionId?: string,
  ): Promise<string> {
    if (code.length > 2_048 || state.length > 256 || !browserBinding) {
      throw new AuthFlowError(400, 'Login response is invalid.');
    }

    const transactionResult = await this.redis.eval(
      "local value = redis.call('GET', KEYS[1]); if value then redis.call('DEL', KEYS[1]); end; return value",
      1,
      stateKey(state),
    );
    const transaction = parseTransaction(
      typeof transactionResult === 'string' ? transactionResult : null,
    );
    if (!constantTimeEqual(transaction.browserBinding, browserBinding)) {
      throw new AuthFlowError(400, 'Login state is invalid or expired.');
    }

    const metadata = await this.getMetadata();
    const tokens = await this.exchangeCode(code, transaction.verifier, metadata);
    const verifiedToken = await this.verifyIdToken(
      tokens.idToken,
      transaction.nonce,
      metadata.jwksUri,
    );
    const identity = await this.getUserInfo(
      tokens.accessToken,
      verifiedToken.sub,
      metadata.userinfoEndpoint,
    );

    for (const workspace of identity.workspaces) {
      await this.workspaces.ensureWorkspace(
        workspace.id,
        this.pigeonApiKeys[workspace.id],
      );
    }
    await this.workspaces.syncMembershipsForUser(
      identity.sub,
      identity.workspaces.map(({ id, role }) => ({ workspaceId: id, role })),
    );

    await this.sessions.destroy(previousSessionId);
    const { sessionId } = await this.sessions.create(identity.sub);
    return sessionId;
  }

  async getCurrentUser(sub: string): Promise<CurrentUser> {
    const memberships = await this.workspaces.findForUser(sub);
    return {
      sub,
      workspaces: memberships.map(({ membership }) => ({
        id: membership.workspaceId,
        role: membership.role,
      })),
    };
  }

  private async getMetadata(): Promise<OidcMetadata> {
    const issuer = this.oidc.issuer.replace(/\/+$/, '');
    const document = await this.requestJson(
      `${issuer}/.well-known/openid-configuration`,
      502,
      'Identity provider discovery failed.',
    );
    if (document.issuer !== this.oidc.issuer) {
      throw new AuthFlowError(502, 'Identity provider issuer did not match configuration.');
    }

    return {
      issuer: this.oidc.issuer,
      authorizationEndpoint: this.requireEndpoint(document, 'authorization_endpoint'),
      tokenEndpoint: this.requireEndpoint(document, 'token_endpoint'),
      userinfoEndpoint: this.requireEndpoint(document, 'userinfo_endpoint'),
      jwksUri: this.requireEndpoint(document, 'jwks_uri'),
    };
  }

  private requireEndpoint(document: Record<string, unknown>, key: string): string {
    const value = requiredString(document, key);
    try {
      const endpoint = new URL(value);
      if (
        (endpoint.protocol !== 'http:' && endpoint.protocol !== 'https:')
        || endpoint.username.length > 0
        || endpoint.password.length > 0
      ) {
        throw new Error('invalid endpoint');
      }
      return endpoint.toString();
    } catch {
      throw new AuthFlowError(502, 'Identity provider discovery returned an invalid endpoint.');
    }
  }

  private async exchangeCode(
    code: string,
    verifier: string,
    metadata: OidcMetadata,
  ): Promise<OidcTokens> {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.oidc.redirectUri,
      code_verifier: verifier,
      client_id: this.oidc.clientId,
    });
    if (this.oidc.clientSecret) body.set('client_secret', this.oidc.clientSecret);

    const response = await this.requestJson(
      metadata.tokenEndpoint,
      401,
      'Authorization code exchange failed.',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      },
    );
    return {
      accessToken: requiredString(response, 'access_token'),
      idToken: requiredString(response, 'id_token'),
    };
  }

  private async verifyIdToken(
    token: string,
    expectedNonce: string,
    jwksUri: string,
  ): Promise<VerifiedIdToken> {
    const parts = token.split('.');
    if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
      throw new AuthFlowError(401, 'Identity token is invalid.');
    }
    const [encodedHeader, encodedClaims, encodedSignature] = parts;
    const header = decodeJsonSegment(encodedHeader);
    const claims = decodeJsonSegment(encodedClaims);
    const kid = header.kid;
    if (header.alg !== 'RS256' || header.typ !== 'JWT' || typeof kid !== 'string') {
      throw new AuthFlowError(401, 'Identity token is invalid.');
    }

    const jwks = await this.requestJson(
      jwksUri,
      502,
      'Identity provider signing keys are unavailable.',
    );
    if (!Array.isArray(jwks.keys)) {
      throw new AuthFlowError(502, 'Identity provider signing keys are invalid.');
    }
    const key = jwks.keys.find((candidate: unknown) => (
      isRecord(candidate)
      && candidate.kid === kid
      && candidate.kty === 'RSA'
      && (candidate.use === undefined || candidate.use === 'sig')
      && (candidate.alg === undefined || candidate.alg === 'RS256')
      && typeof candidate.n === 'string'
      && typeof candidate.e === 'string'
    ));
    if (!isRecord(key) || typeof key.n !== 'string' || typeof key.e !== 'string') {
      throw new AuthFlowError(401, 'Identity token signing key was not found.');
    }

    let signatureValid = false;
    try {
      const publicKey = createPublicKey({
        key: { kty: 'RSA', n: key.n, e: key.e },
        format: 'jwk',
      });
      signatureValid = verify(
        'RSA-SHA256',
        Buffer.from(`${encodedHeader}.${encodedClaims}`),
        publicKey,
        Buffer.from(encodedSignature, 'base64url'),
      );
    } catch {
      throw new AuthFlowError(401, 'Identity token signature is invalid.');
    }
    if (!signatureValid) throw new AuthFlowError(401, 'Identity token signature is invalid.');

    const now = Math.floor(Date.now() / 1_000);
    const audience = claims.aud;
    const hasAudience = typeof audience === 'string'
      ? audience === this.oidc.clientId
      : Array.isArray(audience)
        && audience.every((entry) => typeof entry === 'string')
        && audience.includes(this.oidc.clientId);
    if (
      claims.iss !== this.oidc.issuer
      || !hasAudience
      || (Array.isArray(audience) && audience.length > 1 && claims.azp !== this.oidc.clientId)
      || (claims.azp !== undefined && claims.azp !== this.oidc.clientId)
      || typeof claims.exp !== 'number'
      || !Number.isFinite(claims.exp)
      || claims.exp <= now
      || (claims.nbf !== undefined
        && (typeof claims.nbf !== 'number' || !Number.isFinite(claims.nbf) || claims.nbf > now))
      || (claims.iat !== undefined
        && (typeof claims.iat !== 'number' || !Number.isFinite(claims.iat) || claims.iat > now + 60))
      || typeof claims.sub !== 'string'
      || claims.sub.length === 0
      || typeof claims.nonce !== 'string'
      || !constantTimeEqual(claims.nonce, expectedNonce)
    ) {
      throw new AuthFlowError(401, 'Identity token claims are invalid.');
    }

    return { sub: claims.sub };
  }

  private async getUserInfo(
    accessToken: string,
    expectedSubject: string,
    userinfoEndpoint: string,
  ): Promise<VerifiedIdentity> {
    const response = await this.requestJson(
      userinfoEndpoint,
      401,
      'Identity provider user information request failed.',
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const sub = requiredString(response, 'sub');
    if (sub !== expectedSubject) {
      throw new AuthFlowError(401, 'Identity provider user does not match the authenticated subject.');
    }

    return { sub, workspaces: parseWorkspaces(response.workspaces) };
  }

  private async requestJson(
    url: string,
    failureStatus: number,
    failureMessage: string,
    init?: RequestInit,
  ): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(5_000),
      });
    } catch {
      throw new AuthFlowError(502, failureMessage);
    }
    if (!response.ok) throw new AuthFlowError(failureStatus, failureMessage);

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new AuthFlowError(502, failureMessage);
    }
    if (!isRecord(payload)) throw new AuthFlowError(502, failureMessage);
    return payload;
  }
}

import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import type { Db } from 'mongodb';
import type { Redis } from 'ioredis';
import { config } from '../config.js';
import { WorkspaceRepository } from '../modules/workspaces/workspace.repository.js';
import { SessionService } from './session.service.js';
import { encodedWorkspaceId, WorkspaceEventService, type WorkspaceEventFrame } from './workspace-event.service.js';

interface LocalSocket {
  socket: WebSocket;
  buffering: boolean;
  lastSequence: number;
  bufferedFrames: WorkspaceEventFrame[];
}

function rejectUpgrade(socket: Duplex, status: number, message: string): void {
  const statusText = status === 401
    ? 'Unauthorized'
    : status === 403
      ? 'Forbidden'
      : status === 404
        ? 'Not Found'
        : 'Bad Request';
  const body = JSON.stringify({ error: message });
  socket.end(
    `HTTP/1.1 ${status} ${statusText}\r\n`
      + 'Connection: close\r\n'
      + 'Content-Type: application/json\r\n'
      + `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n`
      + body,
  );
}

function cookieValue(request: IncomingMessage, name: string): string | undefined {
  const header = request.headers.cookie;
  if (!header) return undefined;
  for (const item of header.split(';')) {
    const separator = item.indexOf('=');
    if (separator <= 0) continue;
    if (item.slice(0, separator).trim() === name) {
      return item.slice(separator + 1).trim();
    }
  }
  return undefined;
}

function validSequence(value: string | null): number | null {
  if (value === null) return 0;
  if (!/^\d+$/.test(value)) return null;
  const sequence = Number(value);
  return Number.isSafeInteger(sequence) ? sequence : null;
}

export class WorkspaceWebSocketService {
  private readonly webSocketServer = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: 64 * 1024,
  });
  private readonly clients = new Map<string, Set<LocalSocket>>();
  private subscriber: Redis | undefined;
  private httpServer: Server | undefined;
  private upgradeHandler:
    | ((request: IncomingMessage, socket: Duplex, head: Buffer) => void)
    | undefined;
  private readonly eventService: WorkspaceEventService;

  constructor(
    private readonly database: Db,
    private readonly redis: Redis,
  ) {
    this.eventService = new WorkspaceEventService(redis);
  }

  async start(httpServer: Server): Promise<void> {
    if (this.httpServer) return;
    this.httpServer = httpServer;
    this.subscriber = this.redis.duplicate();
    this.subscriber.on('error', (error: Error) => {
      console.error('Workspace WebSocket Redis subscriber failed.', { errorName: error.name });
    });
    this.subscriber.on('pmessage', (_pattern, channel, rawFrame) => {
      this.deliverLiveFrame(channel, rawFrame);
    });
    await this.subscriber.psubscribe('switchboard:events:channel:*');

    this.upgradeHandler = (request, socket, head) => {
      void this.handleUpgrade(request, socket, head).catch((error: unknown) => {
        console.error('Workspace WebSocket upgrade failed.', {
          errorName: error instanceof Error ? error.name : 'NonErrorFailure',
        });
        if (!socket.destroyed) rejectUpgrade(socket, 503, 'WebSocket connection unavailable.');
      });
    };
    httpServer.on('upgrade', this.upgradeHandler);
  }

  async close(): Promise<void> {
    if (this.httpServer && this.upgradeHandler) {
      this.httpServer.off('upgrade', this.upgradeHandler);
    }
    this.upgradeHandler = undefined;
    this.httpServer = undefined;

    for (const sockets of this.clients.values()) {
      for (const client of sockets) client.socket.close(1001, 'Server shutting down');
    }
    this.clients.clear();
    await new Promise<void>((resolve) => this.webSocketServer.close(() => resolve()));

    if (this.subscriber) {
      const subscriber = this.subscriber;
      this.subscriber = undefined;
      await subscriber.quit();
    }
  }

  private async handleUpgrade(
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ): Promise<void> {
    const requestUrl = new URL(request.url ?? '/', 'http://localhost');
    if (request.method !== 'GET' || requestUrl.pathname !== '/ws') {
      rejectUpgrade(socket, 404, 'WebSocket endpoint not found.');
      return;
    }

    const workspaceId = requestUrl.searchParams.get('workspace');
    if (!workspaceId) {
      rejectUpgrade(socket, 400, 'A workspace is required.');
      return;
    }
    const after = validSequence(requestUrl.searchParams.get('after'));
    if (after === null) {
      rejectUpgrade(socket, 400, 'The after sequence is invalid.');
      return;
    }

    const sessionId = cookieValue(request, config.session.cookieName);
    const sessions = new SessionService(this.redis, config.session.ttlSeconds);
    const session = await sessions.get(sessionId);
    if (!session) {
      rejectUpgrade(socket, 401, 'Authentication required.');
      return;
    }

    const membership = await new WorkspaceRepository(this.database)
      .findMembership(workspaceId, session.sub);
    if (!membership) {
      rejectUpgrade(socket, 403, 'Workspace access denied.');
      return;
    }
    if (after > await this.eventService.currentSequence(workspaceId)) {
      rejectUpgrade(socket, 400, 'The after sequence is ahead of the workspace event stream.');
      return;
    }

    this.webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
      this.webSocketServer.emit('connection', webSocket, request);
      void this.streamClient(webSocket, workspaceId, after);
    });
  }

  private async streamClient(
    socket: WebSocket,
    workspaceId: string,
    after: number,
  ): Promise<void> {
    const client: LocalSocket = {
      socket,
      buffering: true,
      lastSequence: after,
      bufferedFrames: [],
    };
    const group = this.clients.get(workspaceId) ?? new Set<LocalSocket>();
    group.add(client);
    this.clients.set(workspaceId, group);
    socket.on('close', () => this.removeClient(workspaceId, client));
    socket.on('error', () => this.removeClient(workspaceId, client));

    try {
      const replay = await this.eventService.listAfter(workspaceId, after);
      replay.sort((left, right) => left.seq - right.seq);
      for (const frame of replay) this.sendFrame(client, frame);
      client.buffering = false;
      client.bufferedFrames.sort((left, right) => left.seq - right.seq);
      for (const frame of client.bufferedFrames) this.sendFrame(client, frame);
      client.bufferedFrames = [];
    } catch (error) {
      console.error('Workspace WebSocket replay failed.', {
        errorName: error instanceof Error ? error.name : 'NonErrorFailure',
      });
      socket.close(1011, 'Event replay unavailable');
    }
  }

  private deliverLiveFrame(channel: string, rawFrame: string): void {
    const workspaceKey = channel.split(':').pop();
    if (!workspaceKey) return;

    let workspaceId: string;
    let frame: WorkspaceEventFrame;
    try {
      workspaceId = Buffer.from(workspaceKey, 'base64url').toString('utf8');
      const decoded: unknown = JSON.parse(rawFrame);
      if (
        decoded === null
        || typeof decoded !== 'object'
        || typeof (decoded as Record<string, unknown>).seq !== 'number'
        || typeof (decoded as Record<string, unknown>).type !== 'string'
      ) {
        return;
      }
      frame = decoded as WorkspaceEventFrame;
    } catch {
      return;
    }

    for (const client of this.clients.get(workspaceId) ?? []) {
      if (client.buffering) client.bufferedFrames.push(frame);
      else this.sendFrame(client, frame);
    }
  }

  private sendFrame(client: LocalSocket, frame: WorkspaceEventFrame): void {
    if (frame.seq <= client.lastSequence || client.socket.readyState !== WebSocket.OPEN) return;
    client.socket.send(JSON.stringify(frame));
    client.lastSequence = frame.seq;
  }

  private removeClient(workspaceId: string, client: LocalSocket): void {
    const group = this.clients.get(workspaceId);
    if (!group) return;
    group.delete(client);
    if (group.size === 0) this.clients.delete(workspaceId);
  }
}

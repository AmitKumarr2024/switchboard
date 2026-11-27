import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
  type Router,
} from 'express';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Db } from 'mongodb';
import type { Redis } from 'ioredis';
import { config } from './config.js';
import { getDb } from './db.js';
import { getRedis } from './redis.js';
import { initializeDatabaseIndexes } from './shared/database/indexes.js';
import type { RequestWithCookies, RequestWithRawBody } from './shared/http.js';
import { authApiRouter, authRouter } from './modules/auth/routes.js';
import { workspacesRouter } from './modules/workspaces/routes.js';
import { conversationsRouter } from './modules/conversations/routes.js';
import { messagesRouter } from './modules/messages/routes.js';
import { pigeonWebhookRouter } from './modules/webhooks/pigeon/routes.js';
import { graderRouter } from './modules/grader/routes.js';
import { OutboundMessageWorker } from './services/outbound-message.service.js';
import { WorkspaceWebSocketService } from './services/workspace-websocket.service.js';

const app = express();
const server = createServer(app);
let database: Db | undefined;
let redis: Redis | undefined;
let outboundWorker: OutboundMessageWorker | undefined;
let webSocketService: WorkspaceWebSocketService | undefined;
let ready = false;
let shutdownTask: Promise<void> | undefined;

function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
}

function cors(req: Request, res: Response, next: NextFunction): void {
  const origin = req.get('origin');

  if (origin) {
    res.vary('Origin');
    if (origin === config.webOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    } else if (req.method === 'OPTIONS') {
      res.sendStatus(403);
      return;
    }
  }

  if (req.method === 'OPTIONS') {
    if (origin !== config.webOrigin) {
      res.sendStatus(403);
      return;
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, Idempotency-Key, x-grader-token',
    );
    res.setHeader('Access-Control-Max-Age', '600');
    res.sendStatus(204);
    return;
  }

  next();
}

function captureRawBody(
  req: IncomingMessage,
  _res: ServerResponse,
  body: Buffer,
): void {
  (req as RequestWithRawBody).rawBody = Buffer.from(body);
}

function parseCookies(req: Request, _res: Response, next: NextFunction): void {
  const cookies = Object.create(null) as Record<string, string>;
  const header = req.headers.cookie;

  if (header) {
    for (const part of header.split(';')) {
      const separator = part.indexOf('=');
      if (separator <= 0) continue;
      const name = part.slice(0, separator).trim();
      if (name) cookies[name] = part.slice(separator + 1).trim();
    }
  }

  (req as RequestWithCookies).cookies = cookies;
  next();
}

function registerRoutes(application: Express): void {
  const routeMounts: ReadonlyArray<readonly [string, Router]> = [
    ['/auth', authRouter],
    ['/api', authApiRouter],
    ['/api/workspaces', workspacesRouter],
    ['/api/conversations', conversationsRouter],
    ['/api/messages', messagesRouter],
    ['/webhooks/pigeon', pigeonWebhookRouter],
    ['/__grader', graderRouter],
  ];

  for (const [path, router] of routeMounts) {
    application.use(path, router);
  }
}

app.disable('x-powered-by');
app.use(securityHeaders);
app.use(cors);
app.use(
  '/webhooks/pigeon',
  express.raw({ type: '*/*', inflate: false, verify: captureRawBody }),
);
app.use(express.json({ verify: captureRawBody }));
app.use(express.urlencoded({ extended: false }));
app.use(parseCookies);

app.get('/healthz', (_req, res) => {
  res.status(ready ? 200 : 503).json({ ok: ready });
});

registerRoutes(app);

function listen(httpServer: Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => {
      httpServer.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      httpServer.off('error', onError);
      resolve();
    };

    httpServer.once('error', onError);
    httpServer.once('listening', onListening);
    httpServer.listen(port);
  });
}

function closeHttpServer(httpServer: Server): Promise<void> {
  if (!httpServer.listening) return Promise.resolve();
  return new Promise((resolve, reject) => {
    httpServer.close((error) => (error ? reject(error) : resolve()));
  });
}

async function closeAfterStartupFailure(): Promise<void> {
  if (outboundWorker) {
    const worker = outboundWorker;
    outboundWorker = undefined;
    await worker.stop();
  }
  if (webSocketService) {
    const sockets = webSocketService;
    webSocketService = undefined;
    await sockets.close();
  }
  if (redis) {
    redis.disconnect();
    redis = undefined;
  }
  if (database) {
    const connectedDatabase = database;
    database = undefined;
    await connectedDatabase.client.close();
  }
}

async function shutdown(signal: string): Promise<void> {
  if (shutdownTask) return shutdownTask;
  ready = false;
  shutdownTask = (async () => {
    console.info(`Received ${signal}; shutting down Switchboard.`);
    const errors: unknown[] = [];

    try {
      await closeHttpServer(server);
    } catch (error) {
      errors.push(error);
    }

    if (outboundWorker) {
      const worker = outboundWorker;
      outboundWorker = undefined;
      try {
        await worker.stop();
      } catch (error) {
        errors.push(error);
      }
    }

    if (webSocketService) {
      const sockets = webSocketService;
      webSocketService = undefined;
      try {
        await sockets.close();
      } catch (error) {
        errors.push(error);
      }
    }

    if (redis) {
      const connectedRedis = redis;
      redis = undefined;
      try {
        await connectedRedis.quit();
      } catch (error) {
        connectedRedis.disconnect();
        errors.push(error);
      }
    }

    if (database) {
      const connectedDatabase = database;
      database = undefined;
      try {
        await connectedDatabase.client.close();
      } catch (error) {
        errors.push(error);
      }
    }

    if (errors.length > 0) {
      console.error('Switchboard shutdown completed with errors:', new AggregateError(errors));
      process.exitCode = 1;
    } else {
      console.info('Switchboard shutdown complete.');
    }
  })();
  return shutdownTask;
}

function handleSignal(signal: NodeJS.Signals): void {
  void shutdown(signal).catch((error: unknown) => {
    console.error('Switchboard shutdown failed:', error);
    process.exitCode = 1;
  });
}

server.on('error', (error) => {
  console.error('HTTP server error:', error);
  if (ready) {
    process.exitCode = 1;
    void shutdown('HTTP server error').catch((shutdownError: unknown) => {
      console.error('Switchboard shutdown failed:', shutdownError);
      process.exitCode = 1;
    });
  }
});

async function start(): Promise<void> {
  try {
    if (!Number.isInteger(config.port) || config.port < 0 || config.port > 65535) {
      throw new Error('PORT must be an integer between 0 and 65535.');
    }

    database = await getDb();
    try {
      await database.command({ ping: 1 });
    } catch (error) {
      throw new Error('MongoDB readiness check failed. Check MONGO_URL and confirm MongoDB is reachable.', {
        cause: error,
      });
    }
    await initializeDatabaseIndexes(database);

    redis = getRedis();
    let redisResponse: string;
    try {
      redisResponse = await redis.ping();
    } catch (error) {
      throw new Error('Redis connection failed. Check REDIS_URL and confirm Redis is reachable.', {
        cause: error,
      });
    }
    if (redisResponse !== 'PONG') {
      throw new Error('Redis readiness check did not return PONG.');
    }

    webSocketService = new WorkspaceWebSocketService(database, redis);
    await webSocketService.start(server);
    outboundWorker = new OutboundMessageWorker(database, redis);
    outboundWorker.start();

    await listen(server, config.port);
    ready = true;
    process.once('SIGINT', () => handleSignal('SIGINT'));
    process.once('SIGTERM', () => handleSignal('SIGTERM'));

    const address = server.address();
    const listeningPort = typeof address === 'object' && address ? address.port : config.port;
    console.info(`Switchboard ready on port ${listeningPort}.`);
  } catch (error) {
    ready = false;
    console.error('Switchboard startup failed:', error);
    process.exitCode = 1;

    try {
      await closeAfterStartupFailure();
    } catch (cleanupError) {
      console.error('Startup cleanup failed:', cleanupError);
    }
  }
}

void start();

import type { Request } from 'express';

export type RequestWithRawBody = Request & { rawBody?: Buffer };
export type RequestWithCookies = Request & { cookies: Record<string, string> };

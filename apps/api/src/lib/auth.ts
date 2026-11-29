import { constantTimeEqual, sha256Hex } from '@invite/shared';
import type { MiddlewareHandler } from 'hono';
import type { AppBindings } from '../types.js';
import { ApiHttpError } from './errors.js';
import { enforceRateLimit, getClientIp } from './rateLimit.js';

function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue) {
    return null;
  }
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  return match?.[1]?.trim() || null;
}

export const requireAdmin: MiddlewareHandler<AppBindings> = async (c, next) => {
  const secret = c.env.ADMIN_SECRET;
  if (!secret || secret.length === 0) {
    throw new ApiHttpError(500, 'SERVER_MISCONFIGURED', 'ADMIN_SECRET is not configured');
  }

  const token = extractBearerToken(c.req.header('Authorization'));
  if (!token || !constantTimeEqual(token, secret)) {
    await enforceRateLimit(c.env.RL_AUTH_FAIL, `admin:${getClientIp(c)}`);
    throw new ApiHttpError(401, 'UNAUTHORIZED', 'Invalid or missing admin credentials');
  }

  await next();
};

export const requireScanner: MiddlewareHandler<AppBindings> = async (c, next) => {
  const key = extractBearerToken(c.req.header('Authorization'));
  if (!key) {
    await enforceRateLimit(c.env.RL_AUTH_FAIL, `scanner:${getClientIp(c)}`);
    throw new ApiHttpError(401, 'UNAUTHORIZED', 'Missing scanner authorization key');
  }

  const keyHash = await sha256Hex(key);
  const scanner = await c.env.DB.prepare(
    `SELECT id, event_id, name, revoked_at
     FROM scanners
     WHERE key_hash = ?`
  )
    .bind(keyHash)
    .first<{
      id: string;
      event_id: string;
      name: string;
      revoked_at: string | null;
    }>();

  if (!scanner || scanner.revoked_at !== null) {
    await enforceRateLimit(c.env.RL_AUTH_FAIL, `scanner:${getClientIp(c)}`);
    throw new ApiHttpError(401, 'UNAUTHORIZED', 'Invalid or revoked scanner key');
  }

  c.set('scanner', {
    id: scanner.id,
    eventId: scanner.event_id,
    name: scanner.name,
  });

  await next();
};

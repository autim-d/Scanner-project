import type { Context } from 'hono';
import type { AppBindings, RateLimitBinding } from '../types.js';
import { ApiHttpError } from './errors.js';

export function getClientIp(c: Context<AppBindings>): string {
  const cfIp = c.req.header('CF-Connecting-IP')?.trim();
  return cfIp || 'unknown';
}

export async function enforceRateLimit(
  limiter: RateLimitBinding | undefined,
  key: string
): Promise<void> {
  if (!limiter) {
    return;
  }
  const { success } = await limiter.limit({ key });
  if (!success) {
    throw new ApiHttpError(429, 'RATE_LIMITED', 'Too many requests, please try again later');
  }
}

import { Hono } from 'hono';
import type { ApiError, HealthResponse } from '@invite/shared';

export interface Env {
  DB: D1Database;
  ADMIN_SECRET?: string;
}

const app = new Hono<{ Bindings: Env }>();

app.get('/api/health', (c) => {
  const payload: HealthResponse = {
    ok: true,
    service: 'invite-api',
    timestamp: new Date().toISOString(),
  };
  return c.json(payload, 200);
});

app.notFound((c) => {
  const payload: ApiError = {
    error: {
      code: 'NOT_FOUND',
      message: 'Route not found',
    },
  };
  return c.json(payload, 404);
});

app.onError((err, c) => {
  console.error('Unhandled worker error:', err);
  const payload: ApiError = {
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Internal server error',
    },
  };
  return c.json(payload, 500);
});

export default app;

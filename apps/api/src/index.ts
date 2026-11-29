import type { HealthResponse } from '@invite/shared';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { requireAdmin, requireScanner } from './lib/auth.js';
import { ApiHttpError, errorResponse } from './lib/errors.js';
import { enforceRateLimit, getClientIp } from './lib/rateLimit.js';
import { eventsRoutes } from './routes/events.js';
import { invitationsRoutes } from './routes/invitations.js';
import { scannerRoutes } from './routes/scanner.js';
import { scannersRoutes } from './routes/scanners.js';
import { typesRoutes } from './routes/types.js';
import type { AppBindings } from './types.js';

const app = new Hono<AppBindings>();

app.use('*', async (c, next) => {
  await next();
  c.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('X-Frame-Options', 'DENY');
});

app.use('/api/*', async (c, next) => {
  if (c.req.method !== 'OPTIONS') {
    await enforceRateLimit(c.env.RL_GLOBAL, `global:${getClientIp(c)}`);
  }
  await next();
});

app.use(
  '/api/*',
  cors({
    origin: (origin, c) => {
      const allowed = c.env.DASHBOARD_ORIGIN?.trim();
      if (!allowed) {
        return '';
      }
      return origin === allowed ? origin : '';
    },
    allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Authorization', 'Content-Type'],
    maxAge: 600,
  })
);

app.get('/api/health', (c) => {
  const payload: HealthResponse = {
    ok: true,
    service: 'invite-api',
    timestamp: new Date().toISOString(),
  };
  return c.json(payload, 200);
});

app.use('/api/events', requireAdmin);
app.use('/api/events/*', requireAdmin);
app.route('/api/events', eventsRoutes);
app.route('/api/events/:id/types', typesRoutes);
app.route('/api/events/:id/invitations', invitationsRoutes);
app.route('/api/events/:id/scanners', scannersRoutes);

app.use('/api/scanner/*', requireScanner);
app.route('/api/scanner', scannerRoutes);

app.notFound((c) => errorResponse(c, 404, 'NOT_FOUND', 'Route not found'));

app.onError((err, c) => {
  if (err instanceof ApiHttpError) {
    return errorResponse(c, err.status, err.code, err.message);
  }
  console.error('Unhandled worker error:', err instanceof Error ? err.message : 'unknown');
  return errorResponse(c, 500, 'INTERNAL_ERROR', 'Internal server error');
});

export default app;

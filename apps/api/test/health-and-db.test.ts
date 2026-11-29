import { applyD1Migrations, env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { ApiErrorSchema, HealthResponseSchema } from '@invite/shared';
import { buildSeedSql, DEMO_EVENT_ID } from '../src/seed-sql.js';

describe('invite-api health and D1 schema', () => {
  beforeAll(async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  });

  it('GET /api/health returns 200 with HealthResponse payload', async () => {
    const response = await SELF.fetch('http://localhost/api/health');
    expect(response.status).toBe(200);
    const body = await response.json();
    const parsed = HealthResponseSchema.safeParse(body);
    expect(parsed.success).toBe(true);
  });

  it('unknown routes return 404 with standard ApiError shape', async () => {
    const response = await SELF.fetch('http://localhost/api/does-not-exist');
    expect(response.status).toBe(404);
    const body = await response.json();
    const parsed = ApiErrorSchema.safeParse(body);
    expect(parsed.success).toBe(true);
  });

  it('applies 0001_init.sql tables, constraints, and seed data cleanly', async () => {
    const sql = await buildSeedSql('2026-11-29T16:50:00.000Z');
    const statements = sql
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    await env.DB.batch(statements.map((stmt) => env.DB.prepare(stmt)));

    const counts = await env.DB.prepare(
      `SELECT t.kind, t.name, COUNT(i.id) AS total
       FROM invitation_types t
       LEFT JOIN invitations i ON i.type_id = t.id
       WHERE t.event_id = ?
       GROUP BY t.id
       ORDER BY t.sort_order ASC`
    )
      .bind(DEMO_EVENT_ID)
      .all<{ kind: string; name: string; total: number }>();

    expect(counts.results).toEqual([
      { kind: 'regular', name: 'Regular', total: 15 },
      { kind: 'vip', name: 'VIP', total: 5 },
      { kind: 'custom', name: 'Press', total: 3 },
    ]);

    // Enforce case-insensitive unique type name per event
    await expect(
      env.DB.prepare(
        `INSERT INTO invitation_types (id, event_id, kind, name, color, sort_order, created_at)
         VALUES ('00000000-0000-4000-8000-000000000199', ?, 'custom', 'press', '#DC2626', 3, '2026-11-29T16:50:00.000Z')`
      )
        .bind(DEMO_EVENT_ID)
        .run()
    ).rejects.toThrow();

    // Enforce unique type color per event
    await expect(
      env.DB.prepare(
        `INSERT INTO invitation_types (id, event_id, kind, name, color, sort_order, created_at)
         VALUES ('00000000-0000-4000-8000-000000000198', ?, 'custom', 'Staff', '#059669', 3, '2026-11-29T16:50:00.000Z')`
      )
        .bind(DEMO_EVENT_ID)
        .run()
    ).rejects.toThrow();

    // Enforce at most one VIP per event
    await expect(
      env.DB.prepare(
        `INSERT INTO invitation_types (id, event_id, kind, name, color, sort_order, created_at)
         VALUES ('00000000-0000-4000-8000-000000000197', ?, 'vip', 'VIP Extra', '#9333EA', 3, '2026-11-29T16:50:00.000Z')`
      )
        .bind(DEMO_EVENT_ID)
        .run()
    ).rejects.toThrow();
  });
});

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

    // Enforce case-insensitive unique type color per event
    await expect(
      env.DB.prepare(
        `INSERT INTO invitation_types (id, event_id, kind, name, color, sort_order, created_at)
         VALUES ('00000000-0000-4000-8000-000000000196', ?, 'custom', 'Media', '#1d4ed8', 3, '2026-11-29T16:50:00.000Z')`
      )
        .bind(DEMO_EVENT_ID)
        .run()
    ).rejects.toThrow();

    // Enforce trimmed type name
    await expect(
      env.DB.prepare(
        `INSERT INTO invitation_types (id, event_id, kind, name, color, sort_order, created_at)
         VALUES ('00000000-0000-4000-8000-000000000195', ?, 'custom', ' Untrimmed ', '#DC2626', 3, '2026-11-29T16:50:00.000Z')`
      )
        .bind(DEMO_EVENT_ID)
        .run()
    ).rejects.toThrow();

    // Enforce cross-event type_id ownership via composite FK and event delete cascade with scan_events
    const otherEventId = '00000000-0000-4000-8000-000000000002';
    const otherTypeId = '00000000-0000-4000-8000-000000000201';
    const scannerId = '00000000-0000-4000-8000-000000000301';

    await env.DB.prepare(
      `INSERT INTO events (id, title, message, seats_per_invitation, status, created_at)
       VALUES (?, 'Other Event', '', 1, 'draft', '2026-11-29T16:50:00.000Z')`
    )
      .bind(otherEventId)
      .run();

    await env.DB.prepare(
      `INSERT INTO invitation_types (id, event_id, kind, name, color, sort_order, created_at)
       VALUES (?, ?, 'regular', 'Regular', '#1D4ED8', 0, '2026-11-29T16:50:00.000Z')`
    )
      .bind(otherTypeId, otherEventId)
      .run();

    await expect(
      env.DB.prepare(
        `INSERT INTO invitations (event_id, type_id, number, token, token_hash, manual_code, manual_hash, created_at)
         VALUES (?, ?, 99, 'abcdefghijklmnopqrstuv', ?, '0099-ABCD', ?, '2026-11-29T16:50:00.000Z')`
      )
        .bind(DEMO_EVENT_ID, otherTypeId, 'a'.repeat(64), 'b'.repeat(64))
        .run()
    ).rejects.toThrow();

    await env.DB.prepare(
      `INSERT INTO scanners (id, event_id, name, key_hash, created_at)
       VALUES (?, ?, 'Gate 1', ?, '2026-11-29T16:50:00.000Z')`
    )
      .bind(scannerId, otherEventId, 'c'.repeat(64))
      .run();

    await env.DB.prepare(
      `INSERT INTO scan_events (id, event_id, scanner_id, token_hash, result, scanned_at, received_at)
       VALUES ('00000000-0000-4000-8000-000000000401', ?, ?, ?, 'INVALID', '2026-11-29T16:51:00.000Z', '2026-11-29T16:51:05.000Z')`
    )
      .bind(otherEventId, scannerId, 'd'.repeat(64))
      .run();

    await expect(
      env.DB.prepare(`DELETE FROM events WHERE id = ?`).bind(otherEventId).run()
    ).resolves.toBeDefined();
  });
});

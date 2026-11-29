import { CreateScannerRequestSchema, generateScannerKey, sha256Hex } from '@invite/shared';
import { Hono } from 'hono';
import { ApiHttpError, parseJsonBody } from '../lib/errors.js';
import type { AppBindings } from '../types.js';

export const scannersRoutes = new Hono<AppBindings>();

interface ScannerRow {
  id: string;
  event_id: string;
  name: string;
  created_at: string;
  revoked_at: string | null;
}

function mapScannerRow(row: ScannerRow) {
  return {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
  };
}

scannersRoutes.post('/', async (c) => {
  const eventId = c.req.param('id')!;
  const body = await parseJsonBody(c, CreateScannerRequestSchema);

  const eventRow = await c.env.DB.prepare(`SELECT id FROM events WHERE id = ?`)
    .bind(eventId)
    .first<{ id: string }>();
  if (!eventRow) {
    throw new ApiHttpError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }

  const scannerId = crypto.randomUUID();
  const key = generateScannerKey();
  const keyHash = await sha256Hex(key);
  const now = new Date().toISOString();

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO scanners (id, event_id, name, key_hash, created_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, NULL)`
    ).bind(scannerId, eventId, body.name, keyHash, now),
    c.env.DB.prepare(
      `INSERT INTO admin_audit (id, event_id, action, detail, at)
       VALUES (?, ?, 'SCANNER_CREATED', ?, ?)`
    ).bind(crypto.randomUUID(), eventId, JSON.stringify({ scannerId, name: body.name }), now),
  ]);

  return c.json(
    {
      scanner: {
        id: scannerId,
        eventId,
        name: body.name,
        createdAt: now,
        revokedAt: null,
      },
      key,
    },
    201
  );
});

scannersRoutes.get('/', async (c) => {
  const eventId = c.req.param('id')!;
  const eventRow = await c.env.DB.prepare(`SELECT id FROM events WHERE id = ?`)
    .bind(eventId)
    .first<{ id: string }>();
  if (!eventRow) {
    throw new ApiHttpError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }

  const rows = await c.env.DB.prepare(
    `SELECT id, event_id, name, created_at, revoked_at
     FROM scanners
     WHERE event_id = ?
     ORDER BY created_at ASC`
  )
    .bind(eventId)
    .all<ScannerRow>();

  return c.json({ scanners: rows.results.map(mapScannerRow) });
});

scannersRoutes.delete('/:scannerId', async (c) => {
  const eventId = c.req.param('id')!;
  const scannerId = c.req.param('scannerId')!;

  const existing = await c.env.DB.prepare(
    `SELECT id, event_id, name, created_at, revoked_at
     FROM scanners
     WHERE id = ? AND event_id = ?`
  )
    .bind(scannerId, eventId)
    .first<ScannerRow>();

  if (!existing) {
    throw new ApiHttpError(404, 'SCANNER_NOT_FOUND', 'Scanner not found for this event');
  }

  const now = existing.revoked_at ?? new Date().toISOString();
  if (!existing.revoked_at) {
    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE scanners SET revoked_at = ? WHERE id = ? AND event_id = ?`).bind(
        now,
        scannerId,
        eventId
      ),
      c.env.DB.prepare(
        `INSERT INTO admin_audit (id, event_id, action, detail, at)
         VALUES (?, ?, 'SCANNER_REVOKED', ?, ?)`
      ).bind(crypto.randomUUID(), eventId, JSON.stringify({ scannerId }), now),
    ]);
  }

  return c.json({
    scanner: {
      id: existing.id,
      eventId: existing.event_id,
      name: existing.name,
      createdAt: existing.created_at,
      revokedAt: now,
    },
  });
});

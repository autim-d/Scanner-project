import {
  AppendInvitationsRequestSchema,
  ListInvitationsQuerySchema,
  UpdateInvitationRequestSchema,
} from '@invite/shared';
import { Hono } from 'hono';
import { ApiHttpError, parseJsonBody, parseQuery } from '../lib/errors.js';
import { buildInvitationInsertStatements, runBatchWithCollisionRetry } from '../lib/invitations.js';
import type { AppBindings } from '../types.js';

export const invitationsRoutes = new Hono<AppBindings>();

interface InvitationRow {
  id: number;
  event_id: string;
  type_id: string;
  number: number;
  token: string;
  token_hash: string;
  manual_code: string;
  manual_hash: string;
  label: string | null;
  status: 'unused' | 'used';
  used_at: string | null;
  used_by_scanner: string | null;
  created_at: string;
}

function mapInvitationRow(row: InvitationRow) {
  return {
    id: row.id,
    eventId: row.event_id,
    typeId: row.type_id,
    number: row.number,
    token: row.token,
    tokenHash: row.token_hash,
    manualCode: row.manual_code,
    manualHash: row.manual_hash,
    label: row.label,
    status: row.status,
    usedAt: row.used_at,
    usedByScanner: row.used_by_scanner,
    createdAt: row.created_at,
  };
}

async function assertTypeBelongsToEvent(
  db: D1Database,
  eventId: string,
  typeId: string
): Promise<void> {
  const row = await db
    .prepare(`SELECT id FROM invitation_types WHERE id = ? AND event_id = ?`)
    .bind(typeId, eventId)
    .first<{ id: string }>();
  if (!row) {
    throw new ApiHttpError(404, 'TYPE_NOT_FOUND', 'Invitation type not found for this event');
  }
}

invitationsRoutes.post('/', async (c) => {
  const eventId = c.req.param('id')!;
  const body = await parseJsonBody(c, AppendInvitationsRequestSchema);

  await assertTypeBelongsToEvent(c.env.DB, eventId, body.typeId);

  const maxRow = await c.env.DB.prepare(
    `SELECT COALESCE(MAX(number), 0) AS max_num FROM invitations WHERE event_id = ?`
  )
    .bind(eventId)
    .first<{ max_num: number }>();

  const startNumber = Number(maxRow?.max_num ?? 0) + 1;
  const now = new Date().toISOString();

  await runBatchWithCollisionRetry(c.env.DB, async () => {
    const statements = await buildInvitationInsertStatements(
      c.env.DB,
      eventId,
      startNumber,
      [{ typeId: body.typeId, count: body.count }],
      now
    );
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO admin_audit (id, event_id, action, detail, at)
         VALUES (?, ?, 'INVITATIONS_APPENDED', ?, ?)`
      ).bind(
        crypto.randomUUID(),
        eventId,
        JSON.stringify({
          typeId: body.typeId,
          count: body.count,
          startNumber,
          endNumber: startNumber + body.count - 1,
        }),
        now
      )
    );
    return statements;
  });

  return c.json(
    {
      appended: body.count,
      typeId: body.typeId,
      startNumber,
      endNumber: startNumber + body.count - 1,
    },
    201
  );
});

invitationsRoutes.get('/', async (c) => {
  const eventId = c.req.param('id')!;
  const query = parseQuery(c, ListInvitationsQuerySchema);

  const eventRow = await c.env.DB.prepare(`SELECT id FROM events WHERE id = ?`)
    .bind(eventId)
    .first<{ id: string }>();
  if (!eventRow) {
    throw new ApiHttpError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }

  if (query.typeId) {
    await assertTypeBelongsToEvent(c.env.DB, eventId, query.typeId);
  }

  const cursor = query.cursor ?? 0;
  const limit = query.limit;

  const sql = query.typeId
    ? `SELECT id, event_id, type_id, number, token, token_hash, manual_code, manual_hash,
              label, status, used_at, used_by_scanner, created_at
       FROM invitations
       WHERE event_id = ? AND type_id = ? AND number > ?
       ORDER BY number ASC
       LIMIT ?`
    : `SELECT id, event_id, type_id, number, token, token_hash, manual_code, manual_hash,
              label, status, used_at, used_by_scanner, created_at
       FROM invitations
       WHERE event_id = ? AND number > ?
       ORDER BY number ASC
       LIMIT ?`;

  const bindings = query.typeId
    ? [eventId, query.typeId, cursor, limit + 1]
    : [eventId, cursor, limit + 1];

  const rows = await c.env.DB.prepare(sql)
    .bind(...bindings)
    .all<InvitationRow>();

  const hasMore = rows.results.length > limit;
  const pageRows = hasMore ? rows.results.slice(0, limit) : rows.results;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor = hasMore && lastRow ? String(lastRow.number) : null;

  return c.json({
    invitations: pageRows.map(mapInvitationRow),
    cursor: nextCursor,
  });
});

invitationsRoutes.patch('/:number', async (c) => {
  const eventId = c.req.param('id')!;
  const numberParam = Number.parseInt(c.req.param('number')!, 10);
  if (!Number.isInteger(numberParam) || numberParam < 1) {
    throw new ApiHttpError(400, 'INVALID_NUMBER', 'Invitation number must be a positive integer');
  }

  const body = await parseJsonBody(c, UpdateInvitationRequestSchema);

  const existing = await c.env.DB.prepare(
    `SELECT id, event_id, type_id, number, token, token_hash, manual_code, manual_hash,
            label, status, used_at, used_by_scanner, created_at
     FROM invitations
     WHERE event_id = ? AND number = ?`
  )
    .bind(eventId, numberParam)
    .first<InvitationRow>();

  if (!existing) {
    throw new ApiHttpError(404, 'INVITATION_NOT_FOUND', 'Invitation not found');
  }

  const now = new Date().toISOString();
  const nextLabel = body.label !== undefined ? body.label : existing.label;
  const nextStatus = body.status ?? existing.status;

  let nextUsedAt = existing.used_at;
  let nextUsedByScanner = existing.used_by_scanner;
  if (body.status === 'unused') {
    nextUsedAt = null;
    nextUsedByScanner = null;
  } else if (body.status === 'used' && existing.status === 'unused') {
    nextUsedAt = now;
  }

  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE invitations
       SET label = ?, status = ?, used_at = ?, used_by_scanner = ?, updated_at = ?
       WHERE id = ? AND event_id = ?`
    ).bind(nextLabel, nextStatus, nextUsedAt, nextUsedByScanner, now, existing.id, eventId),
    c.env.DB.prepare(
      `INSERT INTO admin_audit (id, event_id, action, detail, at)
       VALUES (?, ?, 'INVITATION_UPDATED', ?, ?)`
    ).bind(crypto.randomUUID(), eventId, JSON.stringify({ number: numberParam, ...body }), now),
  ]);

  const updated = await c.env.DB.prepare(
    `SELECT id, event_id, type_id, number, token, token_hash, manual_code, manual_hash,
            label, status, used_at, used_by_scanner, created_at
     FROM invitations
     WHERE id = ?`
  )
    .bind(existing.id)
    .first<InvitationRow>();

  return c.json({ invitation: mapInvitationRow(updated!) });
});

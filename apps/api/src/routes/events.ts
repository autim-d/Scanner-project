import {
  CreateEventRequestSchema,
  ExportCsvQuerySchema,
  PurgeEventRequestSchema,
  UpdateEventRequestSchema,
  type DesignJson,
} from '@invite/shared';
import { Hono } from 'hono';
import { ApiHttpError, parseJsonBody, parseQuery } from '../lib/errors.js';
import { buildInvitationInsertStatements, runBatchWithCollisionRetry } from '../lib/invitations.js';
import type { AppBindings } from '../types.js';

export const eventsRoutes = new Hono<AppBindings>();

interface EventRow {
  id: string;
  title: string;
  message: string;
  seats_per_invitation: number;
  status: 'draft' | 'active' | 'archived';
  created_at: string;
}

interface TypeStatsRow {
  id: string;
  event_id: string;
  kind: 'regular' | 'vip' | 'custom';
  name: string;
  color: string;
  seating_hint: string | null;
  message: string | null;
  design_json: string;
  sort_order: number;
  created_at: string;
  total_count: number;
  used_count: number;
}

function mapEventRow(row: EventRow) {
  return {
    id: row.id,
    title: row.title,
    message: row.message,
    seatsPerInvitation: row.seats_per_invitation,
    status: row.status,
    createdAt: row.created_at,
  };
}

function parseDesignJson(raw: string): DesignJson {
  try {
    return JSON.parse(raw) as DesignJson;
  } catch {
    return {};
  }
}

export async function getEventDetailOrThrow(db: D1Database, eventId: string) {
  const eventRow = await db
    .prepare(
      `SELECT id, title, message, seats_per_invitation, status, created_at
       FROM events
       WHERE id = ?`
    )
    .bind(eventId)
    .first<EventRow>();

  if (!eventRow) {
    throw new ApiHttpError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }

  const typeRows = await db
    .prepare(
      `SELECT t.id, t.event_id, t.kind, t.name, t.color, t.seating_hint, t.message,
              t.design_json, t.sort_order, t.created_at,
              COUNT(i.id) AS total_count,
              COALESCE(SUM(CASE WHEN i.status = 'used' THEN 1 ELSE 0 END), 0) AS used_count
       FROM invitation_types t
       LEFT JOIN invitations i ON i.type_id = t.id AND i.event_id = t.event_id
       WHERE t.event_id = ?
       GROUP BY t.id
       ORDER BY t.sort_order ASC, t.created_at ASC`
    )
    .bind(eventId)
    .all<TypeStatsRow>();

  const scannerRows = await db
    .prepare(
      `SELECT s.id, s.name, s.created_at, s.revoked_at,
              COUNT(se.id) AS scan_count
       FROM scanners s
       LEFT JOIN scan_events se ON se.scanner_id = s.id AND se.event_id = s.event_id
       WHERE s.event_id = ?
       GROUP BY s.id
       ORDER BY s.created_at ASC`
    )
    .bind(eventId)
    .all<{
      id: string;
      name: string;
      created_at: string;
      revoked_at: string | null;
      scan_count: number;
    }>();

  let total = 0;
  let used = 0;
  const types = typeRows.results.map((row) => {
    const totalCount = Number(row.total_count ?? 0);
    const usedCount = Number(row.used_count ?? 0);
    total += totalCount;
    used += usedCount;
    return {
      id: row.id,
      eventId: row.event_id,
      kind: row.kind,
      name: row.name,
      color: row.color,
      seatingHint: row.seating_hint,
      message: row.message,
      designJson: parseDesignJson(row.design_json),
      sortOrder: row.sort_order,
      createdAt: row.created_at,
      totalCount,
      usedCount,
    };
  });

  const scanners = scannerRows.results.map((s) => ({
    id: s.id,
    name: s.name,
    createdAt: s.created_at,
    revokedAt: s.revoked_at,
    scanCount: Number(s.scan_count ?? 0),
  }));

  return {
    event: mapEventRow(eventRow),
    stats: {
      total,
      used,
      unused: total - used,
    },
    types,
    scanners,
  };
}

function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const str = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

eventsRoutes.post('/', async (c) => {
  const body = await parseJsonBody(c, CreateEventRequestSchema);
  const eventId = crypto.randomUUID();
  const now = new Date().toISOString();

  const typeEntries = body.types.map((t, index) => ({
    id: crypto.randomUUID(),
    kind: t.kind,
    name: t.name.trim(),
    color: t.color.toUpperCase(),
    seatingHint: t.seatingHint ?? null,
    count: t.count,
    sortOrder: index,
  }));

  await runBatchWithCollisionRetry(c.env.DB, async () => {
    const statements: D1PreparedStatement[] = [
      c.env.DB.prepare(
        `INSERT INTO events (id, title, message, seats_per_invitation, status, created_at)
         VALUES (?, ?, ?, ?, 'draft', ?)`
      ).bind(eventId, body.title, body.message, body.seatsPerInvitation, now),
    ];

    for (const t of typeEntries) {
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO invitation_types (id, event_id, kind, name, color, seating_hint, message, design_json, sort_order, created_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL, '{}', ?, ?)`
        ).bind(t.id, eventId, t.kind, t.name, t.color, t.seatingHint, t.sortOrder, now)
      );
    }

    const invitationStatements = await buildInvitationInsertStatements(
      c.env.DB,
      eventId,
      1,
      typeEntries.map((t) => ({ typeId: t.id, count: t.count })),
      now
    );
    statements.push(...invitationStatements);

    statements.push(
      c.env.DB.prepare(
        `INSERT INTO admin_audit (id, event_id, action, detail, at)
         VALUES (?, ?, 'EVENT_CREATED', ?, ?)`
      ).bind(
        crypto.randomUUID(),
        eventId,
        JSON.stringify({
          typeCount: typeEntries.length,
          invitationCount: typeEntries.reduce((sum, t) => sum + t.count, 0),
        }),
        now
      )
    );

    return statements;
  });

  const detail = await getEventDetailOrThrow(c.env.DB, eventId);
  return c.json(detail, 201);
});

eventsRoutes.get('/', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT e.id, e.title, e.message, e.seats_per_invitation, e.status, e.created_at,
            COUNT(i.id) AS total_count,
            COALESCE(SUM(CASE WHEN i.status = 'used' THEN 1 ELSE 0 END), 0) AS used_count
     FROM events e
     LEFT JOIN invitations i ON i.event_id = e.id
     GROUP BY e.id
     ORDER BY e.created_at DESC`
  ).all<EventRow & { total_count: number; used_count: number }>();

  return c.json({
    events: rows.results.map((row) => {
      const total = Number(row.total_count ?? 0);
      const used = Number(row.used_count ?? 0);
      return {
        ...mapEventRow(row),
        stats: { total, used, unused: total - used },
      };
    }),
  });
});

eventsRoutes.get('/:id', async (c) => {
  const eventId = c.req.param('id');
  const detail = await getEventDetailOrThrow(c.env.DB, eventId);
  return c.json(detail);
});

eventsRoutes.patch('/:id', async (c) => {
  const eventId = c.req.param('id');
  const body = await parseJsonBody(c, UpdateEventRequestSchema);

  const existing = await c.env.DB.prepare(
    `SELECT id, title, message, seats_per_invitation, status, created_at
     FROM events
     WHERE id = ?`
  )
    .bind(eventId)
    .first<EventRow>();

  if (!existing) {
    throw new ApiHttpError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }

  const nextTitle = body.title ?? existing.title;
  const nextMessage = body.message ?? existing.message;
  const nextSeats = body.seatsPerInvitation ?? existing.seats_per_invitation;
  const nextStatus = body.status ?? existing.status;
  const now = new Date().toISOString();

  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE events
       SET title = ?, message = ?, seats_per_invitation = ?, status = ?
       WHERE id = ?`
    ).bind(nextTitle, nextMessage, nextSeats, nextStatus, eventId),
    c.env.DB.prepare(
      `INSERT INTO admin_audit (id, event_id, action, detail, at)
       VALUES (?, ?, 'EVENT_UPDATED', ?, ?)`
    ).bind(crypto.randomUUID(), eventId, JSON.stringify(body), now),
  ]);

  return c.json({
    event: {
      id: existing.id,
      title: nextTitle,
      message: nextMessage,
      seatsPerInvitation: nextSeats,
      status: nextStatus,
      createdAt: existing.created_at,
    },
  });
});

eventsRoutes.get('/:id/export.csv', async (c) => {
  const eventId = c.req.param('id');
  const query = parseQuery(c, ExportCsvQuerySchema);
  const includeTokens = query.includeTokens === 'true';

  const eventExists = await c.env.DB.prepare(`SELECT id FROM events WHERE id = ?`)
    .bind(eventId)
    .first<{ id: string }>();
  if (!eventExists) {
    throw new ApiHttpError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }

  const rows = await c.env.DB.prepare(
    `SELECT i.number, t.name AS type_name, t.kind AS type_kind, i.manual_code,
            i.label, i.status, i.used_at, i.used_by_scanner, i.token
     FROM invitations i
     INNER JOIN invitation_types t ON t.id = i.type_id AND t.event_id = i.event_id
     WHERE i.event_id = ?
     ORDER BY i.number ASC`
  )
    .bind(eventId)
    .all<{
      number: number;
      type_name: string;
      type_kind: string;
      manual_code: string;
      label: string | null;
      status: string;
      used_at: string | null;
      used_by_scanner: string | null;
      token: string;
    }>();

  const headers = [
    'number',
    'type_name',
    'type_kind',
    'manual_code',
    'label',
    'status',
    'used_at',
    'used_by_scanner',
  ];
  if (includeTokens) {
    headers.push('token');
  }

  const lines = [headers.join(',')];
  for (const row of rows.results) {
    const cells = [
      csvCell(row.number),
      csvCell(row.type_name),
      csvCell(row.type_kind),
      csvCell(row.manual_code),
      csvCell(row.label),
      csvCell(row.status),
      csvCell(row.used_at),
      csvCell(row.used_by_scanner),
    ];
    if (includeTokens) {
      cells.push(csvCell(row.token));
    }
    lines.push(cells.join(','));
  }

  return new Response(lines.join('\r\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="event-${eventId}.csv"`,
    },
  });
});

eventsRoutes.post('/:id/purge', async (c) => {
  const eventId = c.req.param('id');
  await parseJsonBody(c, PurgeEventRequestSchema);

  const eventExists = await c.env.DB.prepare(`SELECT id FROM events WHERE id = ?`)
    .bind(eventId)
    .first<{ id: string }>();
  if (!eventExists) {
    throw new ApiHttpError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }

  const counts = await c.env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM invitations WHERE event_id = ?) AS inv_count,
       (SELECT COUNT(*) FROM scan_events WHERE event_id = ?) AS scan_count`
  )
    .bind(eventId, eventId)
    .first<{ inv_count: number; scan_count: number }>();

  const purgedInvitations = Number(counts?.inv_count ?? 0);
  const purgedScanEvents = Number(counts?.scan_count ?? 0);
  const now = new Date().toISOString();

  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM scan_events WHERE event_id = ?`).bind(eventId),
    c.env.DB.prepare(`DELETE FROM invitations WHERE event_id = ?`).bind(eventId),
    c.env.DB.prepare(`DELETE FROM design_assets WHERE event_id = ?`).bind(eventId),
    c.env.DB.prepare(`UPDATE events SET status = 'archived' WHERE id = ?`).bind(eventId),
    c.env.DB.prepare(
      `UPDATE scanners SET revoked_at = ? WHERE event_id = ? AND revoked_at IS NULL`
    ).bind(now, eventId),
    c.env.DB.prepare(
      `INSERT INTO admin_audit (id, event_id, action, detail, at)
       VALUES (?, ?, 'EVENT_PURGED', ?, ?)`
    ).bind(
      crypto.randomUUID(),
      eventId,
      JSON.stringify({ purgedInvitations, purgedScanEvents }),
      now
    ),
  ]);

  return c.json({ purgedInvitations, purgedScanEvents });
});

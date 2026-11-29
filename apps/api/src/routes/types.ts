import {
  CreateCustomTypeRequestSchema,
  DELTA_E_THRESHOLD,
  isDistinct,
  MAX_DESIGN_ASSET_BYTES,
  MAX_TYPES_PER_EVENT,
  UpdateTypeRequestSchema,
  type DesignJson,
} from '@invite/shared';
import { Hono } from 'hono';
import { ApiHttpError, parseJsonBody } from '../lib/errors.js';
import { buildInvitationInsertStatements, runBatchWithCollisionRetry } from '../lib/invitations.js';
import { isAllowedImageMime, verifyImageMagicBytes } from '../lib/magic-bytes.js';
import type { AppBindings } from '../types.js';

export const typesRoutes = new Hono<AppBindings>();

interface TypeRow {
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
}

function mapTypeRow(row: TypeRow) {
  let designJson: DesignJson = {};
  try {
    designJson = JSON.parse(row.design_json) as DesignJson;
  } catch {
    designJson = {};
  }
  return {
    id: row.id,
    eventId: row.event_id,
    kind: row.kind,
    name: row.name,
    color: row.color,
    seatingHint: row.seating_hint,
    message: row.message,
    designJson,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

async function assertEventExists(db: D1Database, eventId: string): Promise<void> {
  const row = await db
    .prepare(`SELECT id FROM events WHERE id = ?`)
    .bind(eventId)
    .first<{ id: string }>();
  if (!row) {
    throw new ApiHttpError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }
}

async function getTypeForEventOrThrow(
  db: D1Database,
  eventId: string,
  typeId: string
): Promise<TypeRow> {
  const row = await db
    .prepare(
      `SELECT id, event_id, kind, name, color, seating_hint, message, design_json, sort_order, created_at
       FROM invitation_types
       WHERE id = ? AND event_id = ?`
    )
    .bind(typeId, eventId)
    .first<TypeRow>();

  if (!row) {
    throw new ApiHttpError(404, 'TYPE_NOT_FOUND', 'Invitation type not found for this event');
  }
  return row;
}

typesRoutes.post('/', async (c) => {
  const eventId = c.req.param('id')!;
  const body = await parseJsonBody(c, CreateCustomTypeRequestSchema);
  await assertEventExists(c.env.DB, eventId);

  const existingTypes = await c.env.DB.prepare(
    `SELECT id, name, color, sort_order
     FROM invitation_types
     WHERE event_id = ?`
  )
    .bind(eventId)
    .all<{ id: string; name: string; color: string; sort_order: number }>();

  if (existingTypes.results.length >= MAX_TYPES_PER_EVENT) {
    throw new ApiHttpError(
      400,
      'MAX_TYPES_EXCEEDED',
      `At most ${MAX_TYPES_PER_EVENT} invitation types are allowed per event`
    );
  }

  const normalizedName = body.name.trim();
  const normalizedColor = body.color.toUpperCase();

  for (const existing of existingTypes.results) {
    if (existing.name.trim().toLowerCase() === normalizedName.toLowerCase()) {
      throw new ApiHttpError(
        409,
        'DUPLICATE_TYPE_NAME',
        `Type name "${normalizedName}" already exists`
      );
    }
  }

  const existingColors = existingTypes.results.map((t) => t.color);
  if (!isDistinct(normalizedColor, existingColors, DELTA_E_THRESHOLD)) {
    throw new ApiHttpError(
      400,
      'COLOR_NOT_DISTINCT',
      `Color "${normalizedColor}" must be unique and have CIE76 delta-E >= ${DELTA_E_THRESHOLD} from existing types`
    );
  }

  const maxNumberRow = await c.env.DB.prepare(
    `SELECT COALESCE(MAX(number), 0) AS max_num FROM invitations WHERE event_id = ?`
  )
    .bind(eventId)
    .first<{ max_num: number }>();

  const startNumber = Number(maxNumberRow?.max_num ?? 0) + 1;
  const maxSortOrder = existingTypes.results.reduce(
    (max, item) => Math.max(max, item.sort_order),
    -1
  );
  const typeId = crypto.randomUUID();
  const now = new Date().toISOString();

  await runBatchWithCollisionRetry(c.env.DB, async () => {
    const statements: D1PreparedStatement[] = [
      c.env.DB.prepare(
        `INSERT INTO invitation_types (id, event_id, kind, name, color, seating_hint, message, design_json, sort_order, created_at)
         VALUES (?, ?, 'custom', ?, ?, ?, NULL, '{}', ?, ?)`
      ).bind(
        typeId,
        eventId,
        normalizedName,
        normalizedColor,
        body.seatingHint ?? null,
        maxSortOrder + 1,
        now
      ),
    ];

    const invStatements = await buildInvitationInsertStatements(
      c.env.DB,
      eventId,
      startNumber,
      [{ typeId, count: body.count }],
      now
    );
    statements.push(...invStatements);

    statements.push(
      c.env.DB.prepare(
        `INSERT INTO admin_audit (id, event_id, action, detail, at)
         VALUES (?, ?, 'TYPE_CREATED', ?, ?)`
      ).bind(
        crypto.randomUUID(),
        eventId,
        JSON.stringify({ typeId, name: normalizedName, count: body.count }),
        now
      )
    );

    return statements;
  });

  const created = await getTypeForEventOrThrow(c.env.DB, eventId, typeId);
  return c.json({ type: mapTypeRow(created) }, 201);
});

typesRoutes.patch('/:typeId', async (c) => {
  const eventId = c.req.param('id')!;
  const typeId = c.req.param('typeId')!;
  const body = await parseJsonBody(c, UpdateTypeRequestSchema);

  const existing = await getTypeForEventOrThrow(c.env.DB, eventId, typeId);
  const siblingTypes = await c.env.DB.prepare(
    `SELECT id, name, color FROM invitation_types WHERE event_id = ? AND id != ?`
  )
    .bind(eventId, typeId)
    .all<{ id: string; name: string; color: string }>();

  const nextName = body.name !== undefined ? body.name.trim() : existing.name;
  if (body.name !== undefined) {
    for (const sibling of siblingTypes.results) {
      if (sibling.name.trim().toLowerCase() === nextName.toLowerCase()) {
        throw new ApiHttpError(
          409,
          'DUPLICATE_TYPE_NAME',
          `Type name "${nextName}" already exists`
        );
      }
    }
  }

  const nextColor = body.color !== undefined ? body.color.toUpperCase() : existing.color;
  if (body.color !== undefined) {
    const siblingColors = siblingTypes.results.map((s) => s.color);
    if (!isDistinct(nextColor, siblingColors, DELTA_E_THRESHOLD)) {
      throw new ApiHttpError(
        400,
        'COLOR_NOT_DISTINCT',
        `Color "${nextColor}" must be unique and have CIE76 delta-E >= ${DELTA_E_THRESHOLD} from existing types`
      );
    }
  }

  const nextSeatingHint = body.seatingHint !== undefined ? body.seatingHint : existing.seating_hint;
  const nextMessage = body.message !== undefined ? body.message : existing.message;
  const nextDesignJson =
    body.designJson !== undefined ? JSON.stringify(body.designJson) : existing.design_json;
  const now = new Date().toISOString();

  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE invitation_types
       SET name = ?, color = ?, seating_hint = ?, message = ?, design_json = ?
       WHERE id = ? AND event_id = ?`
    ).bind(nextName, nextColor, nextSeatingHint, nextMessage, nextDesignJson, typeId, eventId),
    c.env.DB.prepare(
      `INSERT INTO admin_audit (id, event_id, action, detail, at)
       VALUES (?, ?, 'TYPE_UPDATED', ?, ?)`
    ).bind(crypto.randomUUID(), eventId, JSON.stringify({ typeId, ...body }), now),
  ]);

  const updated = await getTypeForEventOrThrow(c.env.DB, eventId, typeId);
  return c.json({ type: mapTypeRow(updated) });
});

typesRoutes.delete('/:typeId', async (c) => {
  const eventId = c.req.param('id')!;
  const typeId = c.req.param('typeId')!;

  await getTypeForEventOrThrow(c.env.DB, eventId, typeId);

  const counts = await c.env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM invitation_types WHERE event_id = ?) AS type_count,
       (SELECT COUNT(*) FROM invitations WHERE event_id = ? AND type_id = ?) AS inv_count`
  )
    .bind(eventId, eventId, typeId)
    .first<{ type_count: number; inv_count: number }>();

  if (Number(counts?.type_count ?? 0) <= 1) {
    throw new ApiHttpError(409, 'LAST_TYPE', 'Cannot delete the last invitation type of an event');
  }

  if (Number(counts?.inv_count ?? 0) > 0) {
    throw new ApiHttpError(
      409,
      'TYPE_HAS_INVITATIONS',
      'Cannot delete an invitation type that already has invitations'
    );
  }

  const now = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM invitation_types WHERE id = ? AND event_id = ?`).bind(
      typeId,
      eventId
    ),
    c.env.DB.prepare(
      `INSERT INTO admin_audit (id, event_id, action, detail, at)
       VALUES (?, ?, 'TYPE_DELETED', ?, ?)`
    ).bind(crypto.randomUUID(), eventId, JSON.stringify({ typeId }), now),
  ]);

  return c.json({ deleted: true, typeId });
});

typesRoutes.put('/:typeId/design-asset', async (c) => {
  const eventId = c.req.param('id')!;
  const typeId = c.req.param('typeId')!;

  await getTypeForEventOrThrow(c.env.DB, eventId, typeId);

  const rawContentType = c.req.header('Content-Type') ?? '';
  const mime = rawContentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!isAllowedImageMime(mime)) {
    throw new ApiHttpError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'Design asset must be image/jpeg, image/png, or image/webp'
    );
  }

  const buffer = await c.req.arrayBuffer();
  if (buffer.byteLength === 0) {
    throw new ApiHttpError(400, 'EMPTY_ASSET', 'Design asset body cannot be empty');
  }
  if (buffer.byteLength > MAX_DESIGN_ASSET_BYTES) {
    throw new ApiHttpError(
      413,
      'ASSET_TOO_LARGE',
      `Design asset exceeds maximum size of ${MAX_DESIGN_ASSET_BYTES} bytes`
    );
  }

  const bytes = new Uint8Array(buffer);
  if (!verifyImageMagicBytes(mime, bytes)) {
    throw new ApiHttpError(
      400,
      'MIME_MISMATCH',
      `Uploaded file bytes do not match declared Content-Type "${mime}"`
    );
  }

  const now = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO design_assets (type_id, event_id, mime, data)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(type_id) DO UPDATE SET mime = excluded.mime, data = excluded.data`
    ).bind(typeId, eventId, mime, buffer),
    c.env.DB.prepare(
      `INSERT INTO admin_audit (id, event_id, action, detail, at)
       VALUES (?, ?, 'DESIGN_ASSET_UPLOADED', ?, ?)`
    ).bind(
      crypto.randomUUID(),
      eventId,
      JSON.stringify({ typeId, mime, byteSize: buffer.byteLength }),
      now
    ),
  ]);

  return c.json({ ok: true, typeId, mime, byteSize: buffer.byteLength });
});

typesRoutes.get('/:typeId/design-asset', async (c) => {
  const eventId = c.req.param('id')!;
  const typeId = c.req.param('typeId')!;

  const asset = await c.env.DB.prepare(
    `SELECT mime, data
     FROM design_assets
     WHERE type_id = ? AND event_id = ?`
  )
    .bind(typeId, eventId)
    .first<{ mime: string; data: ArrayBuffer | number[] }>();

  if (!asset) {
    throw new ApiHttpError(404, 'ASSET_NOT_FOUND', 'Design asset not found');
  }

  const body = asset.data instanceof ArrayBuffer ? asset.data : new Uint8Array(asset.data).buffer;

  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': asset.mime,
      'Cache-Control': 'private, max-age=3600',
    },
  });
});

import {
  ScannerManifestQuerySchema,
  ScannerSyncRequestSchema,
  type ScannerManifestResponse,
  type ScannerSyncResponse,
} from '@invite/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { ApiHttpError, parseJsonBody, parseQuery } from '../lib/errors.js';
import { enforceRateLimit, getClientIp } from '../lib/rateLimit.js';
import type { AppBindings } from '../types.js';

export const scannerRoutes = new Hono<AppBindings>();

const ManifestQueryWithLimitSchema = ScannerManifestQuerySchema.extend({
  limit: z.coerce.number().int().min(1).max(1000).default(500),
});

async function getCurrentScannerTypes(db: D1Database, eventId: string) {
  const rows = await db
    .prepare(
      `SELECT id, name, color, kind, seating_hint
       FROM invitation_types
       WHERE event_id = ?
       ORDER BY sort_order ASC, created_at ASC`
    )
    .bind(eventId)
    .all<{
      id: string;
      name: string;
      color: string;
      kind: 'regular' | 'vip' | 'custom';
      seating_hint: string | null;
    }>();

  return rows.results.map((t) => ({
    id: t.id,
    name: t.name,
    color: t.color,
    kind: t.kind,
    seatingHint: t.seating_hint,
  }));
}

scannerRoutes.get('/manifest', async (c) => {
  const scanner = c.get('scanner');
  const query = parseQuery(c, ManifestQueryWithLimitSchema);

  const eventRow = await c.env.DB.prepare(
    `SELECT id, title, seats_per_invitation, status
     FROM events
     WHERE id = ?`
  )
    .bind(scanner.eventId)
    .first<{
      id: string;
      title: string;
      seats_per_invitation: number;
      status: 'draft' | 'active' | 'archived';
    }>();

  if (!eventRow) {
    throw new ApiHttpError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }

  let cursorNum = 0;
  if (query.cursor !== undefined && query.cursor !== '') {
    const parsed = Number.parseInt(query.cursor, 10);
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new ApiHttpError(400, 'INVALID_CURSOR', 'Cursor must be a non-negative integer');
    }
    cursorNum = parsed;
  }

  const isFirstPage = cursorNum === 0;
  const types = isFirstPage ? await getCurrentScannerTypes(c.env.DB, scanner.eventId) : [];

  const invRows = await c.env.DB.prepare(
    `SELECT number, type_id, token_hash, manual_hash, used_at
     FROM invitations
     WHERE event_id = ? AND number > ?
     ORDER BY number ASC
     LIMIT ?`
  )
    .bind(scanner.eventId, cursorNum, query.limit + 1)
    .all<{
      number: number;
      type_id: string;
      token_hash: string;
      manual_hash: string;
      used_at: string | null;
    }>();

  const hasMore = invRows.results.length > query.limit;
  const pageRows = hasMore ? invRows.results.slice(0, query.limit) : invRows.results;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor = hasMore && lastRow ? String(lastRow.number) : null;

  const payload: ScannerManifestResponse = {
    event: {
      id: eventRow.id,
      title: eventRow.title,
      seatsPerInvitation: eventRow.seats_per_invitation,
      status: eventRow.status,
    },
    types,
    invitations: pageRows.map((row) => ({
      number: row.number,
      typeId: row.type_id,
      token_hash: row.token_hash,
      manual_hash: row.manual_hash,
      used_at: row.used_at,
    })),
    cursor: nextCursor,
  };

  return c.json(payload);
});

function clampScannedAt(scannedAtRaw: string, receivedAtIso: string): string {
  const parsedMs = Date.parse(scannedAtRaw);
  const receivedMs = Date.parse(receivedAtIso);
  if (Number.isNaN(parsedMs) || parsedMs > receivedMs) {
    return receivedAtIso;
  }
  return new Date(parsedMs).toISOString();
}

interface SyncInvitationRow {
  id: number;
  number: number;
  type_id: string;
  token_hash: string;
  manual_hash: string;
  status: 'unused' | 'used';
  used_at: string | null;
  used_by_scanner: string | null;
  scanner_name: string | null;
}

interface PendingScanEventInsert {
  id: string;
  tokenHash: string;
  result: 'VALID' | 'ALREADY_USED' | 'INVALID' | 'MANUAL_VALID';
  scannedAt: string;
}

interface PendingInvitationUpdate {
  id: number;
  usedAt: string;
  usedByScanner: string;
}

const SCAN_ID_CHUNK_SIZE = 90;
const HASH_LOOKUP_CHUNK_SIZE = 45;
const SCAN_INSERT_BATCH_SIZE = 12;
const INVITATION_UPDATE_BATCH_SIZE = 25;

scannerRoutes.post('/sync', async (c) => {
  const scanner = c.get('scanner');
  await enforceRateLimit(c.env.RL_SYNC, `sync:${scanner.id}:${getClientIp(c)}`);
  const body = await parseJsonBody(c, ScannerSyncRequestSchema);
  const sinceCursor = body.cursor ?? c.req.query('cursor') ?? null;
  const receivedAt = new Date().toISOString();

  const accepted: string[] = [];
  const duplicates: ScannerSyncResponse['duplicates'] = [];

  if (body.events.length > 0) {
    // 1. Bulk pre-fetch existing scan_event IDs for idempotency
    const existingScanIds = new Set<string>();
    const uniqueEventIds = Array.from(new Set(body.events.map((e) => e.id)));
    for (let i = 0; i < uniqueEventIds.length; i += SCAN_ID_CHUNK_SIZE) {
      const chunk = uniqueEventIds.slice(i, i + SCAN_ID_CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      const rows = await c.env.DB.prepare(
        `SELECT id FROM scan_events WHERE event_id = ? AND id IN (${placeholders})`
      )
        .bind(scanner.eventId, ...chunk)
        .all<{ id: string }>();
      for (const row of rows.results) {
        existingScanIds.add(row.id);
      }
    }

    // 2. Bulk pre-fetch matching invitations by token_hash or manual_hash
    const pendingEvents = body.events.filter((e) => !existingScanIds.has(e.id));
    const uniqueHashes = Array.from(new Set(pendingEvents.map((e) => e.token_hash)));
    const invByHash = new Map<string, SyncInvitationRow>();

    for (let i = 0; i < uniqueHashes.length; i += HASH_LOOKUP_CHUNK_SIZE) {
      const chunk = uniqueHashes.slice(i, i + HASH_LOOKUP_CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      const rows = await c.env.DB.prepare(
        `SELECT i.id, i.number, i.type_id, i.token_hash, i.manual_hash, i.status, i.used_at,
                i.used_by_scanner, s.name AS scanner_name
         FROM invitations i
         LEFT JOIN scanners s ON s.id = i.used_by_scanner
         WHERE i.event_id = ? AND (i.token_hash IN (${placeholders}) OR i.manual_hash IN (${placeholders}))`
      )
        .bind(scanner.eventId, ...chunk, ...chunk)
        .all<SyncInvitationRow>();

      for (const row of rows.results) {
        invByHash.set(row.token_hash, row);
        invByHash.set(row.manual_hash, row);
      }
    }

    // 3. Resolve events in memory and collect batched writes
    const scanInserts: PendingScanEventInsert[] = [];
    const invUpdates = new Map<number, PendingInvitationUpdate>();
    const seenInBatch = new Set<string>();

    for (const ev of body.events) {
      if (existingScanIds.has(ev.id) || seenInBatch.has(ev.id)) {
        accepted.push(ev.id);
        continue;
      }
      seenInBatch.add(ev.id);

      const effectiveScannedAt = clampScannedAt(ev.scanned_at, receivedAt);
      const inv = invByHash.get(ev.token_hash);

      if (!inv) {
        scanInserts.push({
          id: ev.id,
          tokenHash: ev.token_hash,
          result: 'INVALID',
          scannedAt: effectiveScannedAt,
        });
        accepted.push(ev.id);
        continue;
      }

      if (ev.result === 'INVALID' || ev.result === 'ALREADY_USED') {
        // Never transition an unused invitation to 'used' on a non-valid scan report
        scanInserts.push({
          id: ev.id,
          tokenHash: ev.token_hash,
          result: ev.result,
          scannedAt: effectiveScannedAt,
        });
        accepted.push(ev.id);
        continue;
      }

      const validResult = ev.result === 'MANUAL_VALID' ? 'MANUAL_VALID' : 'VALID';

      if (inv.status === 'unused' || inv.used_at === null) {
        inv.status = 'used';
        inv.used_at = effectiveScannedAt;
        inv.used_by_scanner = scanner.id;
        inv.scanner_name = scanner.name;
        invUpdates.set(inv.id, {
          id: inv.id,
          usedAt: effectiveScannedAt,
          usedByScanner: scanner.id,
        });
        scanInserts.push({
          id: ev.id,
          tokenHash: ev.token_hash,
          result: validResult,
          scannedAt: effectiveScannedAt,
        });
        accepted.push(ev.id);
        continue;
      }

      // Already used: earliest scan wins
      if (effectiveScannedAt < inv.used_at) {
        inv.used_at = effectiveScannedAt;
        inv.used_by_scanner = scanner.id;
        inv.scanner_name = scanner.name;
        invUpdates.set(inv.id, {
          id: inv.id,
          usedAt: effectiveScannedAt,
          usedByScanner: scanner.id,
        });
        scanInserts.push({
          id: ev.id,
          tokenHash: ev.token_hash,
          result: validResult,
          scannedAt: effectiveScannedAt,
        });
        accepted.push(ev.id);
        duplicates.push({
          number: inv.number,
          typeId: inv.type_id,
          firstScannedAt: effectiveScannedAt,
          firstScanner: scanner.name,
        });
      } else {
        scanInserts.push({
          id: ev.id,
          tokenHash: ev.token_hash,
          result: 'ALREADY_USED',
          scannedAt: effectiveScannedAt,
        });
        accepted.push(ev.id);
        duplicates.push({
          number: inv.number,
          typeId: inv.type_id,
          firstScannedAt: inv.used_at,
          firstScanner: inv.scanner_name ?? '__SERVER__',
        });
      }
    }

    // 4. Execute batched writes
    const writeStatements: D1PreparedStatement[] = [];
    const updateList = Array.from(invUpdates.values());
    for (let i = 0; i < updateList.length; i += INVITATION_UPDATE_BATCH_SIZE) {
      const chunk = updateList.slice(i, i + INVITATION_UPDATE_BATCH_SIZE);
      const caseClauses = chunk.map(() => 'WHEN ? THEN ?').join(' ');
      const idPlaceholders = chunk.map(() => '?').join(', ');
      const bindings: unknown[] = [];
      for (const u of chunk) {
        bindings.push(u.id, u.usedAt);
      }
      bindings.push(scanner.id, scanner.eventId);
      for (const u of chunk) {
        bindings.push(u.id);
      }
      writeStatements.push(
        c.env.DB.prepare(
          `UPDATE invitations
           SET status = 'used',
               used_at = CASE id ${caseClauses} ELSE used_at END,
               used_by_scanner = ?
           WHERE event_id = ? AND id IN (${idPlaceholders})`
        ).bind(...bindings)
      );
    }

    for (let i = 0; i < scanInserts.length; i += SCAN_INSERT_BATCH_SIZE) {
      const chunk = scanInserts.slice(i, i + SCAN_INSERT_BATCH_SIZE);
      const placeholders = chunk.map(() => `(?, ?, ?, ?, ?, ?, ?)`).join(', ');
      const bindings: unknown[] = [];
      for (const s of chunk) {
        bindings.push(
          s.id,
          scanner.eventId,
          scanner.id,
          s.tokenHash,
          s.result,
          s.scannedAt,
          receivedAt
        );
      }
      writeStatements.push(
        c.env.DB.prepare(
          `INSERT INTO scan_events (id, event_id, scanner_id, token_hash, result, scanned_at, received_at)
           VALUES ${placeholders}`
        ).bind(...bindings)
      );
    }

    if (writeStatements.length > 0) {
      await c.env.DB.batch(writeStatements);
    }
  }

  const deltaRows = sinceCursor
    ? await c.env.DB.prepare(
        `SELECT DISTINCT i.number, i.type_id, i.token_hash, i.manual_hash, i.used_at
         FROM invitations i
         WHERE i.event_id = ?
           AND (
             i.created_at > ?
             OR (i.updated_at IS NOT NULL AND i.updated_at > ?)
             OR (
               i.status = 'used'
               AND (i.used_by_scanner IS NULL OR i.used_by_scanner != ?)
               AND (
                 i.used_at > ?
                 OR EXISTS (
                   SELECT 1 FROM scan_events se
                   WHERE se.event_id = i.event_id
                     AND se.scanner_id != ?
                     AND (se.token_hash = i.token_hash OR se.token_hash = i.manual_hash)
                     AND se.received_at > ?
                 )
               )
             )
           )
         ORDER BY i.number ASC`
      )
        .bind(
          scanner.eventId,
          sinceCursor,
          sinceCursor,
          scanner.id,
          sinceCursor,
          scanner.id,
          sinceCursor
        )
        .all<{
          number: number;
          type_id: string;
          token_hash: string;
          manual_hash: string;
          used_at: string | null;
        }>()
    : await c.env.DB.prepare(
        `SELECT i.number, i.type_id, i.token_hash, i.manual_hash, i.used_at
         FROM invitations i
         WHERE i.event_id = ?
           AND i.status = 'used'
           AND (i.used_by_scanner IS NULL OR i.used_by_scanner != ?)
         ORDER BY i.number ASC`
      )
        .bind(scanner.eventId, scanner.id)
        .all<{
          number: number;
          type_id: string;
          token_hash: string;
          manual_hash: string;
          used_at: string | null;
        }>();

  const types = await getCurrentScannerTypes(c.env.DB, scanner.eventId);

  const response: ScannerSyncResponse = {
    accepted,
    duplicates,
    delta: deltaRows.results.map((row) => ({
      number: row.number,
      typeId: row.type_id,
      token_hash: row.token_hash,
      manual_hash: row.manual_hash,
      used_at: row.used_at,
    })),
    types,
    cursor: receivedAt,
  };

  return c.json(response);
});

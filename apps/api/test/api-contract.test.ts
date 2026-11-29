import { applyD1Migrations, env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  DEFAULT_TYPE_COLORS,
  EventDetailResponseSchema,
  MAX_DESIGN_ASSET_BYTES,
  PALETTE_COLORS,
  ScannerManifestResponseSchema,
  ScannerSyncResponseSchema,
  sha256Hex,
} from '@invite/shared';

const ADMIN_HEADERS = {
  Authorization: 'Bearer test-admin-secret',
  'Content-Type': 'application/json',
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function apiJson<T = any>(path: string, init: RequestInit = {}) {
  const response = await SELF.fetch(`http://localhost${path}`, init);
  const body = (await response.json()) as T;
  return { response, body };
}

describe('invite-api full contract', () => {
  beforeAll(async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  });

  it('enforces CORS restricted to DASHBOARD_ORIGIN', async () => {
    const allowed = await SELF.fetch('http://localhost/api/health', {
      headers: { Origin: 'http://localhost:5173' },
    });
    expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');

    const disallowed = await SELF.fetch('http://localhost/api/health', {
      headers: { Origin: 'https://evil.example' },
    });
    expect(disallowed.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('enforces admin auth, scanner auth, revocation, and cross-event isolation', async () => {
    const noAuth = await apiJson('/api/events');
    expect(noAuth.response.status).toBe(401);
    expect(ApiErrorSchema.safeParse(noAuth.body).success).toBe(true);

    const wrongAuth = await apiJson('/api/events', {
      headers: { Authorization: 'Bearer wrong-secret' },
    });
    expect(wrongAuth.response.status).toBe(401);

    // Create Event A and Event B
    const evA = await apiJson('/api/events', {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        title: 'Event A',
        message: 'Msg A',
        seatsPerInvitation: 1,
        types: [{ kind: 'regular', name: 'Regular', color: DEFAULT_TYPE_COLORS.regular, count: 2 }],
      }),
    });
    expect(evA.response.status).toBe(201);
    const eventAId = evA.body.event.id as string;
    const typeAId = evA.body.types[0].id as string;

    const evB = await apiJson('/api/events', {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        title: 'Event B',
        message: 'Msg B',
        seatsPerInvitation: 1,
        types: [{ kind: 'regular', name: 'Regular', color: DEFAULT_TYPE_COLORS.regular, count: 2 }],
      }),
    });
    expect(evB.response.status).toBe(201);
    const eventBId = evB.body.event.id as string;
    const typeBId = evB.body.types[0].id as string;

    // Cross-event typeId rejected everywhere
    const patchCross = await apiJson(`/api/events/${eventAId}/types/${typeBId}`, {
      method: 'PATCH',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ name: 'Hacked' }),
    });
    expect(patchCross.response.status).toBe(404);

    const delCross = await apiJson(`/api/events/${eventAId}/types/${typeBId}`, {
      method: 'DELETE',
      headers: ADMIN_HEADERS,
    });
    expect(delCross.response.status).toBe(404);

    const appendCross = await apiJson(`/api/events/${eventAId}/invitations`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ typeId: typeBId, count: 1 }),
    });
    expect(appendCross.response.status).toBe(404);

    const listCross = await apiJson(`/api/events/${eventAId}/invitations?typeId=${typeBId}`, {
      headers: ADMIN_HEADERS,
    });
    expect(listCross.response.status).toBe(404);

    const assetCross = await SELF.fetch(
      `http://localhost/api/events/${eventAId}/types/${typeBId}/design-asset`,
      { headers: ADMIN_HEADERS }
    );
    expect(assetCross.status).toBe(404);

    // Create scanner for Event A
    const createSc = await apiJson(`/api/events/${eventAId}/scanners`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ name: 'Gate A1' }),
    });
    expect(createSc.response.status).toBe(201);
    const scannerKey = createSc.body.key as string;
    const scannerId = createSc.body.scanner.id as string;
    expect(scannerKey).toHaveLength(43);

    // Scanner sees Event A only
    const manifestA = await apiJson('/api/scanner/manifest', {
      headers: { Authorization: `Bearer ${scannerKey}` },
    });
    expect(manifestA.response.status).toBe(200);
    expect(manifestA.body.event.id).toBe(eventAId);
    expect(manifestA.body.types[0].id).toBe(typeAId);
    expect(manifestA.body.event.id).not.toBe(eventBId);

    // Revoke scanner -> 401
    const revokeRes = await apiJson(`/api/events/${eventAId}/scanners/${scannerId}`, {
      method: 'DELETE',
      headers: ADMIN_HEADERS,
    });
    expect(revokeRes.response.status).toBe(200);
    expect(revokeRes.body.scanner.revokedAt).toBeTruthy();

    const afterRevoke = await apiJson('/api/scanner/manifest', {
      headers: { Authorization: `Bearer ${scannerKey}` },
    });
    expect(afterRevoke.response.status).toBe(401);
  });

  it('creates an 800-invitation event atomically with exact counts, continuous numbers, and paginated manifest', async () => {
    const beforeEvents = await apiJson('/api/events', { headers: ADMIN_HEADERS });
    const initialEventCount = (beforeEvents.body.events as unknown[]).length;

    // Validation failure leaves nothing behind
    const invalidCreate = await apiJson('/api/events', {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        title: 'Broken Event',
        message: 'Hi',
        seatsPerInvitation: 1,
        types: [
          { kind: 'vip', name: 'VIP 1', color: DEFAULT_TYPE_COLORS.vip, count: 5 },
          { kind: 'vip', name: 'VIP 2', color: PALETTE_COLORS[0]!, count: 5 },
        ],
      }),
    });
    expect(invalidCreate.response.status).toBe(400);

    const afterInvalidEvents = await apiJson('/api/events', { headers: ADMIN_HEADERS });
    expect((afterInvalidEvents.body.events as unknown[]).length).toBe(initialEventCount);

    // Create 800 invitations across 3 types (400 initial + 400 appended within free-tier batch cap)
    const created = await apiJson('/api/events', {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        title: 'Graduation 800',
        message: 'Welcome all',
        seatsPerInvitation: 2,
        types: [
          { kind: 'regular', name: 'Regular', color: DEFAULT_TYPE_COLORS.regular, count: 250 },
          {
            kind: 'vip',
            name: 'VIP',
            color: DEFAULT_TYPE_COLORS.vip,
            seatingHint: 'Front rows',
            count: 100,
          },
          {
            kind: 'custom',
            name: 'Press',
            color: PALETTE_COLORS[0]!,
            seatingHint: 'Balcony',
            count: 50,
          },
        ],
      }),
    });
    expect(created.response.status).toBe(201);
    const eventId = created.body.event.id as string;
    const regularTypeId = (created.body.types as Array<{ id: string; name: string }>).find(
      (t) => t.name === 'Regular'
    )!.id;

    const appendRes = await apiJson(`/api/events/${eventId}/invitations`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ typeId: regularTypeId, count: 400 }),
    });
    expect(appendRes.response.status).toBe(201);

    const detail800 = await apiJson(`/api/events/${eventId}`, { headers: ADMIN_HEADERS });
    expect(detail800.response.status).toBe(200);
    expect(EventDetailResponseSchema.safeParse(detail800.body).success).toBe(true);
    expect(detail800.body.stats).toEqual({ total: 800, used: 0, unused: 800 });

    const typeCounts = new Map<string, number>();
    for (const t of detail800.body.types as Array<{ name: string; totalCount: number }>) {
      typeCounts.set(t.name, t.totalCount);
    }
    expect(typeCounts.get('Regular')).toBe(650);
    expect(typeCounts.get('VIP')).toBe(100);
    expect(typeCounts.get('Press')).toBe(50);

    // Create scanner & paginate manifest in chunks of 250
    const scRes = await apiJson(`/api/events/${eventId}/scanners`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ name: 'Main Gate' }),
    });
    const scannerKey = scRes.body.key as string;

    const seenNumbers = new Set<number>();
    const seenTokenHashes = new Set<string>();
    let cursor: string | null = null;
    let page = 0;

    do {
      const url = cursor
        ? `/api/scanner/manifest?limit=250&cursor=${cursor}`
        : '/api/scanner/manifest?limit=250';
      const pageRes = await apiJson(url, {
        headers: { Authorization: `Bearer ${scannerKey}` },
      });
      expect(pageRes.response.status).toBe(200);
      expect(ScannerManifestResponseSchema.safeParse(pageRes.body).success).toBe(true);
      expect(pageRes.body.types).toHaveLength(page === 0 ? 3 : 0);

      for (const inv of pageRes.body.invitations as Array<{
        number: number;
        token_hash: string;
        typeId: string;
      }>) {
        seenNumbers.add(inv.number);
        seenTokenHashes.add(inv.token_hash);
      }
      cursor = pageRes.body.cursor as string | null;
      page += 1;
    } while (cursor !== null);

    expect(seenNumbers.size).toBe(800);
    expect(seenTokenHashes.size).toBe(800);
    expect(Math.min(...seenNumbers)).toBe(1);
    expect(Math.max(...seenNumbers)).toBe(800);

    // Export CSV without and with tokens
    const csvNoTokens = await SELF.fetch(`http://localhost/api/events/${eventId}/export.csv`, {
      headers: ADMIN_HEADERS,
    });
    expect(csvNoTokens.status).toBe(200);
    const csvText1 = await csvNoTokens.text();
    const header1 = csvText1.split('\r\n')[0];
    expect(header1).not.toContain('token');
    expect(csvText1.split('\r\n')).toHaveLength(801);

    const csvWithTokens = await SELF.fetch(
      `http://localhost/api/events/${eventId}/export.csv?includeTokens=true`,
      { headers: ADMIN_HEADERS }
    );
    const csvText2 = await csvWithTokens.text();
    expect(csvText2.split('\r\n')[0]).toContain('token');
  });

  it('enforces invitation type rules, design asset magic bytes, and deletion rules', async () => {
    const created = await apiJson('/api/events', {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        title: 'Type Rules Event',
        message: 'Welcome',
        seatsPerInvitation: 1,
        types: [
          { kind: 'regular', name: 'Regular', color: DEFAULT_TYPE_COLORS.regular, count: 2 },
          { kind: 'vip', name: 'VIP', color: DEFAULT_TYPE_COLORS.vip, count: 1 },
        ],
      }),
    });
    const eventId = created.body.event.id as string;
    const regularId = created.body.types[0].id as string;

    // Duplicate name (case-insensitive)
    const dupName = await apiJson(`/api/events/${eventId}/types`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        kind: 'custom',
        name: 'regular',
        color: PALETTE_COLORS[0]!,
        count: 0,
      }),
    });
    expect(dupName.response.status).toBe(409);

    // Too-close color (deltaE < 30)
    const closeColor = await apiJson(`/api/events/${eventId}/types`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        kind: 'custom',
        name: 'CloseBlue',
        color: '#1E40AF',
        count: 0,
      }),
    });
    expect(closeColor.response.status).toBe(400);

    // Deleting a type with invitations fails
    const delNonEmpty = await apiJson(`/api/events/${eventId}/types/${regularId}`, {
      method: 'DELETE',
      headers: ADMIN_HEADERS,
    });
    expect(delNonEmpty.response.status).toBe(409);

    // Add 6 more custom types (total 8), then 9th fails
    for (let i = 0; i < 6; i += 1) {
      const addRes = await apiJson(`/api/events/${eventId}/types`, {
        method: 'POST',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({
          kind: 'custom',
          name: `Custom ${i + 1}`,
          color: PALETTE_COLORS[i]!,
          count: 0,
        }),
      });
      expect(addRes.response.status).toBe(201);
    }

    const ninthRes = await apiJson(`/api/events/${eventId}/types`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        kind: 'custom',
        name: 'Ninth',
        color: PALETTE_COLORS[6]!,
        count: 0,
      }),
    });
    expect(ninthRes.response.status).toBe(400);

    // Delete one empty custom type succeeds
    const detailAfter = await apiJson(`/api/events/${eventId}`, { headers: ADMIN_HEADERS });
    const emptyCustom = (detailAfter.body.types as Array<{ id: string; totalCount: number }>).find(
      (t) => t.totalCount === 0
    )!;
    const delEmpty = await apiJson(`/api/events/${eventId}/types/${emptyCustom.id}`, {
      method: 'DELETE',
      headers: ADMIN_HEADERS,
    });
    expect(delEmpty.response.status).toBe(200);

    // Design asset: valid PNG passes, fake PNG rejected, >1.5MB rejected
    const validPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const putPng = await SELF.fetch(
      `http://localhost/api/events/${eventId}/types/${regularId}/design-asset`,
      {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer test-admin-secret',
          'Content-Type': 'image/png',
        },
        body: validPng,
      }
    );
    expect(putPng.status).toBe(200);

    const getPng = await SELF.fetch(
      `http://localhost/api/events/${eventId}/types/${regularId}/design-asset`,
      { headers: { Authorization: 'Bearer test-admin-secret' } }
    );
    expect(getPng.status).toBe(200);
    expect(getPng.headers.get('Content-Type')).toBe('image/png');
    expect(new Uint8Array(await getPng.arrayBuffer())).toEqual(validPng);

    const fakeJpeg = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const putFake = await SELF.fetch(
      `http://localhost/api/events/${eventId}/types/${regularId}/design-asset`,
      {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer test-admin-secret',
          'Content-Type': 'image/jpeg',
        },
        body: fakeJpeg,
      }
    );
    expect(putFake.status).toBe(400);

    const tooLarge = new Uint8Array(MAX_DESIGN_ASSET_BYTES + 1);
    tooLarge.set([0xff, 0xd8, 0xff], 0);
    const putLarge = await SELF.fetch(
      `http://localhost/api/events/${eventId}/types/${regularId}/design-asset`,
      {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer test-admin-secret',
          'Content-Type': 'image/jpeg',
        },
        body: tooLarge,
      }
    );
    expect(putLarge.status).toBe(413);
  });

  it('handles sync idempotency, unknown tokens, offline race (earliest wins), delta, and type updates', async () => {
    const created = await apiJson('/api/events', {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        title: 'Sync Race Event',
        message: 'Welcome',
        seatsPerInvitation: 1,
        types: [
          {
            kind: 'vip',
            name: 'VIP',
            color: DEFAULT_TYPE_COLORS.vip,
            seatingHint: 'Front',
            count: 3,
          },
        ],
      }),
    });
    const eventId = created.body.event.id as string;
    const vipTypeId = created.body.types[0].id as string;

    const invList = await apiJson(`/api/events/${eventId}/invitations`, {
      headers: ADMIN_HEADERS,
    });
    const inv1 = invList.body.invitations[0] as { number: number; tokenHash: string };
    const inv2 = invList.body.invitations[1] as { number: number; tokenHash: string };
    const inv3 = invList.body.invitations[2] as { number: number; tokenHash: string };

    const sc1Res = await apiJson(`/api/events/${eventId}/scanners`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ name: 'Scanner A' }),
    });
    const sc2Res = await apiJson(`/api/events/${eventId}/scanners`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ name: 'Scanner B' }),
    });
    const keyA = sc1Res.body.key as string;
    const keyB = sc2Res.body.key as string;

    // Scanner B (later scan: 10:05) syncs first, plus an unknown token & future timestamp
    const scanBId = crypto.randomUUID();
    const unknownId = crypto.randomUUID();
    const unknownHash = await sha256Hex('not-a-real-token');
    const futureTs = new Date(Date.now() + 60 * 60 * 1000).toISOString();

    const syncB = await apiJson('/api/scanner/sync', {
      method: 'POST',
      headers: { Authorization: `Bearer ${keyB}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'dev-b',
        events: [
          {
            id: scanBId,
            token_hash: inv1.tokenHash,
            result: 'VALID',
            scanned_at: '2026-11-29T10:05:00.000Z',
          },
          {
            id: unknownId,
            token_hash: unknownHash,
            result: 'VALID',
            scanned_at: futureTs,
          },
        ],
      }),
    });
    expect(syncB.response.status).toBe(200);
    expect(ScannerSyncResponseSchema.safeParse(syncB.body).success).toBe(true);
    expect(syncB.body.accepted).toEqual([scanBId, unknownId]);
    expect(syncB.body.duplicates).toEqual([]);

    // Verify future scanned_at was clamped <= received_at
    const unknownRow = await env.DB.prepare(
      `SELECT result, scanned_at, received_at FROM scan_events WHERE id = ?`
    )
      .bind(unknownId)
      .first<{ result: string; scanned_at: string; received_at: string }>();
    expect(unknownRow?.result).toBe('INVALID');
    expect(unknownRow!.scanned_at <= unknownRow!.received_at).toBe(true);

    // Idempotency: re-sending scanBId is accepted with no duplicate reported
    const syncBRetry = await apiJson('/api/scanner/sync', {
      method: 'POST',
      headers: { Authorization: `Bearer ${keyB}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'dev-b',
        cursor: syncB.body.cursor,
        events: [
          {
            id: scanBId,
            token_hash: inv1.tokenHash,
            result: 'VALID',
            scanned_at: '2026-11-29T10:05:00.000Z',
          },
        ],
      }),
    });
    expect(syncBRetry.body.accepted).toEqual([scanBId]);
    expect(syncBRetry.body.duplicates).toEqual([]);

    // Scanner A (earlier scan: 10:00) syncs for inv1 AND valid scan for inv2
    const scanA1Id = crypto.randomUUID();
    const scanA2Id = crypto.randomUUID();
    const syncA = await apiJson('/api/scanner/sync', {
      method: 'POST',
      headers: { Authorization: `Bearer ${keyA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'dev-a',
        events: [
          {
            id: scanA1Id,
            token_hash: inv1.tokenHash,
            result: 'VALID',
            scanned_at: '2026-11-29T10:00:00.000Z',
          },
          {
            id: scanA2Id,
            token_hash: inv2.tokenHash,
            result: 'VALID',
            scanned_at: '2026-11-29T10:02:00.000Z',
          },
        ],
      }),
    });
    expect(syncA.response.status).toBe(200);
    expect(syncA.body.accepted).toEqual([scanA1Id, scanA2Id]);
    expect(syncA.body.duplicates).toEqual([
      {
        number: inv1.number,
        typeId: vipTypeId,
        firstScannedAt: '2026-11-29T10:00:00.000Z',
        firstScanner: 'Scanner A',
      },
    ]);

    // Rename VIP type -> Scanner B receives updated type and delta for inv2
    const renameRes = await apiJson(`/api/events/${eventId}/types/${vipTypeId}`, {
      method: 'PATCH',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ name: 'VVIP', seatingHint: 'Stage Front' }),
    });
    expect(renameRes.response.status).toBe(200);

    const syncBAfter = await apiJson('/api/scanner/sync', {
      method: 'POST',
      headers: { Authorization: `Bearer ${keyB}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'dev-b',
        cursor: syncB.body.cursor,
        events: [],
      }),
    });
    expect(syncBAfter.response.status).toBe(200);
    expect(syncBAfter.body.types[0]).toMatchObject({
      id: vipTypeId,
      name: 'VVIP',
      seatingHint: 'Stage Front',
    });
    expect(syncBAfter.body.delta.map((d: { number: number }) => d.number)).toContain(inv2.number);

    // Syncing INVALID/ALREADY_USED for an unused invitation (inv3) must NOT mark it used
    const bogusId = crypto.randomUUID();
    const syncBogus = await apiJson('/api/scanner/sync', {
      method: 'POST',
      headers: { Authorization: `Bearer ${keyB}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'dev-b',
        cursor: syncBAfter.body.cursor,
        events: [
          {
            id: bogusId,
            token_hash: inv3.tokenHash,
            result: 'INVALID',
            scanned_at: new Date().toISOString(),
          },
        ],
      }),
    });
    expect(syncBogus.response.status).toBe(200);
    const inv3Row = await env.DB.prepare(
      `SELECT status, used_at FROM invitations WHERE event_id = ? AND number = ?`
    )
      .bind(eventId, inv3.number)
      .first<{ status: string; used_at: string | null }>();
    expect(inv3Row).toEqual({ status: 'unused', used_at: null });

    // Admin resets inv2 back to unused -> Scanner B receives inv2 with used_at: null in delta
    const resetRes = await apiJson(`/api/events/${eventId}/invitations/${inv2.number}`, {
      method: 'PATCH',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ status: 'unused' }),
    });
    expect(resetRes.response.status).toBe(200);

    const syncAfterReset = await apiJson('/api/scanner/sync', {
      method: 'POST',
      headers: { Authorization: `Bearer ${keyB}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: 'dev-b',
        cursor: syncBogus.body.cursor,
        events: [],
      }),
    });
    expect(syncAfterReset.response.status).toBe(200);
    const resetDelta = (
      syncAfterReset.body.delta as Array<{ number: number; used_at: string | null }>
    ).find((d) => d.number === inv2.number);
    expect(resetDelta).toBeDefined();
    expect(resetDelta?.used_at).toBeNull();

    // Purge requires confirm: true
    const badPurge = await apiJson(`/api/events/${eventId}/purge`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({}),
    });
    expect(badPurge.response.status).toBe(400);

    const goodPurge = await apiJson(`/api/events/${eventId}/purge`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ confirm: true }),
    });
    expect(goodPurge.response.status).toBe(200);
    expect(goodPurge.body.purgedInvitations).toBe(3);
    expect(goodPurge.body.purgedScanEvents).toBeGreaterThanOrEqual(4);
  });

  it('delivers newly appended invitations and new custom types in POST /api/scanner/sync delta', async () => {
    const created = await apiJson('/api/events', {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        title: 'Delta Append Event',
        message: 'Welcome',
        seatsPerInvitation: 1,
        types: [{ kind: 'regular', name: 'Regular', color: DEFAULT_TYPE_COLORS.regular, count: 1 }],
      }),
    });
    expect(created.response.status).toBe(201);
    const eventId = created.body.event.id as string;
    const regularTypeId = (created.body.types as Array<{ id: string }>)[0]!.id;

    const scRes = await apiJson(`/api/events/${eventId}/scanners`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ name: 'Gate 1' }),
    });
    const scannerKey = scRes.body.key as string;

    const firstSync = await apiJson('/api/scanner/sync', {
      method: 'POST',
      headers: { Authorization: `Bearer ${scannerKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: 'dev-1', events: [] }),
    });
    expect(firstSync.response.status).toBe(200);
    const cursor = firstSync.body.cursor as string;

    // Ensure created_at of appended invitations is strictly > cursor
    await new Promise((resolve) => setTimeout(resolve, 15));

    const appendRes = await apiJson(`/api/events/${eventId}/invitations`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ typeId: regularTypeId, count: 2 }),
    });
    expect(appendRes.response.status).toBe(201);

    const newTypeRes = await apiJson(`/api/events/${eventId}/types`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        kind: 'custom',
        name: 'Media',
        color: PALETTE_COLORS[0],
        count: 1,
      }),
    });
    expect(newTypeRes.response.status).toBe(201);

    const secondSync = await apiJson('/api/scanner/sync', {
      method: 'POST',
      headers: { Authorization: `Bearer ${scannerKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: 'dev-1', cursor, events: [] }),
    });
    expect(secondSync.response.status).toBe(200);
    const deltaNumbers = (secondSync.body.delta as Array<{ number: number }>).map((d) => d.number);
    expect(deltaNumbers).toEqual([2, 3, 4]);
    const syncedTypeNames = (secondSync.body.types as Array<{ name: string }>).map((t) => t.name);
    expect(syncedTypeNames).toEqual(['Regular', 'Media']);
  });
});

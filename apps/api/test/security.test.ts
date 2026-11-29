import { applyD1Migrations, env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_TYPE_COLORS, sha256Hex } from '@invite/shared';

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

describe('security hardening & negative tests', () => {
  beforeAll(async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  });

  it('sets strict security headers on API responses and sanitizes errors', async () => {
    const res = await SELF.fetch('http://localhost/api/health');
    expect(res.headers.get('Content-Security-Policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'"
    );
    expect(res.headers.get('Strict-Transport-Security')).toBe(
      'max-age=31536000; includeSubDomains'
    );
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');

    const notFound = await apiJson('/api/nonexistent');
    expect(notFound.response.status).toBe(404);
    expect(JSON.stringify(notFound.body)).not.toContain('at ');
  });

  it('rejects unknown fields via strict Zod and enforces JSON body size cap', async () => {
    const unknownField = await apiJson('/api/events', {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        title: 'Strict Event',
        message: 'Welcome',
        seatsPerInvitation: 1,
        extraEvilField: 'injected',
        types: [
          {
            kind: 'regular',
            name: 'Regular',
            color: DEFAULT_TYPE_COLORS.regular,
            count: 1,
          },
        ],
      }),
    });
    expect(unknownField.response.status).toBe(400);
    expect(unknownField.body.error.code).toBe('VALIDATION_ERROR');

    const oversizedBody = JSON.stringify({
      title: 'Big',
      message: 'A'.repeat(530_000),
      seatsPerInvitation: 1,
      types: [
        {
          kind: 'regular',
          name: 'Regular',
          color: DEFAULT_TYPE_COLORS.regular,
          count: 1,
        },
      ],
    });
    const tooLarge = await apiJson('/api/events', {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: oversizedBody,
    });
    expect(tooLarge.response.status).toBe(413);
    expect(tooLarge.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('prevents CSV formula injection in type names and labels', async () => {
    const created = await apiJson('/api/events', {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        title: 'CSV Test',
        message: 'Hi',
        seatsPerInvitation: 1,
        types: [
          {
            kind: 'custom',
            name: '=CMD("calc")',
            color: DEFAULT_TYPE_COLORS.regular,
            count: 2,
          },
        ],
      }),
    });
    expect(created.response.status).toBe(201);
    const eventId = created.body.event.id as string;

    const patched = await apiJson(`/api/events/${eventId}/invitations/1`, {
      method: 'PATCH',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ label: '+SUM(1,2)' }),
    });
    expect(patched.response.status).toBe(200);

    const patched2 = await apiJson(`/api/events/${eventId}/invitations/2`, {
      method: 'PATCH',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ label: '@HYPERLINK("http://evil")' }),
    });
    expect(patched2.response.status).toBe(200);

    const csvRes = await SELF.fetch(`http://localhost/api/events/${eventId}/export.csv`, {
      headers: { Authorization: 'Bearer test-admin-secret' },
    });
    expect(csvRes.status).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain(`"'=CMD(""calc"")"`);
    expect(csvText).toContain(`"'+SUM(1,2)"`);
    expect(csvText).toContain(`"'@HYPERLINK(""http://evil"")"`);
  });

  it('blocks cross-event IDOR on types, invitations, scanners, and scanner sync', async () => {
    const eventARes = await apiJson('/api/events', {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        title: 'Event A',
        message: 'A',
        seatsPerInvitation: 1,
        types: [{ kind: 'regular', name: 'Regular', color: DEFAULT_TYPE_COLORS.regular, count: 1 }],
      }),
    });
    const eventBRes = await apiJson('/api/events', {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        title: 'Event B',
        message: 'B',
        seatsPerInvitation: 1,
        types: [{ kind: 'vip', name: 'VIP', color: DEFAULT_TYPE_COLORS.vip, count: 1 }],
      }),
    });

    const eventAId = eventARes.body.event.id as string;
    const typeAId = eventARes.body.types[0].id as string;
    const eventBId = eventBRes.body.event.id as string;
    const typeBId = eventBRes.body.types[0].id as string;

    // Cross-event typeId on append invitations
    const idorAppend = await apiJson(`/api/events/${eventAId}/invitations`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ typeId: typeBId, count: 1 }),
    });
    expect(idorAppend.response.status).toBe(404);

    // Cross-event typeId on PATCH/DELETE/design-asset
    const idorPatchType = await apiJson(`/api/events/${eventAId}/types/${typeBId}`, {
      method: 'PATCH',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ name: 'Hijacked' }),
    });
    expect(idorPatchType.response.status).toBe(404);

    const idorDeleteType = await apiJson(`/api/events/${eventAId}/types/${typeBId}`, {
      method: 'DELETE',
      headers: ADMIN_HEADERS,
    });
    expect(idorDeleteType.response.status).toBe(404);

    const idorGetAsset = await SELF.fetch(
      `http://localhost/api/events/${eventAId}/types/${typeBId}/design-asset`,
      { headers: { Authorization: 'Bearer test-admin-secret' } }
    );
    expect(idorGetAsset.status).toBe(404);

    // Cross-event scannerId on revoke
    const scannerB = await apiJson(`/api/events/${eventBId}/scanners`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ name: 'Gate B' }),
    });
    const scannerBId = scannerB.body.scanner.id as string;
    const scannerBKey = scannerB.body.key as string;

    const idorRevoke = await apiJson(`/api/events/${eventAId}/scanners/${scannerBId}`, {
      method: 'DELETE',
      headers: ADMIN_HEADERS,
    });
    expect(idorRevoke.response.status).toBe(404);

    // Scanner B cannot mark Event A's invitation as used via sync
    const invAList = await apiJson(`/api/events/${eventAId}/invitations`, {
      headers: { Authorization: 'Bearer test-admin-secret' },
    });
    const invATokenHash = invAList.body.invitations[0].tokenHash as string;

    const syncAttempt = await apiJson('/api/scanner/sync', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${scannerBKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        deviceId: 'rogue-device',
        events: [
          {
            id: crypto.randomUUID(),
            token_hash: invATokenHash,
            result: 'VALID',
            scanned_at: new Date().toISOString(),
          },
        ],
      }),
    });
    expect(syncAttempt.response.status).toBe(200);
    expect(syncAttempt.body.delta).toEqual([]);

    const invAAfter = await apiJson(`/api/events/${eventAId}/invitations`, {
      headers: { Authorization: 'Bearer test-admin-secret' },
    });
    expect(invAAfter.body.invitations[0].status).toBe('unused');
    expect(typeAId).toBeTruthy();
  });

  it('purge deletes invitations, scan_events, AND design_assets', async () => {
    const created = await apiJson('/api/events', {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        title: 'Purge Test',
        message: 'Bye',
        seatsPerInvitation: 1,
        types: [{ kind: 'regular', name: 'Regular', color: DEFAULT_TYPE_COLORS.regular, count: 2 }],
      }),
    });
    const eventId = created.body.event.id as string;
    const typeId = created.body.types[0].id as string;

    // Upload a valid minimal PNG design asset
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const putAsset = await SELF.fetch(
      `http://localhost/api/events/${eventId}/types/${typeId}/design-asset`,
      {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer test-admin-secret',
          'Content-Type': 'image/png',
        },
        body: pngBytes,
      }
    );
    expect(putAsset.status).toBe(200);

    // Record a scan event via scanner sync
    const sc = await apiJson(`/api/events/${eventId}/scanners`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ name: 'Gate 1' }),
    });
    await apiJson('/api/scanner/sync', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sc.body.key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        deviceId: 'dev-1',
        events: [
          {
            id: crypto.randomUUID(),
            token_hash: await sha256Hex('nonexistent-token-1234'),
            result: 'INVALID',
            scanned_at: new Date().toISOString(),
          },
        ],
      }),
    });

    const purgeRes = await apiJson(`/api/events/${eventId}/purge`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ confirm: true }),
    });
    expect(purgeRes.response.status).toBe(200);
    expect(purgeRes.body.purgedInvitations).toBe(2);
    expect(purgeRes.body.purgedScanEvents).toBe(1);

    // Verify design_asset was deleted
    const getAssetAfter = await SELF.fetch(
      `http://localhost/api/events/${eventId}/types/${typeId}/design-asset`,
      { headers: { Authorization: 'Bearer test-admin-secret' } }
    );
    expect(getAssetAfter.status).toBe(404);

    // Verify event is archived and its scanner is revoked (401 on /sync)
    const detailAfter = await apiJson(`/api/events/${eventId}`, {
      headers: { Authorization: 'Bearer test-admin-secret' },
    });
    expect(detailAfter.response.status).toBe(200);
    expect(detailAfter.body.event.status).toBe('archived');

    const syncAfterPurge = await apiJson('/api/scanner/sync', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sc.body.key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ deviceId: 'dev-1', events: [] }),
    });
    expect(syncAfterPurge.response.status).toBe(401);
  });

  it('rejects unknown nested fields in DesignJsonSchema', async () => {
    const created = await apiJson('/api/events', {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        title: 'Strict DesignJson',
        message: 'Hi',
        seatsPerInvitation: 1,
        types: [{ kind: 'regular', name: 'Regular', color: DEFAULT_TYPE_COLORS.regular, count: 1 }],
      }),
    });
    const eventId = created.body.event.id as string;
    const typeId = created.body.types[0].id as string;

    const badPatch = await apiJson(`/api/events/${eventId}/types/${typeId}`, {
      method: 'PATCH',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        designJson: {
          qr: { x: 0.1, y: 0.1, size: 0.2, unexpected: 'evil' },
        },
      }),
    });
    expect(badPatch.response.status).toBe(400);
    expect(badPatch.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rate limits failed admin auth attempts with 429', async () => {
    const ip = '198.51.100.77';
    let lastStatus = 0;
    for (let i = 0; i < 12; i += 1) {
      const res = await SELF.fetch('http://localhost/api/events', {
        headers: {
          Authorization: 'Bearer wrong-secret',
          'CF-Connecting-IP': ip,
        },
      });
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });

  it('rate limits failed scanner auth attempts and /scanner/sync with 429', async () => {
    const authIp = '198.51.100.88';
    let lastAuthStatus = 0;
    for (let i = 0; i < 12; i += 1) {
      const res = await SELF.fetch('http://localhost/api/scanner/manifest', {
        headers: {
          Authorization: 'Bearer invalid-scanner-key',
          'CF-Connecting-IP': authIp,
        },
      });
      lastAuthStatus = res.status;
    }
    expect(lastAuthStatus).toBe(429);

    const created = await apiJson('/api/events', {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({
        title: 'Sync RL Test',
        message: 'Hi',
        seatsPerInvitation: 1,
        types: [{ kind: 'regular', name: 'Regular', color: DEFAULT_TYPE_COLORS.regular, count: 1 }],
      }),
    });
    const eventId = created.body.event.id as string;
    const sc = await apiJson(`/api/events/${eventId}/scanners`, {
      method: 'POST',
      headers: ADMIN_HEADERS,
      body: JSON.stringify({ name: 'Gate RL' }),
    });

    const syncIp = '198.51.100.99';
    let lastSyncStatus = 0;
    for (let i = 0; i < 32; i += 1) {
      const res = await SELF.fetch('http://localhost/api/scanner/sync', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sc.body.key}`,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': syncIp,
        },
        body: JSON.stringify({ deviceId: 'dev-rl', events: [] }),
      });
      lastSyncStatus = res.status;
    }
    expect(lastSyncStatus).toBe(429);
  });
});

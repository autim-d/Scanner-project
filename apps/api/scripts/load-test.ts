import { randomUUID } from 'node:crypto';
import { DEFAULT_TYPE_COLORS, PALETTE_COLORS } from '@invite/shared';

interface Args {
  url: string;
  secret: string;
  keep: boolean;
}

function parseArgs(argv: string[]): Args {
  let url = process.env.API_URL ?? 'http://127.0.0.1:8787';
  let secret = process.env.ADMIN_SECRET ?? 'replace-with-local-dev-secret';
  let keep = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--url' && argv[i + 1]) {
      url = argv[++i]!;
    } else if (arg === '--secret' && argv[i + 1]) {
      secret = argv[++i]!;
    } else if (arg === '--keep') {
      keep = true;
    }
  }

  return { url: url.replace(/\/+$/, ''), secret, keep };
}

interface ManifestInvitation {
  number: number;
  typeId: string;
  token_hash: string;
  manual_hash: string;
  used_at: string | null;
}

interface TypeStats {
  id: string;
  name: string;
  kind: string;
  totalCount: number;
  usedCount: number;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  let httpRequests = 0;

  async function api<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
    httpRequests += 1;
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    if (init.body !== undefined && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const res = await fetch(`${args.url}${path}`, { ...init, headers });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} on ${path}: ${text}`);
    }
    return JSON.parse(text) as T;
  }

  const startedAt = Date.now();
  console.log(`Running load/behavior test against ${args.url} ...`);

  // 1. Create event with 3 types: Regular (500), VIP (200), Press (100) = 800 total
  // Initial POST creates 400 Regular; remaining 100 Regular + 200 VIP + 100 Press appended.
  const created = await api<{
    event: { id: string };
    types: Array<{ id: string; name: string; kind: string }>;
  }>('/api/events', args.secret, {
    method: 'POST',
    body: JSON.stringify({
      title: `Load Test ${new Date().toISOString()}`,
      message: 'Welcome to the graduation ceremony',
      seatsPerInvitation: 1,
      types: [
        {
          kind: 'regular',
          name: 'Regular',
          color: DEFAULT_TYPE_COLORS.regular,
          seatingHint: 'Main Hall',
          count: 400,
        },
        {
          kind: 'vip',
          name: 'VIP',
          color: DEFAULT_TYPE_COLORS.vip,
          seatingHint: 'Front Rows',
          count: 0,
        },
        {
          kind: 'custom',
          name: 'Press',
          color: PALETTE_COLORS[2],
          seatingHint: 'Media Balcony',
          count: 0,
        },
      ],
    }),
  });

  const eventId = created.event.id;
  const regularType = created.types.find((t) => t.kind === 'regular')!;
  const vipType = created.types.find((t) => t.kind === 'vip')!;
  const pressType = created.types.find((t) => t.kind === 'custom')!;

  await api('/api/events/' + eventId + '/invitations', args.secret, {
    method: 'POST',
    body: JSON.stringify({ typeId: regularType.id, count: 100 }),
  });
  await api('/api/events/' + eventId + '/invitations', args.secret, {
    method: 'POST',
    body: JSON.stringify({ typeId: vipType.id, count: 200 }),
  });
  await api('/api/events/' + eventId + '/invitations', args.secret, {
    method: 'POST',
    body: JSON.stringify({ typeId: pressType.id, count: 100 }),
  });

  // 2. Create 3 scanners
  const scanners: Array<{ id: string; name: string; key: string }> = [];
  for (const name of ['Gate 1', 'Gate 2', 'Gate 3']) {
    const sc = await api<{ scanner: { id: string; name: string }; key: string }>(
      `/api/events/${eventId}/scanners`,
      args.secret,
      { method: 'POST', body: JSON.stringify({ name }) }
    );
    scanners.push({ id: sc.scanner.id, name: sc.scanner.name, key: sc.key });
  }

  // 3. Download full paginated manifest for each scanner
  const manifests: ManifestInvitation[][] = [];
  for (const sc of scanners) {
    const allInvs: ManifestInvitation[] = [];
    let cursor: string | null = null;
    do {
      const qs: string = cursor ? `?limit=500&cursor=${encodeURIComponent(cursor)}` : '?limit=500';
      const page: {
        invitations: ManifestInvitation[];
        cursor: string | null;
      } = await api<{
        invitations: ManifestInvitation[];
        cursor: string | null;
      }>(`/api/scanner/manifest${qs}`, sc.key);
      allInvs.push(...page.invitations);
      cursor = page.cursor;
    } while (cursor);
    manifests.push(allInvs);
  }

  const byType = {
    regular: manifests[0]!.filter((i) => i.typeId === regularType.id),
    vip: manifests[0]!.filter((i) => i.typeId === vipType.id),
    press: manifests[0]!.filter((i) => i.typeId === pressType.id),
  };

  if (byType.regular.length !== 500 || byType.vip.length !== 200 || byType.press.length !== 100) {
    throw new Error(
      `Unexpected manifest counts: R=${byType.regular.length}, V=${byType.vip.length}, P=${byType.press.length}`
    );
  }

  // 4. Build 300 scans per scanner across all 3 types with deliberate overlaps:
  // - Scanner 1: 300 unique (180 R, 80 V, 40 P) at T-10m
  // - Scanner 2: 250 unique (160 R, 60 V, 30 P) + 50 overlap with S1 (30 R, 10 V, 10 P) at T-5m
  // - Scanner 3: 200 unique (130 R, 40 V, 30 P) + 50 overlap with S1 (30 R, 10 V, 10 P)
  //              + 50 overlap with S2 (30 R, 10 V, 10 P) at T-1m
  // Expected unique used: Regular = 470, VIP = 180, Press = 100 (Total = 750)
  // Expected duplicates reported: 50 + 100 = 150
  const baseMs = Date.now() - 25 * 60 * 1000;
  const makeEvent = (inv: ManifestInvitation, offsetSec: number) => ({
    id: randomUUID(),
    token_hash: inv.token_hash,
    result: 'VALID' as const,
    scanned_at: new Date(baseMs + offsetSec * 1000).toISOString(),
  });

  const s1Events = [
    ...byType.regular.slice(0, 180).map((inv, idx) => makeEvent(inv, idx)),
    ...byType.vip.slice(0, 80).map((inv, idx) => makeEvent(inv, 180 + idx)),
    ...byType.press.slice(0, 40).map((inv, idx) => makeEvent(inv, 260 + idx)),
  ];

  const s2Events = [
    ...byType.regular.slice(180, 340).map((inv, idx) => makeEvent(inv, 400 + idx)),
    ...byType.vip.slice(80, 140).map((inv, idx) => makeEvent(inv, 560 + idx)),
    ...byType.press.slice(40, 70).map((inv, idx) => makeEvent(inv, 620 + idx)),
    // 50 overlaps with S1
    ...byType.regular.slice(0, 30).map((inv, idx) => makeEvent(inv, 650 + idx)),
    ...byType.vip.slice(0, 10).map((inv, idx) => makeEvent(inv, 680 + idx)),
    ...byType.press.slice(0, 10).map((inv, idx) => makeEvent(inv, 690 + idx)),
  ];

  const s3Events = [
    ...byType.regular.slice(340, 470).map((inv, idx) => makeEvent(inv, 800 + idx)),
    ...byType.vip.slice(140, 180).map((inv, idx) => makeEvent(inv, 930 + idx)),
    ...byType.press.slice(70, 100).map((inv, idx) => makeEvent(inv, 970 + idx)),
    // 50 overlaps with S1
    ...byType.regular.slice(30, 60).map((inv, idx) => makeEvent(inv, 1000 + idx)),
    ...byType.vip.slice(10, 20).map((inv, idx) => makeEvent(inv, 1030 + idx)),
    ...byType.press.slice(10, 20).map((inv, idx) => makeEvent(inv, 1040 + idx)),
    // 50 overlaps with S2
    ...byType.regular.slice(180, 210).map((inv, idx) => makeEvent(inv, 1050 + idx)),
    ...byType.vip.slice(80, 90).map((inv, idx) => makeEvent(inv, 1080 + idx)),
    ...byType.press.slice(40, 50).map((inv, idx) => makeEvent(inv, 1090 + idx)),
  ];

  const scannerBatches = [
    { scanner: scanners[0]!, events: s1Events },
    { scanner: scanners[1]!, events: s2Events },
    { scanner: scanners[2]!, events: s3Events },
  ];

  let totalAccepted = 0;
  let totalDuplicates = 0;

  for (const { scanner, events } of scannerBatches) {
    let cursor: string | null = null;
    for (let i = 0; i < events.length; i += 100) {
      const chunk = events.slice(i, i + 100);
      const syncRes: {
        accepted: string[];
        duplicates: Array<{ number: number; typeId: string }>;
        cursor: string;
      } = await api<{
        accepted: string[];
        duplicates: Array<{ number: number; typeId: string }>;
        cursor: string;
      }>('/api/scanner/sync', scanner.key, {
        method: 'POST',
        body: JSON.stringify({
          deviceId: `load-${scanner.id}`,
          cursor,
          events: chunk,
        }),
      });
      totalAccepted += syncRes.accepted.length;
      totalDuplicates += syncRes.duplicates.length;
      cursor = syncRes.cursor;
    }
  }

  // 5. Verify final per-type counts via GET /api/events/:id
  const detail = await api<{
    stats: { total: number; used: number; unused: number };
    types: TypeStats[];
  }>(`/api/events/${eventId}`, args.secret);

  const regularUsed = detail.types.find((t) => t.id === regularType.id)?.usedCount ?? -1;
  const vipUsed = detail.types.find((t) => t.id === vipType.id)?.usedCount ?? -1;
  const pressUsed = detail.types.find((t) => t.id === pressType.id)?.usedCount ?? -1;

  if (
    detail.stats.total !== 800 ||
    detail.stats.used !== 750 ||
    regularUsed !== 470 ||
    vipUsed !== 180 ||
    pressUsed !== 100 ||
    totalAccepted !== 900 ||
    totalDuplicates !== 150
  ) {
    throw new Error(
      `Verification failed: total=${detail.stats.total}, used=${detail.stats.used}, ` +
        `R=${regularUsed}/470, V=${vipUsed}/180, P=${pressUsed}/100, ` +
        `accepted=${totalAccepted}/900, duplicates=${totalDuplicates}/150`
    );
  }

  if (!args.keep) {
    await api(`/api/events/${eventId}/purge`, args.secret, {
      method: 'POST',
      body: JSON.stringify({ confirm: true }),
    });
  }

  const elapsedMs = Date.now() - startedAt;
  const freeDailyRequests = 100_000;
  const pctOfFreeDaily = ((httpRequests / freeDailyRequests) * 100).toFixed(3);

  console.log('\n=== Load & Behavior Test PASSED ===');
  console.log(`Elapsed:           ${elapsedMs} ms`);
  console.log(`Event ID:          ${eventId}${args.keep ? ' (kept)' : ' (purged)'}`);
  console.log(
    `Total Invitations: ${detail.stats.total} (Used: ${detail.stats.used}, Unused: ${detail.stats.unused})`
  );
  console.log(
    `Per-Type Used:     Regular=${regularUsed}/500, VIP=${vipUsed}/200, Press=${pressUsed}/100`
  );
  console.log(`Scan Events Sent:  ${totalAccepted} (3 scanners x 300)`);
  console.log(`Duplicates Caught: ${totalDuplicates} (expected 150)`);
  console.log(
    `HTTP Requests:     ${httpRequests} / ${freeDailyRequests.toLocaleString()} daily Workers Free limit (${pctOfFreeDaily}%)`
  );
}

main().catch((err) => {
  console.error('Load test FAILED:', err);
  process.exitCode = 1;
});

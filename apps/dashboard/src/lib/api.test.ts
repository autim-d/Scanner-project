import { describe, expect, it, vi } from 'vitest';
import { ApiClientError, createApiClient } from './api.js';

describe('createApiClient', () => {
  it('attaches Bearer Authorization header and parses uniform API errors', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: { code: 'UNAUTHORIZED', message: 'Invalid or missing admin credentials' },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const client = createApiClient(() => 'my-secret', 'https://api.example.com');
    await expect(client.listEvents()).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 401,
      code: 'UNAUTHORIZED',
      message: 'Invalid or missing admin credentials',
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.example.com/api/events');
    expect((init.headers as Headers).get('Authorization')).toBe('Bearer my-secret');
    vi.unstubAllGlobals();
  });

  it('chunks >400 invitations across POST /events and POST /events/:id/invitations', async () => {
    const eventId = '11111111-1111-4111-8111-111111111111';
    const regId = '22222222-2222-4222-8222-222222222222';
    const vipId = '33333333-3333-4333-8333-333333333333';
    const pressId = '44444444-4444-4444-8444-444444444444';

    const fetchMock = vi
      .fn()
      // 1. POST /api/events (400 initial)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            event: {
              id: eventId,
              title: 'Grad',
              message: 'Hi',
              seatsPerInvitation: 1,
              status: 'draft',
              createdAt: '2026-11-29T00:00:00Z',
            },
            stats: { total: 400, used: 0, unused: 400 },
            types: [
              { id: regId, name: 'Regular' },
              { id: vipId, name: 'VIP' },
              { id: pressId, name: 'Press' },
            ],
            scanners: [],
          }),
          { status: 201 }
        )
      )
      // 2. POST /api/events/:id/invitations (remaining 250 Regular)
      .mockResolvedValueOnce(new Response(JSON.stringify({ appended: 250 }), { status: 201 }))
      // 3. POST /api/events/:id/invitations (remaining 100 VIP)
      .mockResolvedValueOnce(new Response(JSON.stringify({ appended: 100 }), { status: 201 }))
      // 4. POST /api/events/:id/invitations (remaining 50 Press)
      .mockResolvedValueOnce(new Response(JSON.stringify({ appended: 50 }), { status: 201 }))
      // 5. GET /api/events/:id
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            event: { id: eventId, title: 'Grad' },
            stats: { total: 800, used: 0, unused: 800 },
            types: [],
            scanners: [],
          }),
          { status: 200 }
        )
      );

    vi.stubGlobal('fetch', fetchMock);

    const client = createApiClient(() => 'secret', '');
    const result = await client.createEventWithChunking({
      title: 'Grad',
      message: 'Hi',
      seatsPerInvitation: 1,
      types: [
        { kind: 'regular', name: 'Regular', color: '#1D4ED8', count: 650 },
        { kind: 'vip', name: 'VIP', color: '#EAB308', count: 100 },
        { kind: 'custom', name: 'Press', color: '#059669', count: 50 },
      ],
    });

    expect(result.stats.total).toBe(800);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(ApiClientError).toBeDefined();
    vi.unstubAllGlobals();
  });

  it('paginates listAllInvitations with limit=200 (within server max)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            invitations: [{ number: 1 }, { number: 2 }],
            cursor: '2',
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            invitations: [{ number: 3 }],
            cursor: null,
          }),
          { status: 200 }
        )
      );

    vi.stubGlobal('fetch', fetchMock);
    const client = createApiClient(() => 'secret', '');
    const all = await client.listAllInvitations('evt-1', 'type-1');

    expect(all.map((i) => i.number)).toEqual([1, 2, 3]);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/events/evt-1/invitations?limit=200&typeId=type-1',
      expect.any(Object)
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/events/evt-1/invitations?limit=200&typeId=type-1&cursor=2',
      expect.any(Object)
    );
    vi.unstubAllGlobals();
  });
});

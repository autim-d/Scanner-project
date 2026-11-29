// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider.js';
import ar from '../i18n/ar.json';
import { AuthProvider } from '../lib/auth.js';
import { DesignStudioPage } from './DesignStudioPage.js';

vi.mock('../lib/renderInvitation.js', () => ({
  renderInvitation: vi.fn(async () => ({
    canvas: { toDataURL: () => 'data:image/png;base64,MOCK_PREVIEW' },
    width: 1000,
    height: 1200,
    modulePx: 10,
    quietModules: 4,
  })),
}));

const EVENT_ID = '11111111-1111-4111-8111-111111111111';
const TYPE_1_ID = '22222222-2222-4222-8222-222222222222';
const TYPE_2_ID = '33333333-3333-4333-8333-333333333333';

function makeEventResponse(types: Array<Record<string, unknown>>) {
  return new Response(
    JSON.stringify({
      event: {
        id: EVENT_ID,
        title: 'Grad 2026',
        message: 'Welcome',
        seatsPerInvitation: 1,
        status: 'draft',
        createdAt: '2026-11-29T00:00:00Z',
      },
      stats: { total: 10, used: 0, unused: 10 },
      types,
      scanners: [],
    }),
    { status: 200 }
  );
}

describe('DesignStudioPage', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('blocks export with a clear message when a type has no background uploaded', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        makeEventResponse([
          {
            id: TYPE_1_ID,
            eventId: EVENT_ID,
            kind: 'regular',
            name: 'Regular',
            color: '#1D4ED8',
            seatingHint: null,
            message: null,
            designJson: {},
            sortOrder: 0,
            createdAt: '2026-11-29T00:00:00Z',
            totalCount: 10,
            usedCount: 0,
          },
        ])
      )
      // GET design-asset -> 404
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <I18nProvider>
        <AuthProvider>
          <DesignStudioPage eventId={EVENT_ID} onNavigate={vi.fn()} />
        </AuthProvider>
      </I18nProvider>
    );

    const exportBtn = await screen.findByRole('button', { name: ar.designExportButton });
    fireEvent.click(exportBtn);

    await waitFor(() => {
      const alert = screen.getByRole('alert');
      expect(alert.textContent).toContain('Regular');
    });
  });

  it('saves design via PATCH, copies design onto tab 2, and opens/closes preview modal', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({ width: 1000, height: 1200, close: vi.fn() }))
    );

    const type1 = {
      id: TYPE_1_ID,
      eventId: EVENT_ID,
      kind: 'regular',
      name: 'Regular',
      color: '#1D4ED8',
      seatingHint: null,
      message: null,
      designJson: { qr: { x: 0.3, y: 0.5, size: 0.3 } },
      sortOrder: 0,
      createdAt: '2026-11-29T00:00:00Z',
      totalCount: 5,
      usedCount: 0,
    };
    const type2 = {
      id: TYPE_2_ID,
      eventId: EVENT_ID,
      kind: 'vip',
      name: 'VIP',
      color: '#EAB308',
      seatingHint: null,
      message: null,
      designJson: {},
      sortOrder: 1,
      createdAt: '2026-11-29T00:00:00Z',
      totalCount: 5,
      usedCount: 0,
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith(`/api/events/${EVENT_ID}`) && method === 'GET') {
        return makeEventResponse([type1, type2]);
      }
      if (url.endsWith(`/types/${TYPE_1_ID}/design-asset`) && method === 'GET') {
        return new Response(new Blob(['img1'], { type: 'image/png' }), { status: 200 });
      }
      if (url.endsWith(`/types/${TYPE_2_ID}/design-asset`) && method === 'GET') {
        return new Response(null, { status: 404 });
      }
      if (url.endsWith(`/types/${TYPE_1_ID}`) && method === 'PATCH') {
        return new Response(JSON.stringify({ type: type1 }), { status: 200 });
      }
      if (url.endsWith(`/types/${TYPE_2_ID}/design-asset`) && method === 'PUT') {
        return new Response(
          JSON.stringify({ ok: true, typeId: TYPE_2_ID, mime: 'image/png', byteSize: 4 }),
          { status: 200 }
        );
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <I18nProvider>
        <AuthProvider>
          <DesignStudioPage eventId={EVENT_ID} onNavigate={vi.fn()} />
        </AuthProvider>
      </I18nProvider>
    );

    // 1. Save design on tab 1
    const saveBtn = await screen.findByRole('button', { name: ar.designSaveButton });
    fireEvent.click(saveBtn);
    await screen.findByText(ar.designSavedMessage);

    expect(
      fetchMock.mock.calls.some(
        ([u, init]) => String(u).endsWith(`/types/${TYPE_1_ID}`) && init?.method === 'PATCH'
      )
    ).toBe(true);

    // 2. Open and close preview modal
    const previewBtn = await screen.findByRole('button', { name: ar.designPreviewButton });
    fireEvent.click(previewBtn);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: ar.close }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    // 3. Switch to tab 2 (VIP) -> Copy button should default source to tab 1 (Regular) and upload asset
    const vipTab = screen.getByRole('tab', { name: /VIP/ });
    fireEvent.click(vipTab);

    const copyBtn = await screen.findByRole('button', { name: ar.designCopyButton });
    expect((copyBtn as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(copyBtn);

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([u, init]) =>
            String(u).endsWith(`/types/${TYPE_2_ID}/design-asset`) && init?.method === 'PUT'
        )
      ).toBe(true);
    });
  });
});

// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider.js';
import ar from '../i18n/ar.json';
import { AuthProvider } from '../lib/auth.js';
import { EventDetailPage } from './EventDetailPage.js';

const EVENT_ID = '11111111-1111-4111-8111-111111111111';

function makeDetailPayload(overrides: Record<string, unknown> = {}) {
  return {
    event: {
      id: EVENT_ID,
      title: 'Graduation 2026',
      message: 'Welcome!',
      seatsPerInvitation: 1,
      status: 'active',
      createdAt: '2026-11-29T00:00:00Z',
    },
    stats: { total: 10, used: 2, unused: 8 },
    types: [
      {
        id: '22222222-2222-4222-8222-222222222222',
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
        usedCount: 2,
      },
      {
        id: '33333333-3333-4333-8333-333333333333',
        eventId: EVENT_ID,
        kind: 'custom',
        name: 'EmptyCustom',
        color: '#059669',
        seatingHint: 'Gate B',
        message: null,
        designJson: {},
        sortOrder: 1,
        createdAt: '2026-11-29T00:00:00Z',
        totalCount: 0,
        usedCount: 0,
      },
    ],
    scanners: [],
    ...overrides,
  };
}

function renderDetail() {
  window.sessionStorage.setItem('invite_admin_secret', 'test-secret');
  return render(
    <I18nProvider>
      <AuthProvider>
        <EventDetailPage eventId={EVENT_ID} onNavigate={vi.fn()} />
      </AuthProvider>
    </I18nProvider>
  );
}

describe('EventDetailPage', () => {
  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
    vi.unstubAllGlobals();
  });

  it('shows dismissible error banner when refresh fails and logs out on 401', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(makeDetailPayload()), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 'SERVER_ERROR', message: 'D1 timeout' } }), {
          status: 500,
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }), {
          status: 401,
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    renderDetail();

    expect(await screen.findByRole('heading', { name: 'Graduation 2026' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: ar.refreshNow }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('D1 timeout');

    fireEvent.click(screen.getByRole('button', { name: ar.dismiss }));
    expect(screen.queryByRole('alert')).toBeNull();

    // Next refresh returns 401 -> clears sessionStorage via logout()
    fireEvent.click(screen.getByRole('button', { name: ar.refreshNow }));
    await waitFor(() => {
      expect(window.sessionStorage.getItem('invite_admin_secret')).toBeNull();
    });
  });

  it('supports deleting an empty type with confirmation and editing event details', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(makeDetailPayload()), { status: 200 }))
      // DELETE type
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ deleted: true, typeId: '33333333-3333-4333-8333-333333333333' }),
          {
            status: 200,
          }
        )
      )
      // Reload after delete
      .mockResolvedValueOnce(new Response(JSON.stringify(makeDetailPayload()), { status: 200 }))
      // PATCH event
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            event: {
              id: EVENT_ID,
              title: 'Graduation Updated',
              message: 'Updated msg',
              seatsPerInvitation: 2,
              status: 'active',
              createdAt: '2026-11-29T00:00:00Z',
            },
          }),
          { status: 200 }
        )
      )
      // Reload after edit
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify(
            makeDetailPayload({
              event: {
                id: EVENT_ID,
                title: 'Graduation Updated',
                message: 'Updated msg',
                seatsPerInvitation: 2,
                status: 'active',
                createdAt: '2026-11-29T00:00:00Z',
              },
            })
          ),
          { status: 200 }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    renderDetail();
    expect(await screen.findByText('EmptyCustom')).toBeTruthy();

    // Only EmptyCustom (totalCount=0) has Delete button
    const deleteBtns = screen.getAllByRole('button', { name: ar.deleteTypeButton });
    expect(deleteBtns).toHaveLength(1);
    fireEvent.click(deleteBtns[0]!);

    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: ar.confirm }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    // Edit Event modal
    fireEvent.click(screen.getByRole('button', { name: ar.editEventButton }));
    const titleInput = screen.getByLabelText(ar.eventTitleLabel);
    fireEvent.change(titleInput, { target: { value: 'Graduation Updated' } });
    fireEvent.click(screen.getByRole('button', { name: ar.save }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Graduation Updated' })).toBeTruthy();
    });
  });

  it('requires typing PURGE before purging event data', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(makeDetailPayload()), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ purgedInvitations: 10, purgedScanEvents: 4 }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify(makeDetailPayload()), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    renderDetail();
    expect(await screen.findByText('EmptyCustom')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: ar.purgeButton }));
    const confirmBtn = screen.getByRole('button', {
      name: ar.purgeConfirmAction,
    }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);

    const input = screen.getByPlaceholderText(ar.purgeConfirmPlaceholder);
    fireEvent.change(input, { target: { value: 'wrong' } });
    expect(confirmBtn.disabled).toBe(true);

    fireEvent.change(input, { target: { value: 'PURGE' } });
    expect(confirmBtn.disabled).toBe(false);
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
  });
});

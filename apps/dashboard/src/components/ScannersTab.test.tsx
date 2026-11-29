// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider.js';
import ar from '../i18n/ar.json';
import { AuthProvider } from '../lib/auth.js';
import { ScannersTab } from './ScannersTab.js';

const EVENT_ID = '11111111-1111-4111-8111-111111111111';

describe('ScannersTab', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('creates a scanner, shows one-time key + pairing QR modal, and revokes with confirmation', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            scanner: {
              id: '44444444-4444-4444-8444-444444444444',
              eventId: EVENT_ID,
              name: 'Gate 1',
              createdAt: '2026-11-29T00:00:00Z',
              revokedAt: null,
              scanCount: 0,
            },
            key: 'sc_one_time_secret_key',
          }),
          { status: 201 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            scanner: {
              id: '44444444-4444-4444-8444-444444444444',
              eventId: EVENT_ID,
              name: 'Gate 1',
              createdAt: '2026-11-29T00:00:00Z',
              revokedAt: '2026-11-29T01:00:00Z',
              scanCount: 0,
            },
          }),
          { status: 200 }
        )
      );
    vi.stubGlobal('fetch', fetchMock);
    const onChanged = vi.fn();

    render(
      <I18nProvider>
        <AuthProvider>
          <ScannersTab
            eventId={EVENT_ID}
            scanners={[
              {
                id: '44444444-4444-4444-8444-444444444444',
                name: 'Gate 1',
                createdAt: '2026-11-29T00:00:00Z',
                revokedAt: null,
                scanCount: 0,
              },
            ]}
            onChanged={onChanged}
          />
        </AuthProvider>
      </I18nProvider>
    );

    fireEvent.change(screen.getByLabelText(ar.scannerNameLabel), { target: { value: 'Gate 1' } });
    fireEvent.click(screen.getByRole('button', { name: ar.createScannerButton }));

    expect(await screen.findByText('sc_one_time_secret_key')).toBeTruthy();
    expect(screen.getByAltText(ar.pairingQrAlt)).toBeTruthy();
    expect(onChanged).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: ar.close }));

    // Revoke confirmation
    fireEvent.click(screen.getByRole('button', { name: ar.revokeScannerButton }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: ar.confirm }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(onChanged).toHaveBeenCalledTimes(2);
    });
  });
});

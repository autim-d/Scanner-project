// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider.js';
import { AuthProvider } from '../lib/auth.js';
import { InvitationsTable } from './InvitationsTable.js';

describe('InvitationsTable status override confirmation', () => {
  it('opens confirmation dialog before patching status and sends PATCH on confirm', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            invitations: [
              {
                id: 1,
                eventId: '11111111-1111-4111-8111-111111111111',
                typeId: '22222222-2222-4222-8222-222222222222',
                number: 457,
                token: 'abcdefghijklmnopqrstuv',
                tokenHash: 'a'.repeat(64),
                manualCode: '0457-ABCD',
                manualHash: 'b'.repeat(64),
                label: null,
                status: 'unused',
                usedAt: null,
                usedByScanner: null,
                createdAt: '2026-11-29T00:00:00Z',
              },
            ],
            cursor: null,
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            invitation: {
              id: 1,
              eventId: '11111111-1111-4111-8111-111111111111',
              typeId: '22222222-2222-4222-8222-222222222222',
              number: 457,
              token: 'abcdefghijklmnopqrstuv',
              tokenHash: 'a'.repeat(64),
              manualCode: '0457-ABCD',
              manualHash: 'b'.repeat(64),
              label: null,
              status: 'used',
              usedAt: '2026-11-29T10:00:00Z',
              usedByScanner: null,
              createdAt: '2026-11-29T00:00:00Z',
            },
          }),
          { status: 200 }
        )
      );

    vi.stubGlobal('fetch', fetchMock);
    const onDataChanged = vi.fn();

    render(
      <I18nProvider>
        <AuthProvider>
          <InvitationsTable
            eventId="11111111-1111-4111-8111-111111111111"
            types={[
              {
                id: '22222222-2222-4222-8222-222222222222',
                eventId: '11111111-1111-4111-8111-111111111111',
                kind: 'regular',
                name: 'Regular',
                color: '#1D4ED8',
                seatingHint: null,
                message: null,
                designJson: {},
                sortOrder: 0,
                createdAt: '2026-11-29T00:00:00Z',
              },
            ]}
            refreshToken={0}
            onDataChanged={onDataChanged}
          />
        </AuthProvider>
      </I18nProvider>
    );

    const markUsedBtn = await screen.findByRole('button', { name: 'تعيين كمستخدمة' });
    fireEvent.click(markUsedBtn);

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'تأكيد' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    expect(onDataChanged).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

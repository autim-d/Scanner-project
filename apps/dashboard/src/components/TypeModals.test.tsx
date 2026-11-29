// @vitest-environment happy-dom
import type { InvitationType } from '@invite/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider.js';
import ar from '../i18n/ar.json';
import { AuthProvider } from '../lib/auth.js';
import { AddTypeModal, EditTypeModal } from './TypeModals.js';

const EVENT_ID = '11111111-1111-4111-8111-111111111111';
const EXISTING_REGULAR: InvitationType = {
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
};

describe('TypeModals', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('AddTypeModal blocks duplicate names and submits valid custom type', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          type: {
            ...EXISTING_REGULAR,
            id: '33333333-3333-4333-8333-333333333333',
            kind: 'custom',
            name: 'Press',
            color: '#059669',
          },
        }),
        { status: 201 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);
    const onSaved = vi.fn();
    const onClose = vi.fn();

    render(
      <I18nProvider>
        <AuthProvider>
          <AddTypeModal
            eventId={EVENT_ID}
            existingTypes={[EXISTING_REGULAR]}
            onClose={onClose}
            onSaved={onSaved}
          />
        </AuthProvider>
      </I18nProvider>
    );

    const nameInput = screen.getByLabelText(ar.typeNameLabel);
    const saveBtn = screen.getByRole('button', { name: ar.save }) as HTMLButtonElement;

    fireEvent.change(nameInput, { target: { value: 'regular' } });
    expect(saveBtn.disabled).toBe(true);

    fireEvent.change(nameInput, { target: { value: 'Press' } });
    expect(saveBtn.disabled).toBe(false);

    fireEvent.click(saveBtn);
    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('EditTypeModal updates type name and seating hint', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          type: { ...EXISTING_REGULAR, name: 'General', seatingHint: 'Row A' },
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);
    const onSaved = vi.fn();
    const onClose = vi.fn();

    render(
      <I18nProvider>
        <AuthProvider>
          <EditTypeModal
            eventId={EVENT_ID}
            target={EXISTING_REGULAR}
            existingTypes={[EXISTING_REGULAR]}
            onClose={onClose}
            onSaved={onSaved}
          />
        </AuthProvider>
      </I18nProvider>
    );

    fireEvent.change(screen.getByLabelText(ar.typeNameLabel), { target: { value: 'General' } });
    fireEvent.change(screen.getByLabelText(ar.typeSeatingHintLabel), {
      target: { value: 'Row A' },
    });
    fireEvent.click(screen.getByRole('button', { name: ar.save }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(onSaved).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});

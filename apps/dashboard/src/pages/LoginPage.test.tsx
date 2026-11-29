// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider.js';
import ar from '../i18n/ar.json';
import { AuthProvider } from '../lib/auth.js';
import { LoginPage } from './LoginPage.js';

function renderLogin() {
  return render(
    <I18nProvider>
      <AuthProvider>
        <LoginPage />
      </AuthProvider>
    </I18nProvider>
  );
}

describe('LoginPage', () => {
  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
    vi.unstubAllGlobals();
  });

  it('requires non-empty admin secret before calling API', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderLogin();
    fireEvent.click(screen.getByRole('button', { name: ar.loginButton }));

    expect(screen.getByRole('alert').textContent).toBe(ar.loginRequiredError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows localized unauthorized error on 401 and succeeds on valid secret', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Invalid' } }), {
          status: 401,
        })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ events: [] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    renderLogin();
    const input = screen.getByLabelText(ar.adminSecretLabel);

    fireEvent.change(input, { target: { value: 'wrong-secret' } });
    fireEvent.click(screen.getByRole('button', { name: ar.loginButton }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(ar.unauthorizedError);

    fireEvent.change(input, { target: { value: 'valid-secret' } });
    fireEvent.click(screen.getByRole('button', { name: ar.loginButton }));

    await waitFor(() => {
      expect(window.sessionStorage.getItem('invite_admin_secret')).toBe('valid-secret');
    });
  });
});

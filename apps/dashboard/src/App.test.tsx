// @vitest-environment happy-dom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App.js';
import { I18nProvider } from './i18n/I18nProvider.js';
import { AuthProvider } from './lib/auth.js';
import ar from './i18n/ar.json';
import en from './i18n/en.json';

describe('App RTL/LTR i18n behavior', () => {
  it('defaults to Arabic RTL and toggles to English LTR', () => {
    render(
      <I18nProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </I18nProvider>
    );

    expect(document.documentElement.lang).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(ar.loginTitle);

    fireEvent.click(screen.getByRole('button', { name: ar.switchLanguage }));

    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(en.loginTitle);
  });
});

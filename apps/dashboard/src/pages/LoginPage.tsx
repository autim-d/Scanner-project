import { useState, type FormEvent } from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import { ApiClientError } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';

export function LoginPage() {
  const { t } = useI18n();
  const { login } = useAuth();
  const [secret, setSecret] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!secret.trim()) {
      setError(t('loginRequiredError'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await login(secret);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        setError(t('unauthorizedError'));
      } else {
        setError(err instanceof Error ? err.message : t('errorGeneric'));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <h1 className="text-2xl font-bold text-slate-900">{t('loginTitle')}</h1>
        <p className="mt-2 text-sm text-slate-600">{t('loginSubtitle')}</p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="admin-secret" className="block text-sm font-medium text-slate-800">
              {t('adminSecretLabel')}
            </label>
            <input
              id="admin-secret"
              type="password"
              autoComplete="current-password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder={t('adminSecretPlaceholder')}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:opacity-50"
          >
            {busy ? t('loading') : t('loginButton')}
          </button>
        </form>
      </div>
    </div>
  );
}

import { useI18n } from './i18n/I18nProvider.js';

export function App() {
  const { t, toggleLocale } = useI18n();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <span className="text-xl font-bold tracking-tight text-blue-700">{t('appName')}</span>
          <button
            type="button"
            onClick={toggleLocale}
            className="ms-auto rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-xs transition hover:bg-slate-100"
          >
            {t('switchLanguage')}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-16">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-xs">
          <span className="inline-block rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
            {t('stageBadge')}
          </span>
          <h1 className="mt-4 text-start text-3xl font-bold text-slate-900">{t('greeting')}</h1>
          <p className="mt-3 text-start text-base text-slate-600">{t('subtitle')}</p>
          <p className="mt-6 border-s-4 border-blue-600 ps-4 text-start text-sm text-slate-500">
            {t('directionLabel')}
          </p>
        </div>
      </main>
    </div>
  );
}

export default App;

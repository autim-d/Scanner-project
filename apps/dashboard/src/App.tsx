import { useCallback, useEffect, useState } from 'react';
import { useI18n } from './i18n/I18nProvider.js';
import { useAuth } from './lib/auth.js';
import { CreateEventWizardPage } from './pages/CreateEventWizardPage.js';
import { DesignPlaceholderPage } from './pages/DesignPlaceholderPage.js';
import { EventDetailPage } from './pages/EventDetailPage.js';
import { EventsListPage } from './pages/EventsListPage.js';
import { LoginPage } from './pages/LoginPage.js';

function normalizePath(pathname: string): string {
  if (!pathname || pathname === '/') {
    return '/events';
  }
  return pathname.replace(/\/+$/, '') || '/events';
}

export function App() {
  const { t, toggleLocale } = useI18n();
  const { isAuthenticated, logout } = useAuth();
  const [path, setPath] = useState<string>(() => normalizePath(window.location.pathname));

  useEffect(() => {
    const onPopState = () => setPath(normalizePath(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    const normalized = normalizePath(nextPath);
    if (normalized !== normalizePath(window.location.pathname)) {
      window.history.pushState(null, '', normalized);
    }
    setPath(normalized);
  }, []);

  function renderContent() {
    if (!isAuthenticated) {
      return <LoginPage />;
    }

    if (path === '/events/new') {
      return <CreateEventWizardPage onNavigate={navigate} />;
    }

    const designMatch = /^\/events\/([^/]+)\/design$/.exec(path);
    if (designMatch?.[1]) {
      return (
        <DesignPlaceholderPage eventId={decodeURIComponent(designMatch[1])} onNavigate={navigate} />
      );
    }

    const detailMatch = /^\/events\/([^/]+)$/.exec(path);
    if (detailMatch?.[1]) {
      return <EventDetailPage eventId={decodeURIComponent(detailMatch[1])} onNavigate={navigate} />;
    }

    return <EventsListPage onNavigate={navigate} />;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => navigate('/events')}
            className="text-xl font-bold tracking-tight text-blue-700"
          >
            {t('appName')}
          </button>

          <div className="ms-auto flex items-center gap-2">
            <button
              type="button"
              onClick={toggleLocale}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-xs transition hover:bg-slate-100"
            >
              {t('switchLanguage')}
            </button>
            {isAuthenticated && (
              <button
                type="button"
                onClick={logout}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-xs transition hover:bg-slate-100"
              >
                {t('logout')}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">{renderContent()}</main>
    </div>
  );
}

export default App;

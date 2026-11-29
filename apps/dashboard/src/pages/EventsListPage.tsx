import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import type { EventListItem } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';

interface EventsListPageProps {
  onNavigate: (path: string) => void;
}

export function EventsListPage({ onNavigate }: EventsListPageProps) {
  const { t } = useI18n();
  const { api } = useAuth();
  const [events, setEvents] = useState<EventListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listEvents();
      setEvents(res.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [api, t]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void load();
      }
    });
    return () => {
      active = false;
    };
  }, [load]);

  function statusLabel(status: EventListItem['status']) {
    if (status === 'active') return t('eventStatusActive');
    if (status === 'archived') return t('eventStatusArchived');
    return t('eventStatusDraft');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{t('eventsTitle')}</h1>
          <p className="mt-1 text-sm text-slate-600">{t('eventsSubtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/events/new')}
          className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-800"
        >
          {t('createEventButton')}
        </button>
      </div>

      {loading && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          {t('loading')}
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg border border-red-300 bg-white px-3 py-1.5 font-medium text-red-800 hover:bg-red-100"
          >
            {t('retry')}
          </button>
        </div>
      )}

      {!loading && !error && events.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-600">
          {t('eventsEmpty')}
        </div>
      )}

      {!loading && !error && events.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          {events.map((ev) => (
            <article
              key={ev.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-lg font-bold text-slate-900">{ev.title}</h2>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                    {statusLabel(ev.status)}
                  </span>
                </div>
                {ev.message && (
                  <p className="mt-2 line-clamp-2 text-sm text-slate-600">{ev.message}</p>
                )}
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span className="font-semibold text-slate-800">
                    {t('eventStatsSummary', { used: ev.stats.used, total: ev.stats.total })}
                  </span>
                  <span aria-hidden="true">•</span>
                  <span>{t('seatsBadge', { count: ev.seatsPerInvitation })}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(`/events/${ev.id}`)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  {t('openEvent')}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

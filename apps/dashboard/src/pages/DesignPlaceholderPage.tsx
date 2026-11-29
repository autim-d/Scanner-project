import { useI18n } from '../i18n/I18nProvider.js';

interface DesignPlaceholderPageProps {
  eventId: string;
  onNavigate: (path: string) => void;
}

export function DesignPlaceholderPage({ eventId, onNavigate }: DesignPlaceholderPageProps) {
  const { t } = useI18n();

  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
      <span className="inline-block rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
        {t('designPlaceholderBadge')}
      </span>
      <h1 className="mt-4 text-2xl font-bold text-slate-900">{t('designPlaceholderTitle')}</h1>
      <p className="mt-2 text-sm text-slate-600">{t('designPlaceholderDescription')}</p>
      <div className="mt-6">
        <button
          type="button"
          onClick={() => onNavigate(`/events/${eventId}`)}
          className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
        >
          {t('goToEventDetail')}
        </button>
      </div>
    </div>
  );
}

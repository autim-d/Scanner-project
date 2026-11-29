import { MAX_TYPES_PER_EVENT, type EventDetailResponse, type InvitationType } from '@invite/shared';
import { useCallback, useEffect, useState } from 'react';
import { ConfirmDialog } from '../components/ConfirmDialog.js';
import { EventEditModal } from '../components/EventEditModal.js';
import { InvitationsTable } from '../components/InvitationsTable.js';
import { ScannersTab } from '../components/ScannersTab.js';
import { TypeBadge } from '../components/TypeBadge.js';
import { AddInvitationsModal, AddTypeModal, EditTypeModal } from '../components/TypeModals.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { ApiClientError } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';

interface EventDetailPageProps {
  eventId: string;
  onNavigate: (path: string) => void;
}

type TabKey = 'overview' | 'invitations' | 'scanners';

export function EventDetailPage({ eventId, onNavigate }: EventDetailPageProps) {
  const { t } = useI18n();
  const { api, logout } = useAuth();

  const [detail, setDetail] = useState<EventDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('overview');
  const [refreshToken, setRefreshToken] = useState(0);
  const [exporting, setExporting] = useState(false);

  const [editingEvent, setEditingEvent] = useState(false);
  const [showAddType, setShowAddType] = useState(false);
  const [editingType, setEditingType] = useState<InvitationType | null>(null);
  const [deletingType, setDeletingType] = useState<InvitationType | null>(null);
  const [deletingTypeBusy, setDeletingTypeBusy] = useState(false);
  const [addingInvToType, setAddingInvToType] = useState<InvitationType | null>(null);
  const [showPurgeModal, setShowPurgeModal] = useState(false);
  const [purgeConfirmText, setPurgeConfirmText] = useState('');
  const [purging, setPurging] = useState(false);
  const [purgeMessage, setPurgeMessage] = useState<string | null>(null);

  const loadDetail = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await api.getEvent(eventId);
        setDetail(res);
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) {
          logout();
          return;
        }
        setError(err instanceof Error ? err.message : t('errorGeneric'));
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [api, eventId, logout, t]
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadDetail(false);
      }
    });
    return () => {
      active = false;
    };
  }, [loadDetail]);

  // Auto-refresh every 15s
  useEffect(() => {
    const timer = window.setInterval(() => {
      void loadDetail(true);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [loadDetail]);

  function handleDataChanged() {
    setRefreshToken((n) => n + 1);
    void loadDetail(true);
  }

  async function handleExportCsv(includeTokens: boolean) {
    setExporting(true);
    try {
      const blob = await api.downloadCsv(eventId, includeTokens);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `event-${eventId}${includeTokens ? '-with-tokens' : ''}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setExporting(false);
    }
  }

  async function confirmDeleteType() {
    if (!deletingType) {
      return;
    }
    setDeletingTypeBusy(true);
    try {
      await api.deleteType(eventId, deletingType.id);
      setDeletingType(null);
      handleDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setDeletingTypeBusy(false);
    }
  }

  async function confirmPurge() {
    if (purgeConfirmText.trim() !== 'PURGE') {
      return;
    }
    setPurging(true);
    setError(null);
    try {
      const res = await api.purgeEvent(eventId);
      setShowPurgeModal(false);
      setPurgeConfirmText('');
      setPurgeMessage(
        t('purgeSuccess', {
          invitations: res.purgedInvitations,
          scans: res.purgedScanEvents,
        })
      );
      handleDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setPurging(false);
    }
  }

  if (loading && !detail) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        {t('loading')}
      </div>
    );
  }

  if (error && !detail) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
      >
        <span>{error}</span>
        <button
          type="button"
          onClick={() => void loadDetail(false)}
          className="rounded-lg border border-red-300 bg-white px-3 py-1.5 font-medium text-red-800"
        >
          {t('retry')}
        </button>
      </div>
    );
  }

  if (!detail) {
    return null;
  }

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <span>{error}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadDetail(false)}
              className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100"
            >
              {t('retry')}
            </button>
            <button
              type="button"
              onClick={() => setError(null)}
              className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100"
            >
              {t('dismiss')}
            </button>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={() => onNavigate('/events')}
            className="mb-2 text-xs font-semibold text-blue-700 hover:underline"
          >
            {t('backToEvents')}
          </button>
          <h1 className="text-2xl font-bold text-slate-900">{detail.event.title}</h1>
          <p className="mt-1 text-xs text-slate-500">{t('autoRefreshLabel')}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setEditingEvent(true)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            {t('editEventButton')}
          </button>
          <button
            type="button"
            onClick={() => handleDataChanged()}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            {t('refreshNow')}
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportCsv(false)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            {t('exportCsvButton')}
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportCsv(true)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            {t('exportCsvWithTokensButton')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate(`/events/${eventId}/design`)}
            className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            {t('designTabLink')}
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div role="tablist" className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {(
          [
            ['overview', t('tabOverview')],
            ['invitations', t('tabInvitations')],
            ['scanners', t('tabScanners')],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              tab === key ? 'bg-blue-700 text-white' : 'bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-6">
          {/* Overall stat cards */}
          <section aria-labelledby="overall-stats-heading" className="space-y-3">
            <h2 id="overall-stats-heading" className="text-base font-bold text-slate-900">
              {t('overallStatsTitle')}
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="text-xs font-medium text-slate-600">{t('statTotal')}</div>
                <div className="mt-1 text-2xl font-bold text-slate-900">{detail.stats.total}</div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="text-xs font-medium text-slate-600">{t('statUsed')}</div>
                <div className="mt-1 text-2xl font-bold text-emerald-700">{detail.stats.used}</div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="text-xs font-medium text-slate-600">{t('statUnused')}</div>
                <div className="mt-1 text-2xl font-bold text-blue-700">{detail.stats.unused}</div>
              </div>
            </div>
          </section>

          {/* Per-type stat cards */}
          <section aria-labelledby="per-type-stats-heading" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="per-type-stats-heading" className="text-base font-bold text-slate-900">
                {t('perTypeStatsTitle')}
              </h2>
              {detail.types.length < MAX_TYPES_PER_EVENT && (
                <button
                  type="button"
                  onClick={() => setShowAddType(true)}
                  className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  + {t('addTypeButton')}
                </button>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {detail.types.map((item) => {
                const pct =
                  item.totalCount > 0 ? Math.round((item.usedCount / item.totalCount) * 100) : 0;
                return (
                  <div
                    key={item.id}
                    className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <TypeBadge kind={item.kind} name={item.name} color={item.color} />
                      <span className="text-sm font-bold text-slate-900">
                        {t('typeProgressLabel', { used: item.usedCount, total: item.totalCount })}
                      </span>
                    </div>

                    <div
                      role="progressbar"
                      aria-valuenow={pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={item.name}
                      className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100"
                    >
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${pct}%`, backgroundColor: item.color }}
                      />
                    </div>

                    {item.seatingHint && (
                      <p className="text-xs text-slate-600">{item.seatingHint}</p>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setAddingInvToType(item)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50"
                      >
                        + {t('addInvitationsButton')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingType(item)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50"
                      >
                        {t('editTypeButton')}
                      </button>
                      {item.totalCount === 0 && detail.types.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setDeletingType(item)}
                          className="rounded-lg border border-red-300 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          {t('deleteTypeButton')}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Danger Zone: Purge */}
          <section className="space-y-3 rounded-2xl border border-red-200 bg-red-50/60 p-5">
            <h2 className="text-base font-bold text-red-900">{t('purgeSectionTitle')}</h2>
            <p className="text-sm text-red-800">{t('purgeSectionDescription')}</p>
            {purgeMessage && (
              <p className="text-sm font-semibold text-emerald-800">{purgeMessage}</p>
            )}
            <button
              type="button"
              onClick={() => {
                setPurgeConfirmText('');
                setShowPurgeModal(true);
              }}
              className="rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800"
            >
              {t('purgeButton')}
            </button>
          </section>
        </div>
      )}

      {tab === 'invitations' && (
        <InvitationsTable
          eventId={eventId}
          types={detail.types}
          refreshToken={refreshToken}
          onDataChanged={() => void loadDetail(true)}
        />
      )}

      {tab === 'scanners' && (
        <ScannersTab eventId={eventId} scanners={detail.scanners} onChanged={handleDataChanged} />
      )}

      {showAddType && (
        <AddTypeModal
          eventId={eventId}
          existingTypes={detail.types}
          onClose={() => setShowAddType(false)}
          onSaved={handleDataChanged}
        />
      )}

      {editingType && (
        <EditTypeModal
          eventId={eventId}
          target={editingType}
          existingTypes={detail.types}
          onClose={() => setEditingType(null)}
          onSaved={handleDataChanged}
        />
      )}

      {addingInvToType && (
        <AddInvitationsModal
          eventId={eventId}
          type={addingInvToType}
          onClose={() => setAddingInvToType(null)}
          onSaved={handleDataChanged}
        />
      )}

      {editingEvent && (
        <EventEditModal
          event={detail.event}
          onClose={() => setEditingEvent(false)}
          onSaved={() => void loadDetail(true)}
        />
      )}

      <ConfirmDialog
        open={deletingType !== null}
        title={t('deleteTypeConfirmTitle')}
        message={deletingType ? t('deleteTypeConfirmMessage', { name: deletingType.name }) : ''}
        danger
        busy={deletingTypeBusy}
        onConfirm={() => void confirmDeleteType()}
        onCancel={() => setDeletingType(null)}
      />

      {showPurgeModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-red-900">{t('purgeModalTitle')}</h3>
            <p className="text-sm text-slate-700">{t('purgeModalMessage')}</p>
            <input
              type="text"
              value={purgeConfirmText}
              onChange={(e) => setPurgeConfirmText(e.target.value)}
              placeholder={t('purgeConfirmPlaceholder')}
              dir="ltr"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={purging}
                onClick={() => setShowPurgeModal(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={purging || purgeConfirmText.trim() !== 'PURGE'}
                onClick={() => void confirmPurge()}
                className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
              >
                {purging ? t('saving') : t('purgeConfirmAction')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

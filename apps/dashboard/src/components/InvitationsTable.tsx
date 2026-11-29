import type { Invitation, InvitationType } from '@invite/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import { useAuth } from '../lib/auth.js';
import { ConfirmDialog } from './ConfirmDialog.js';
import { TypeBadge } from './TypeBadge.js';

interface InvitationsTableProps {
  eventId: string;
  types: InvitationType[];
  refreshToken: number;
  onDataChanged: () => void;
}

const ROW_HEIGHT = 56;
const VIEWPORT_HEIGHT = 448;
const OVERSCAN = 5;
const PAGE_SIZE = 200;

export function InvitationsTable({
  eventId,
  types,
  refreshToken,
  onDataChanged,
}: InvitationsTableProps) {
  const { t, locale } = useI18n();
  const { api } = useAuth();

  const [items, setItems] = useState<Invitation[]>([]);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [scrollTop, setScrollTop] = useState(0);

  const [editingNumber, setEditingNumber] = useState<number | null>(null);
  const [labelDraft, setLabelDraft] = useState('');
  const [savingLabel, setSavingLabel] = useState(false);

  const [pendingOverride, setPendingOverride] = useState<{
    number: number;
    nextStatus: 'used' | 'unused';
  } | null>(null);
  const [savingStatus, setSavingStatus] = useState(false);

  const loadSeqRef = useRef(0);

  const typeMap = useMemo(() => {
    const map = new Map<string, InvitationType>();
    for (const item of types) {
      map.set(item.id, item);
    }
    return map;
  }, [types]);

  const loadPage = useCallback(
    async (cursor?: number) => {
      const seq = cursor === undefined ? ++loadSeqRef.current : loadSeqRef.current;
      if (cursor === undefined) {
        setLoading(true);
        setNextCursor(null);
      } else {
        setLoadingMore(true);
      }
      setError(null);
      try {
        const res = await api.listInvitations(eventId, {
          typeId: typeFilter || undefined,
          cursor,
          limit: PAGE_SIZE,
        });
        if (seq !== loadSeqRef.current) {
          return;
        }
        setItems((prev) =>
          cursor === undefined ? res.invitations : [...prev, ...res.invitations]
        );
        setNextCursor(res.cursor ? Number.parseInt(res.cursor, 10) : null);
      } catch (err) {
        if (seq !== loadSeqRef.current) {
          return;
        }
        setError(err instanceof Error ? err.message : t('errorGeneric'));
      } finally {
        if (seq === loadSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [api, eventId, typeFilter, t]
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadPage(undefined);
      }
    });
    return () => {
      active = false;
    };
  }, [loadPage, refreshToken]);

  const filteredItems = useMemo(() => {
    const cleaned = searchQuery.trim().replace(/^#/, '');
    if (!cleaned) {
      return items;
    }
    const targetNum = Number.parseInt(cleaned, 10);
    return items.filter((inv) => {
      const padded = String(inv.number).padStart(4, '0');
      if (!Number.isNaN(targetNum) && inv.number === targetNum) {
        return true;
      }
      return padded.includes(cleaned) || String(inv.number).includes(cleaned);
    });
  }, [items, searchQuery]);

  const totalHeight = filteredItems.length * ROW_HEIGHT;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const endIndex = Math.min(
    filteredItems.length,
    Math.ceil((scrollTop + VIEWPORT_HEIGHT) / ROW_HEIGHT) + OVERSCAN
  );
  const visibleRows = filteredItems.slice(startIndex, endIndex);

  async function saveLabel(invNumber: number) {
    setSavingLabel(true);
    try {
      const res = await api.updateInvitation(eventId, invNumber, {
        label: labelDraft.trim() || null,
      });
      setItems((prev) => prev.map((row) => (row.number === invNumber ? res.invitation : row)));
      setEditingNumber(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setSavingLabel(false);
    }
  }

  async function confirmStatusOverride() {
    if (!pendingOverride) {
      return;
    }
    setSavingStatus(true);
    try {
      const res = await api.updateInvitation(eventId, pendingOverride.number, {
        status: pendingOverride.nextStatus,
      });
      setItems((prev) =>
        prev.map((row) => (row.number === pendingOverride.number ? res.invitation : row))
      );
      setPendingOverride(null);
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setSavingStatus(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap gap-4">
          <div>
            <label htmlFor="filter-type" className="block text-xs font-medium text-slate-700">
              {t('filterByTypeLabel')}
            </label>
            <select
              id="filter-type"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setScrollTop(0);
              }}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">{t('allTypesOption')}</option>
              {types.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="search-number" className="block text-xs font-medium text-slate-700">
              {t('searchNumberLabel')}
            </label>
            <input
              id="search-number"
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setScrollTop(0);
              }}
              placeholder={t('searchNumberPlaceholder')}
              className="mt-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
        </div>

        <div className="flex items-center gap-3">
          {!loading && items.length > 0 && (
            <span className="text-xs text-slate-600">
              {t('showingInvitationsCount', { count: items.length })}
            </span>
          )}
          {nextCursor !== null && (
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void loadPage(nextCursor)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              {loadingMore ? t('loading') : t('loadMoreInvitations')}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {loading && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          {t('loading')}
        </div>
      )}

      {!loading && filteredItems.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
          {t('invitationsEmpty')}
        </div>
      )}

      {!loading && filteredItems.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="min-w-[760px]">
            {/* Header */}
            <div
              role="row"
              className="grid grid-cols-[80px_140px_120px_1fr_110px_140px_130px] items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-700"
            >
              <div>{t('colNumber')}</div>
              <div>{t('colType')}</div>
              <div>{t('colManualCode')}</div>
              <div>{t('colLabel')}</div>
              <div>{t('colStatus')}</div>
              <div>{t('colUsedAt')}</div>
              <div>{t('colActions')}</div>
            </div>

            {/* Virtualized scroll viewport */}
            <div
              className="overflow-y-auto"
              style={{ height: Math.min(VIEWPORT_HEIGHT, Math.max(totalHeight, ROW_HEIGHT)) }}
              onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
            >
              <div className="relative" style={{ height: totalHeight }}>
                <div
                  className="absolute inset-x-0"
                  style={{ transform: `translateY(${startIndex * ROW_HEIGHT}px)` }}
                >
                  {visibleRows.map((inv) => {
                    const typeInfo = typeMap.get(inv.typeId);
                    const isEditing = editingNumber === inv.number;
                    const paddedNum = `#${String(inv.number).padStart(4, '0')}`;

                    return (
                      <div
                        key={inv.number}
                        style={{ height: ROW_HEIGHT }}
                        className="grid grid-cols-[80px_140px_120px_1fr_110px_140px_130px] items-center gap-2 border-b border-slate-100 px-4 text-sm"
                      >
                        <div className="font-mono font-semibold text-slate-900">{paddedNum}</div>

                        <div>
                          {typeInfo ? (
                            <TypeBadge
                              kind={typeInfo.kind}
                              name={typeInfo.name}
                              color={typeInfo.color}
                            />
                          ) : (
                            <span>—</span>
                          )}
                        </div>

                        <div className="font-mono text-xs text-slate-700">{inv.manualCode}</div>

                        <div className="min-w-0">
                          {isEditing ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                aria-label={t('colLabel')}
                                value={labelDraft}
                                maxLength={120}
                                placeholder={t('labelPlaceholder')}
                                onChange={(e) => setLabelDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    void saveLabel(inv.number);
                                  } else if (e.key === 'Escape') {
                                    setEditingNumber(null);
                                  }
                                }}
                                className="w-full rounded border border-blue-500 px-2 py-1 text-xs"
                              />
                              <button
                                type="button"
                                disabled={savingLabel}
                                onClick={() => void saveLabel(inv.number)}
                                className="rounded bg-blue-700 px-2 py-1 text-xs font-medium text-white"
                              >
                                {t('save')}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              aria-label={`${t('editLabelAction')} ${paddedNum}`}
                              onClick={() => {
                                setEditingNumber(inv.number);
                                setLabelDraft(inv.label ?? '');
                              }}
                              className="w-full truncate text-start text-xs text-slate-700 hover:text-blue-700"
                            >
                              {inv.label || (
                                <span className="text-slate-400">{t('editLabelAction')}</span>
                              )}
                            </button>
                          )}
                        </div>

                        <div>
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${
                              inv.status === 'used'
                                ? 'bg-emerald-100 text-emerald-900'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {inv.status === 'used' ? t('statusUsed') : t('statusUnused')}
                          </span>
                        </div>

                        <div className="truncate text-xs text-slate-600">
                          {inv.usedAt ? new Date(inv.usedAt).toLocaleString(locale) : '—'}
                        </div>

                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingOverride({
                                number: inv.number,
                                nextStatus: inv.status === 'used' ? 'unused' : 'used',
                              })
                            }
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50"
                          >
                            {inv.status === 'used' ? t('markUnusedAction') : t('markUsedAction')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingOverride !== null}
        title={t('statusConfirmTitle')}
        message={
          pendingOverride
            ? pendingOverride.nextStatus === 'used'
              ? t('statusConfirmMarkUsed', {
                  number: String(pendingOverride.number).padStart(4, '0'),
                })
              : t('statusConfirmMarkUnused', {
                  number: String(pendingOverride.number).padStart(4, '0'),
                })
            : ''
        }
        danger={pendingOverride?.nextStatus === 'unused'}
        busy={savingStatus}
        onConfirm={() => void confirmStatusOverride()}
        onCancel={() => setPendingOverride(null)}
      />
    </div>
  );
}

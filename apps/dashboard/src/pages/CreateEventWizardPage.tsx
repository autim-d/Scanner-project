import {
  DEFAULT_TYPE_COLORS,
  MAX_TYPES_PER_EVENT,
  nextPaletteColor,
  PALETTE_COLORS,
} from '@invite/shared';
import { useMemo, useState } from 'react';
import { TypeBadge } from '../components/TypeBadge.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { ChunkedCreationError } from '../lib/api.js';
import { useAuth } from '../lib/auth.js';
import { detectTextDirection, validateTypeDrafts, type TypeDraft } from '../lib/typeValidation.js';

interface CreateEventWizardPageProps {
  onNavigate: (path: string) => void;
}

function makeLocalId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `type-${Math.random().toString(36).slice(2, 10)}`;
}

export function CreateEventWizardPage({ onNavigate }: CreateEventWizardPageProps) {
  const { t, dir } = useI18n();
  const { api } = useAuth();

  const [step, setStep] = useState<1 | 2>(1);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [seatsPerInvitation, setSeatsPerInvitation] = useState(1);
  const [step1Error, setStep1Error] = useState<string | null>(null);

  const [types, setTypes] = useState<TypeDraft[]>(() => [
    {
      localId: 'regular',
      kind: 'regular',
      name: t('defaultRegularName'),
      color: DEFAULT_TYPE_COLORS.regular,
      seatingHint: '',
      count: 100,
    },
  ]);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [partialEventId, setPartialEventId] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const hasRegular = types.some((item) => item.kind === 'regular');
  const hasVip = types.some((item) => item.kind === 'vip');
  const customTypes = types.filter((item) => item.kind === 'custom');
  const hasOther = customTypes.length > 0;

  const validation = useMemo(() => validateTypeDrafts(types), [types]);
  const totalCount = useMemo(
    () => types.reduce((sum, item) => sum + (Number.isFinite(item.count) ? item.count : 0), 0),
    [types]
  );

  const messageDir = useMemo(() => detectTextDirection(message, dir), [message, dir]);

  function toggleRegular(checked: boolean) {
    if (checked && !hasRegular) {
      const color = nextPaletteColor(types.map((x) => x.color));
      setTypes((prev) => [
        {
          localId: 'regular',
          kind: 'regular',
          name: t('defaultRegularName'),
          color: prev.some((x) => x.color === DEFAULT_TYPE_COLORS.regular)
            ? color
            : DEFAULT_TYPE_COLORS.regular,
          seatingHint: '',
          count: 50,
        },
        ...prev,
      ]);
    } else if (!checked) {
      setTypes((prev) => prev.filter((item) => item.kind !== 'regular'));
    }
  }

  function toggleVip(checked: boolean) {
    if (checked && !hasVip) {
      const color = nextPaletteColor(types.map((x) => x.color));
      setTypes((prev) => [
        ...prev,
        {
          localId: 'vip',
          kind: 'vip',
          name: t('defaultVipName'),
          color: prev.some((x) => x.color === DEFAULT_TYPE_COLORS.vip)
            ? color
            : DEFAULT_TYPE_COLORS.vip,
          seatingHint: '',
          count: 20,
        },
      ]);
    } else if (!checked) {
      setTypes((prev) => prev.filter((item) => item.kind !== 'vip'));
    }
  }

  function addCustomType() {
    if (types.length >= MAX_TYPES_PER_EVENT) {
      return;
    }
    const color = nextPaletteColor(types.map((x) => x.color));
    setTypes((prev) => [
      ...prev,
      {
        localId: makeLocalId(),
        kind: 'custom',
        name: '',
        color,
        seatingHint: '',
        count: 10,
      },
    ]);
  }

  function toggleOther(checked: boolean) {
    if (checked && !hasOther) {
      addCustomType();
    } else if (!checked) {
      setTypes((prev) => prev.filter((item) => item.kind !== 'custom'));
    }
  }

  function updateType(localId: string, patch: Partial<TypeDraft>) {
    setTypes((prev) =>
      prev.map((item) => (item.localId === localId ? { ...item, ...patch } : item))
    );
  }

  function removeType(localId: string) {
    setTypes((prev) => prev.filter((item) => item.localId !== localId));
  }

  function handleNext() {
    if (!title.trim()) {
      setStep1Error(t('titleRequiredError'));
      return;
    }
    setStep1Error(null);
    setStep(2);
  }

  async function handleCreate() {
    if (!validation.valid || submitting) {
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    setPartialEventId(null);
    try {
      const detail = await api.createEventWithChunking(
        {
          title: title.trim(),
          message,
          seatsPerInvitation,
          types: types.map((item) => ({
            kind: item.kind,
            name: item.name.trim(),
            color: item.color.toUpperCase(),
            seatingHint: item.seatingHint.trim() || undefined,
            count: item.count,
          })),
        },
        (done, total) => setProgress({ done, total })
      );
      onNavigate(`/events/${detail.event.id}/design`);
    } catch (err) {
      if (err instanceof ChunkedCreationError) {
        setPartialEventId(err.eventId);
        setSubmitError(t('wizardPartialChunkError', { done: err.done, total: err.total }));
      } else {
        setSubmitError(err instanceof Error ? err.message : t('errorGeneric'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-slate-900">{t('wizardTitle')}</h1>
        <button
          type="button"
          onClick={() => onNavigate('/events')}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          {t('backToEvents')}
        </button>
      </div>

      {/* Stepper */}
      <nav aria-label={t('wizardTitle')} className="grid grid-cols-3 gap-2">
        <div
          className={`rounded-lg border px-3 py-2 text-center text-xs font-semibold sm:text-sm ${
            step === 1
              ? 'border-blue-600 bg-blue-50 text-blue-800'
              : 'border-slate-200 bg-white text-slate-600'
          }`}
        >
          {t('wizardStep1')}
        </div>
        <div
          className={`rounded-lg border px-3 py-2 text-center text-xs font-semibold sm:text-sm ${
            step === 2
              ? 'border-blue-600 bg-blue-50 text-blue-800'
              : 'border-slate-200 bg-white text-slate-600'
          }`}
        >
          {t('wizardStep2')}
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-center text-xs font-semibold text-slate-500 sm:text-sm">
          {t('wizardStep3')}
        </div>
      </nav>

      {step === 1 && (
        <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div>
            <label htmlFor="wizard-title" className="block text-sm font-medium text-slate-800">
              {t('eventTitleLabel')}
            </label>
            <input
              id="wizard-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('eventTitlePlaceholder')}
              maxLength={120}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="wizard-message" className="block text-sm font-medium text-slate-800">
              {t('eventMessageLabel')}
            </label>
            <textarea
              id="wizard-message"
              rows={4}
              dir={messageDir}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t('eventMessagePlaceholder')}
              maxLength={1000}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
            />
            <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span className="font-medium">{t('messagePreviewLabel')}</span>
                <span>{messageDir === 'rtl' ? t('detectedDirRtl') : t('detectedDirLtr')}</span>
              </div>
              <p dir={messageDir} className="mt-2 text-sm text-slate-900">
                {message || t('eventMessagePlaceholder')}
              </p>
            </div>
          </div>

          <div className="max-w-xs">
            <label htmlFor="wizard-seats" className="block text-sm font-medium text-slate-800">
              {t('seatsPerInvitationLabel')}
            </label>
            <input
              id="wizard-seats"
              type="number"
              min={1}
              max={20}
              value={seatsPerInvitation}
              onChange={(e) => setSeatsPerInvitation(Math.max(1, Number(e.target.value) || 1))}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
            />
          </div>

          {step1Error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
            >
              {step1Error}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleNext}
              className="rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
            >
              {t('wizardNext')}
            </button>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="space-y-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{t('typesSectionTitle')}</h2>
            <p className="mt-1 text-sm text-slate-600">{t('typesSectionHint')}</p>
          </div>

          {/* Checkboxes for Regular, VIP, Other */}
          <div className="flex flex-wrap gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={hasRegular}
                onChange={(e) => toggleRegular(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700"
              />
              <span>{t('typeRegularCheckbox')}</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={hasVip}
                onChange={(e) => toggleVip(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700"
              />
              <span>{t('typeVipCheckbox')}</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={hasOther}
                onChange={(e) => toggleOther(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700"
              />
              <span>{t('typeOtherCheckbox')}</span>
            </label>
          </div>

          {/* Global validation errors */}
          {validation.globalIssues.length > 0 && (
            <div
              role="alert"
              className="space-y-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
            >
              {validation.globalIssues.map((issue, idx) => (
                <p key={idx}>{t(issue.key, issue.vars)}</p>
              ))}
            </div>
          )}

          {/* Selected type cards */}
          <div className="space-y-4">
            {types.map((item) => {
              const issues = validation.rowIssues[item.localId] ?? {};
              return (
                <div
                  key={item.localId}
                  className="space-y-4 rounded-xl border border-slate-200 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-slate-500">
                        {t('typeChipPreviewLabel')}:
                      </span>
                      <TypeBadge
                        kind={item.kind}
                        name={item.name.trim() || t('typeNamePlaceholder')}
                        color={item.color}
                      />
                    </div>
                    {item.kind === 'custom' && (
                      <button
                        type="button"
                        onClick={() => removeType(item.localId)}
                        className="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                      >
                        {t('remove')}
                      </button>
                    )}
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label
                        htmlFor={`name-${item.localId}`}
                        className="block text-xs font-medium text-slate-700"
                      >
                        {t('typeNameLabel')}
                      </label>
                      <input
                        id={`name-${item.localId}`}
                        type="text"
                        value={item.name}
                        maxLength={30}
                        placeholder={t('typeNamePlaceholder')}
                        onChange={(e) => updateType(item.localId, { name: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                      />
                      {issues.name && (
                        <p className="mt-1 text-xs text-red-700">
                          {t(issues.name.key, issues.name.vars)}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor={`count-${item.localId}`}
                        className="block text-xs font-medium text-slate-700"
                      >
                        {t('typeCountLabel')}
                      </label>
                      <input
                        id={`count-${item.localId}`}
                        type="number"
                        min={0}
                        max={10000}
                        value={item.count}
                        onChange={(e) =>
                          updateType(item.localId, {
                            count: Number.parseInt(e.target.value, 10) || 0,
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                      />
                      {issues.count && (
                        <p className="mt-1 text-xs text-red-700">
                          {t(issues.count.key, issues.count.vars)}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor={`color-${item.localId}`}
                        className="block text-xs font-medium text-slate-700"
                      >
                        {t('typeColorLabel')}
                      </label>
                      <div className="mt-1 flex items-center gap-2">
                        <input
                          id={`color-picker-${item.localId}`}
                          type="color"
                          aria-label={`${t('typeColorLabel')} ${item.name}`}
                          value={/^#[0-9A-Fa-f]{6}$/.test(item.color) ? item.color : '#1D4ED8'}
                          onChange={(e) =>
                            updateType(item.localId, { color: e.target.value.toUpperCase() })
                          }
                          className="h-9 w-11 shrink-0 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                        />
                        <input
                          id={`color-${item.localId}`}
                          type="text"
                          value={item.color}
                          maxLength={7}
                          onChange={(e) => updateType(item.localId, { color: e.target.value })}
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm text-slate-900"
                        />
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {PALETTE_COLORS.slice(0, 8).map((swatch) => (
                          <button
                            key={swatch}
                            type="button"
                            aria-label={swatch}
                            onClick={() => updateType(item.localId, { color: swatch })}
                            className="h-5 w-5 rounded-full border border-slate-300"
                            style={{ backgroundColor: swatch }}
                          />
                        ))}
                      </div>
                      {issues.color && (
                        <p className="mt-1 text-xs text-red-700">
                          {t(issues.color.key, issues.color.vars)}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor={`hint-${item.localId}`}
                        className="block text-xs font-medium text-slate-700"
                      >
                        {t('typeSeatingHintLabel')}
                      </label>
                      <input
                        id={`hint-${item.localId}`}
                        type="text"
                        value={item.seatingHint}
                        maxLength={120}
                        placeholder={t('typeSeatingHintPlaceholder')}
                        onChange={(e) => updateType(item.localId, { seatingHint: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {hasOther && types.length < MAX_TYPES_PER_EVENT && (
            <button
              type="button"
              onClick={addCustomType}
              className="rounded-lg border border-dashed border-blue-400 bg-blue-50/50 px-4 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-50"
            >
              + {t('addAnotherTypeButton')}
            </button>
          )}

          {/* Summary */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-800">{t('totalCountLabel')}</span>
              <span className="text-lg font-bold text-blue-800">{totalCount}</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {types.map((item) => (
                <span
                  key={item.localId}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-200"
                >
                  <span>{item.name.trim() || t('typeNamePlaceholder')}:</span>
                  <strong>{item.count}</strong>
                </span>
              ))}
            </div>
          </div>

          {submitError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
            >
              <span>{submitError}</span>
              {partialEventId && (
                <button
                  type="button"
                  onClick={() => onNavigate(`/events/${partialEventId}`)}
                  className="rounded-lg border border-red-300 bg-white px-3 py-1 text-xs font-semibold text-red-800 hover:bg-red-100"
                >
                  {t('goToCreatedEvent')}
                </button>
              )}
            </div>
          )}

          {submitting && progress && (
            <p className="text-sm font-medium text-blue-800">
              {t('wizardChunkingProgress', { done: progress.done, total: progress.total })}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setStep(1)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {t('wizardBack')}
            </button>
            <button
              type="button"
              disabled={!validation.valid || submitting}
              onClick={() => void handleCreate()}
              className="rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? t('wizardCreating') : t('wizardCreateButton')}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

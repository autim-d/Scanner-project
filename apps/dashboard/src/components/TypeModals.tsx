import { nextPaletteColor, PALETTE_COLORS, type InvitationType } from '@invite/shared';
import { useMemo, useState, type FormEvent } from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import { useAuth } from '../lib/auth.js';
import { validateTypeDrafts, type TypeDraft } from '../lib/typeValidation.js';
import { TypeBadge } from './TypeBadge.js';

export function AddTypeModal({
  eventId,
  existingTypes,
  onClose,
  onSaved,
}: {
  eventId: string;
  existingTypes: InvitationType[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const { api } = useAuth();

  const [name, setName] = useState('');
  const [color, setColor] = useState(() =>
    nextPaletteColor(existingTypes.map((item) => item.color))
  );
  const [seatingHint, setSeatingHint] = useState('');
  const [count, setCount] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validation = useMemo(() => {
    const drafts: TypeDraft[] = [
      ...existingTypes.map((item) => ({
        localId: item.id,
        kind: item.kind,
        name: item.name,
        color: item.color,
        seatingHint: item.seatingHint ?? '',
        count: 0,
      })),
      {
        localId: 'new-custom',
        kind: 'custom',
        name,
        color,
        seatingHint,
        count,
      },
    ];
    return validateTypeDrafts(drafts, { requirePositiveTotal: false });
  }, [existingTypes, name, color, seatingHint, count]);

  const rowIssues = validation.rowIssues['new-custom'] ?? {};

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!validation.valid || busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.createCustomType(eventId, {
        kind: 'custom',
        name: name.trim(),
        color: color.toUpperCase(),
        seatingHint: seatingHint.trim() || undefined,
        count,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-type-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="add-type-title" className="text-lg font-bold text-slate-900">
            {t('addTypeButton')}
          </h2>
          <TypeBadge kind="custom" name={name.trim() || t('typeNamePlaceholder')} color={color} />
        </div>

        <div>
          <label htmlFor="add-type-name" className="block text-xs font-medium text-slate-700">
            {t('typeNameLabel')}
          </label>
          <input
            id="add-type-name"
            type="text"
            maxLength={30}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('typeNamePlaceholder')}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          {rowIssues.name && (
            <p className="mt-1 text-xs text-red-700">
              {t(rowIssues.name.key, rowIssues.name.vars)}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="add-type-count" className="block text-xs font-medium text-slate-700">
              {t('typeCountLabel')}
            </label>
            <input
              id="add-type-count"
              type="number"
              min={0}
              max={10000}
              value={count}
              onChange={(e) => setCount(Number.parseInt(e.target.value, 10) || 0)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="add-type-color" className="block text-xs font-medium text-slate-700">
              {t('typeColorLabel')}
            </label>
            <div className="mt-1 flex items-center gap-2">
              <input
                type="color"
                aria-label={t('typeColorLabel')}
                value={/^#[0-9A-Fa-f]{6}$/.test(color) ? color : '#059669'}
                onChange={(e) => setColor(e.target.value.toUpperCase())}
                className="h-9 w-10 cursor-pointer rounded border border-slate-300"
              />
              <input
                id="add-type-color"
                type="text"
                maxLength={7}
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2 py-2 font-mono text-sm"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {PALETTE_COLORS.slice(0, 8).map((swatch) => (
            <button
              key={swatch}
              type="button"
              aria-label={swatch}
              onClick={() => setColor(swatch)}
              className="h-5 w-5 rounded-full border border-slate-300"
              style={{ backgroundColor: swatch }}
            />
          ))}
        </div>
        {rowIssues.color && (
          <p className="text-xs text-red-700">{t(rowIssues.color.key, rowIssues.color.vars)}</p>
        )}

        <div>
          <label htmlFor="add-type-hint" className="block text-xs font-medium text-slate-700">
            {t('typeSeatingHintLabel')}
          </label>
          <input
            id="add-type-hint"
            type="text"
            maxLength={120}
            value={seatingHint}
            onChange={(e) => setSeatingHint(e.target.value)}
            placeholder={t('typeSeatingHintPlaceholder')}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        {error && (
          <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            disabled={!validation.valid || busy}
            className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? t('saving') : t('save')}
          </button>
        </div>
      </form>
    </div>
  );
}

export function EditTypeModal({
  eventId,
  target,
  existingTypes,
  onClose,
  onSaved,
}: {
  eventId: string;
  target: InvitationType;
  existingTypes: InvitationType[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const { api } = useAuth();

  const [name, setName] = useState(target.name);
  const [color, setColor] = useState(target.color);
  const [seatingHint, setSeatingHint] = useState(target.seatingHint ?? '');
  const [messageOverride, setMessageOverride] = useState(target.message ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validation = useMemo(() => {
    const drafts: TypeDraft[] = existingTypes.map((item) =>
      item.id === target.id
        ? {
            localId: item.id,
            kind: item.kind,
            name,
            color,
            seatingHint,
            count: 0,
          }
        : {
            localId: item.id,
            kind: item.kind,
            name: item.name,
            color: item.color,
            seatingHint: item.seatingHint ?? '',
            count: 0,
          }
    );
    return validateTypeDrafts(drafts, { requirePositiveTotal: false });
  }, [existingTypes, target.id, name, color, seatingHint]);

  const rowIssues = validation.rowIssues[target.id] ?? {};

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!validation.valid || busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.updateType(eventId, target.id, {
        name: name.trim(),
        color: color.toUpperCase(),
        seatingHint: seatingHint.trim() || null,
        message: messageOverride.trim() || null,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-type-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="edit-type-title" className="text-lg font-bold text-slate-900">
            {t('editTypeButton')}
          </h2>
          <TypeBadge
            kind={target.kind}
            name={name.trim() || t('typeNamePlaceholder')}
            color={color}
          />
        </div>

        <div>
          <label htmlFor="edit-type-name" className="block text-xs font-medium text-slate-700">
            {t('typeNameLabel')}
          </label>
          <input
            id="edit-type-name"
            type="text"
            maxLength={30}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          {rowIssues.name && (
            <p className="mt-1 text-xs text-red-700">
              {t(rowIssues.name.key, rowIssues.name.vars)}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="edit-type-color" className="block text-xs font-medium text-slate-700">
            {t('typeColorLabel')}
          </label>
          <div className="mt-1 flex items-center gap-2">
            <input
              type="color"
              aria-label={t('typeColorLabel')}
              value={/^#[0-9A-Fa-f]{6}$/.test(color) ? color : '#1D4ED8'}
              onChange={(e) => setColor(e.target.value.toUpperCase())}
              className="h-9 w-10 cursor-pointer rounded border border-slate-300"
            />
            <input
              id="edit-type-color"
              type="text"
              maxLength={7}
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm"
            />
          </div>
          {rowIssues.color && (
            <p className="mt-1 text-xs text-red-700">
              {t(rowIssues.color.key, rowIssues.color.vars)}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="edit-type-hint" className="block text-xs font-medium text-slate-700">
            {t('typeSeatingHintLabel')}
          </label>
          <input
            id="edit-type-hint"
            type="text"
            maxLength={120}
            value={seatingHint}
            onChange={(e) => setSeatingHint(e.target.value)}
            placeholder={t('typeSeatingHintPlaceholder')}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label htmlFor="edit-type-msg" className="block text-xs font-medium text-slate-700">
            {t('typeMessageOverrideLabel')}
          </label>
          <textarea
            id="edit-type-msg"
            rows={3}
            maxLength={1000}
            value={messageOverride}
            onChange={(e) => setMessageOverride(e.target.value)}
            placeholder={t('typeMessageOverridePlaceholder')}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        {error && (
          <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            disabled={!validation.valid || busy}
            className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? t('saving') : t('save')}
          </button>
        </div>
      </form>
    </div>
  );
}

export function AddInvitationsModal({
  eventId,
  type,
  onClose,
  onSaved,
}: {
  eventId: string;
  type: InvitationType;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const { api } = useAuth();
  const [count, setCount] = useState(25);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (count < 1 || busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.appendInvitations(eventId, type.id, count);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-inv-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="add-inv-title" className="text-lg font-bold text-slate-900">
            {t('addInvitationsButton')}
          </h2>
          <TypeBadge kind={type.kind} name={type.name} color={type.color} />
        </div>

        <div>
          <label htmlFor="add-inv-count" className="block text-xs font-medium text-slate-700">
            {t('addInvitationsCountLabel')}
          </label>
          <input
            id="add-inv-count"
            type="number"
            min={1}
            max={10000}
            value={count}
            onChange={(e) => setCount(Math.max(1, Number.parseInt(e.target.value, 10) || 1))}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        {error && (
          <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            disabled={busy || count < 1}
            className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? t('saving') : t('add')}
          </button>
        </div>
      </form>
    </div>
  );
}

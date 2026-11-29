import type { Event, EventStatus } from '@invite/shared';
import { useMemo, useState, type FormEvent } from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import { useAuth } from '../lib/auth.js';
import { detectTextDirection } from '../lib/typeValidation.js';

interface EventEditModalProps {
  event: Event;
  onClose: () => void;
  onSaved: () => void;
}

export function EventEditModal({ event, onClose, onSaved }: EventEditModalProps) {
  const { t, dir } = useI18n();
  const { api } = useAuth();

  const [title, setTitle] = useState(event.title);
  const [message, setMessage] = useState(event.message);
  const [seatsPerInvitation, setSeatsPerInvitation] = useState(event.seatsPerInvitation);
  const [status, setStatus] = useState<EventStatus>(event.status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const messageDir = useMemo(() => detectTextDirection(message, dir), [message, dir]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError(t('titleRequiredError'));
      return;
    }
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.updateEvent(event.id, {
        title: title.trim(),
        message,
        seatsPerInvitation,
        status,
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
      aria-labelledby="edit-event-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-6 shadow-xl"
      >
        <h2 id="edit-event-title" className="text-lg font-bold text-slate-900">
          {t('editEventModalTitle')}
        </h2>

        <div>
          <label
            htmlFor="edit-event-title-input"
            className="block text-xs font-medium text-slate-700"
          >
            {t('eventTitleLabel')}
          </label>
          <input
            id="edit-event-title-input"
            type="text"
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label htmlFor="edit-event-message" className="block text-xs font-medium text-slate-700">
            {t('eventMessageLabel')}
          </label>
          <textarea
            id="edit-event-message"
            rows={4}
            dir={messageDir}
            maxLength={1000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="edit-event-seats" className="block text-xs font-medium text-slate-700">
              {t('seatsPerInvitationLabel')}
            </label>
            <input
              id="edit-event-seats"
              type="number"
              min={1}
              max={20}
              value={seatsPerInvitation}
              onChange={(e) => setSeatsPerInvitation(Math.max(1, Number(e.target.value) || 1))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="edit-event-status" className="block text-xs font-medium text-slate-700">
              {t('eventStatusLabel')}
            </label>
            <select
              id="edit-event-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as EventStatus)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="draft">{t('eventStatusDraft')}</option>
              <option value="active">{t('eventStatusActive')}</option>
              <option value="archived">{t('eventStatusArchived')}</option>
            </select>
          </div>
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
            disabled={busy}
            className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? t('saving') : t('save')}
          </button>
        </div>
      </form>
    </div>
  );
}

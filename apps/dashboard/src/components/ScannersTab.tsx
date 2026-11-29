import type { EventDetailResponse } from '@invite/shared';
import QRCode from 'qrcode';
import { useState, type FormEvent } from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import { useAuth } from '../lib/auth.js';
import { ConfirmDialog } from './ConfirmDialog.js';

interface ScannersTabProps {
  eventId: string;
  scanners: EventDetailResponse['scanners'];
  onChanged: () => void;
}

export function ScannersTab({ eventId, scanners, onChanged }: ScannersTabProps) {
  const { t, locale } = useI18n();
  const { api } = useAuth();

  const configuredApiBase = (
    (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? ''
  ).trim();
  const hostname = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
  const isLocalhost = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  const missingProdApiBase = !configuredApiBase && !isLocalhost;
  const effectiveApiBase =
    configuredApiBase || (typeof window !== 'undefined' ? window.location.origin : '');

  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [revokeTarget, setRevokeTarget] = useState<{ id: string; name: string } | null>(null);
  const [revoking, setRevoking] = useState(false);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const res = await api.createScanner(eventId, name.trim());
      const pairingPayload = JSON.stringify({
        v: 1,
        api: effectiveApiBase,
        eventId,
        key: res.key,
      });
      const dataUrl = await QRCode.toDataURL(pairingPayload, { width: 220, margin: 1 });
      setCreatedKey(res.key);
      setQrDataUrl(dataUrl);
      setCopied(false);
      setName('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setCreating(false);
    }
  }

  async function copyKey() {
    if (!createdKey) {
      return;
    }
    try {
      await navigator.clipboard.writeText(createdKey);
      setCopied(true);
    } catch {
      // Fallback ignored in restricted clipboard environments
    }
  }

  async function confirmRevoke() {
    if (!revokeTarget) {
      return;
    }
    setRevoking(true);
    try {
      await api.revokeScanner(eventId, revokeTarget.id);
      setRevokeTarget(null);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setRevoking(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold text-slate-900">{t('scannersTitle')}</h2>
        <p className="mt-1 text-sm text-slate-600">{t('scannersSubtitle')}</p>

        {missingProdApiBase && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900"
          >
            {t('apiBaseMissingWarning', { origin: effectiveApiBase })}
          </div>
        )}

        <form onSubmit={handleCreate} className="mt-4 flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <label htmlFor="scanner-name" className="block text-xs font-medium text-slate-700">
              {t('scannerNameLabel')}
            </label>
            <input
              id="scanner-name"
              type="text"
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('scannerNamePlaceholder')}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <button
            type="submit"
            disabled={creating || !name.trim()}
            className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {creating ? t('saving') : t('createScannerButton')}
          </button>
        </form>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            {error}
          </div>
        )}
      </div>

      {scanners.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
          {t('scannersEmpty')}
        </div>
      ) : (
        <div className="space-y-3">
          {scanners.map((sc) => (
            <div
              key={sc.id}
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-900">{sc.name}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                      sc.revokedAt ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-900'
                    }`}
                  >
                    {sc.revokedAt ? t('scannerRevokedBadge') : t('scannerActiveBadge')}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap gap-3 text-xs text-slate-600">
                  <span>{t('scannerScansCount', { count: sc.scanCount })}</span>
                  <span>
                    {t('scannerCreatedAt')}: {new Date(sc.createdAt).toLocaleString(locale)}
                  </span>
                  {sc.revokedAt && (
                    <span>
                      {t('scannerRevokedAt')}: {new Date(sc.revokedAt).toLocaleString(locale)}
                    </span>
                  )}
                </div>
              </div>

              {!sc.revokedAt && (
                <button
                  type="button"
                  onClick={() => setRevokeTarget({ id: sc.id, name: sc.name })}
                  className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  {t('revokeScannerButton')}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* One-time key & pairing QR modal */}
      {createdKey && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="scanner-key-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 id="scanner-key-modal-title" className="text-lg font-bold text-slate-900">
              {t('scannerKeyModalTitle')}
            </h2>
            <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">
              {t('scannerKeyWarning')}
            </p>
            {missingProdApiBase && (
              <p className="mt-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">
                {t('apiBaseMissingWarning', { origin: effectiveApiBase })}
              </p>
            )}

            <div className="mt-4">
              <span className="block text-xs font-medium text-slate-700">
                {t('scannerKeyLabel')}
              </span>
              <div className="mt-1 flex items-center gap-2">
                <code className="flex-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900">
                  {createdKey}
                </code>
                <button
                  type="button"
                  onClick={() => void copyKey()}
                  className="shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  {copied ? t('copied') : t('copy')}
                </button>
              </div>
            </div>

            {qrDataUrl && (
              <div className="mt-5 flex flex-col items-center">
                <span className="mb-2 text-xs font-medium text-slate-700">
                  {t('pairingQrLabel')}
                </span>
                <img
                  src={qrDataUrl}
                  alt={t('pairingQrAlt')}
                  className="h-52 w-52 rounded-xl border border-slate-200 p-2"
                />
              </div>
            )}

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setCreatedKey(null);
                  setQrDataUrl(null);
                }}
                className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
              >
                {t('close')}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={revokeTarget !== null}
        title={t('revokeConfirmTitle')}
        message={revokeTarget ? t('revokeConfirmMessage', { name: revokeTarget.name }) : ''}
        danger
        busy={revoking}
        onConfirm={() => void confirmRevoke()}
        onCancel={() => setRevokeTarget(null)}
      />
    </div>
  );
}

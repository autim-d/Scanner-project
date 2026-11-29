import type {
  DesignFontFamily,
  DesignJson,
  EventDetailResponse,
  InvitationType,
} from '@invite/shared';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { TypeBadge } from '../components/TypeBadge.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { useAuth } from '../lib/auth.js';
import {
  exportInvitationsToZipParts,
  type ExportImageFormat,
  type ExportProgress,
} from '../lib/exportZip.js';
import { downscaleImageForUpload } from '../lib/imageUtils.js';
import { renderInvitation } from '../lib/renderInvitation.js';
import { detectTextDirection } from '../lib/typeValidation.js';

interface DesignStudioPageProps {
  eventId: string;
  onNavigate: (path: string) => void;
}

interface LoadedAsset {
  blob: Blob;
  bitmap: ImageBitmap;
}

function withDefaults(design: DesignJson): Required<Omit<DesignJson, 'extra'>> {
  return {
    qr: design.qr ?? { x: 0.35, y: 0.6, size: 0.3 },
    messageBox: {
      x: design.messageBox?.x ?? 0.1,
      y: design.messageBox?.y ?? 0.22,
      width: design.messageBox?.width ?? 0.8,
      fontSize: design.messageBox?.fontSize ?? 34,
      color: design.messageBox?.color ?? '#0F172A',
      align: design.messageBox?.align ?? 'center',
      fontFamily: design.messageBox?.fontFamily ?? 'Cairo',
      lineHeight: design.messageBox?.lineHeight ?? 1.4,
      pill: design.messageBox?.pill ?? true,
    },
    badge: {
      visible: design.badge?.visible ?? true,
      x: design.badge?.x ?? 0.06,
      y: design.badge?.y ?? 0.05,
      size: design.badge?.size ?? 1,
    },
    accent: {
      border: design.accent?.border ?? false,
      ribbon: design.accent?.ribbon ?? false,
      divider: design.accent?.divider ?? false,
    },
    footer: {
      visible: design.footer?.visible ?? true,
    },
  };
}

function clamp01(val: number, min = 0, max = 0.95): number {
  return Math.min(max, Math.max(min, Number(val.toFixed(4))));
}

export function DesignStudioPage({ eventId, onNavigate }: DesignStudioPageProps) {
  const { t, dir } = useI18n();
  const { api } = useAuth();

  const [detail, setDetail] = useState<EventDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [activeTypeId, setActiveTypeId] = useState<string>('');
  const [drafts, setDrafts] = useState<Record<string, DesignJson>>({});
  const [messageDrafts, setMessageDrafts] = useState<Record<string, string>>({});
  const [assets, setAssets] = useState<Record<string, LoadedAsset>>({});

  const [uploadingBg, setUploadingBg] = useState(false);
  const [savingDesign, setSavingDesign] = useState(false);
  const [copySourceId, setCopySourceId] = useState<string>('');

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [exportFormat, setExportFormat] = useState<ExportImageFormat>('jpeg');
  const [exportScope, setExportScope] = useState<'all' | 'selected'>('all');
  const [selectedTypeIds, setSelectedTypeIds] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const assetsRef = useRef<Record<string, LoadedAsset>>({});
  const dragRef = useRef<{
    target: 'qr' | 'qr-resize' | 'msg' | 'msg-resize' | 'badge';
    startX: number;
    startY: number;
    initX: number;
    initY: number;
    initSize: number;
  } | null>(null);

  const loadStudio = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getEvent(eventId);
      setDetail(res);
      const nextDrafts: Record<string, DesignJson> = {};
      const nextMsgs: Record<string, string> = {};
      for (const tp of res.types) {
        nextDrafts[tp.id] = withDefaults(tp.designJson);
        nextMsgs[tp.id] = tp.message ?? '';
      }
      setDrafts(nextDrafts);
      setMessageDrafts(nextMsgs);
      setActiveTypeId((prev) => prev || res.types[0]?.id || '');
      setSelectedTypeIds(res.types.map((tp) => tp.id));

      const loaded: Record<string, LoadedAsset> = {};
      await Promise.all(
        res.types.map(async (tp) => {
          const blob = await api.getDesignAsset(eventId, tp.id);
          if (blob) {
            const bitmap = await createImageBitmap(blob);
            loaded[tp.id] = { blob, bitmap };
          }
        })
      );
      setAssets(loaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setLoading(false);
    }
  }, [api, eventId, t]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadStudio();
      }
    });
    return () => {
      active = false;
    };
  }, [loadStudio]);

  const activeType: InvitationType | undefined = useMemo(
    () => detail?.types.find((tp) => tp.id === activeTypeId) ?? detail?.types[0],
    [detail, activeTypeId]
  );

  useEffect(() => {
    assetsRef.current = assets;
  }, [assets]);

  useEffect(() => {
    return () => {
      for (const entry of Object.values(assetsRef.current)) {
        entry.bitmap.close();
      }
    };
  }, []);

  const otherTypes = useMemo(
    () => (detail && activeType ? detail.types.filter((tp) => tp.id !== activeType.id) : []),
    [detail, activeType]
  );

  const effectiveCopySourceId = useMemo(
    () =>
      otherTypes.some((tp) => tp.id === copySourceId) ? copySourceId : (otherTypes[0]?.id ?? ''),
    [otherTypes, copySourceId]
  );

  const activeDesign = useMemo(
    () => withDefaults((activeType ? drafts[activeType.id] : undefined) ?? {}),
    [activeType, drafts]
  );

  const activeAsset = activeType ? assets[activeType.id] : undefined;
  const activeMessageOverride = activeType ? (messageDrafts[activeType.id] ?? '') : '';
  const effectiveMessage = activeMessageOverride.trim()
    ? activeMessageOverride
    : (detail?.event.message ?? '');

  // Live canvas render whenever active design or background changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !activeType || !activeAsset) {
      return;
    }
    let cancelled = false;
    void renderInvitation(
      activeDesign,
      activeAsset.bitmap,
      {
        token: 'sample_token_22_chars_12',
        number: 457,
        manualCode: '0457-ABCD',
        message: effectiveMessage,
        typeName: activeType.name,
        typeColor: activeType.color,
        typeKind: activeType.kind,
      },
      { canvas }
    ).then(() => {
      if (cancelled) return;
    });
    return () => {
      cancelled = true;
    };
  }, [activeDesign, activeAsset, activeType, effectiveMessage]);

  function updateActiveDesign(updater: (prev: ReturnType<typeof withDefaults>) => DesignJson) {
    if (!activeType) return;
    setDrafts((prev) => ({
      ...prev,
      [activeType.id]: updater(withDefaults(prev[activeType.id] ?? {})),
    }));
    setStatusMsg(null);
  }

  async function handleBackgroundUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !activeType) return;
    setUploadingBg(true);
    setError(null);
    setStatusMsg(null);
    try {
      const compressed = await downscaleImageForUpload(file);
      await api.uploadDesignAsset(eventId, activeType.id, compressed);
      const bitmap = await createImageBitmap(compressed);
      setAssets((prev) => {
        prev[activeType.id]?.bitmap.close();
        return { ...prev, [activeType.id]: { blob: compressed, bitmap } };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setUploadingBg(false);
      e.target.value = '';
    }
  }

  async function handleSaveDesign() {
    if (!activeType || savingDesign) return;
    setSavingDesign(true);
    setError(null);
    setStatusMsg(null);
    try {
      const updated = await api.updateType(eventId, activeType.id, {
        message: activeMessageOverride.trim() || null,
        designJson: activeDesign,
      });
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              types: prev.types.map((tp) =>
                tp.id === updated.type.id ? { ...tp, ...updated.type } : tp
              ),
            }
          : prev
      );
      setStatusMsg(t('designSavedMessage'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setSavingDesign(false);
    }
  }

  async function handleCopyDesign() {
    if (!activeType || !effectiveCopySourceId || effectiveCopySourceId === activeType.id) return;
    const sourceAsset = assets[effectiveCopySourceId];
    if (!sourceAsset) return;
    const sourceDesign = drafts[effectiveCopySourceId];
    if (sourceDesign) {
      setDrafts((prev) => ({ ...prev, [activeType.id]: withDefaults(sourceDesign) }));
    }
    try {
      setUploadingBg(true);
      await api.uploadDesignAsset(eventId, activeType.id, sourceAsset.blob);
      const bitmap = await createImageBitmap(sourceAsset.blob);
      setAssets((prev) => {
        prev[activeType.id]?.bitmap.close();
        return { ...prev, [activeType.id]: { blob: sourceAsset.blob, bitmap } };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorGeneric'));
    } finally {
      setUploadingBg(false);
    }
  }

  async function handlePreview() {
    if (!activeType || !activeAsset) return;
    const res = await renderInvitation(activeDesign, activeAsset.bitmap, {
      token: 'preview_token_22_chars_1',
      number: 1,
      manualCode: '0001-PRE1',
      message: effectiveMessage,
      typeName: activeType.name,
      typeColor: activeType.color,
      typeKind: activeType.kind,
    });
    const canvas = res.canvas as HTMLCanvasElement;
    setPreviewUrl(canvas.toDataURL('image/png'));
  }

  function isTypeComplete(tp: InvitationType): boolean {
    const d = drafts[tp.id];
    return Boolean(assets[tp.id] && d?.qr);
  }

  async function handleExport() {
    if (!detail || exporting) return;
    setError(null);
    setStatusMsg(null);

    const targets =
      exportScope === 'all'
        ? detail.types
        : detail.types.filter((tp) => selectedTypeIds.includes(tp.id));

    if (targets.length === 0) return;

    const incomplete = targets.filter((tp) => !isTypeComplete(tp));
    if (incomplete.length > 0) {
      setError(
        t('designExportIncompleteError', {
          types: incomplete.map((tp) => tp.name).join(', '),
        })
      );
      return;
    }

    const controller = new AbortController();
    exportAbortRef.current = controller;
    setExporting(true);
    setExportProgress(null);

    try {
      const groups = await Promise.all(
        targets.map(async (tp) => {
          const invitations = await api.listAllInvitations(eventId, tp.id);
          return {
            type: {
              ...tp,
              designJson: withDefaults(drafts[tp.id] ?? tp.designJson),
              message: messageDrafts[tp.id]?.trim() || null,
            },
            background: assets[tp.id]!.bitmap,
            invitations,
          };
        })
      );

      const parts = await exportInvitationsToZipParts(
        detail.event.title,
        detail.event.message,
        groups,
        exportFormat,
        {
          signal: controller.signal,
          onProgress: (p) => setExportProgress(p),
        }
      );

      for (const part of parts) {
        const url = URL.createObjectURL(part.blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = part.filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }

      setStatusMsg(t('designExportDone', { parts: parts.length }));
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatusMsg(t('designExportCancelled'));
      } else {
        setError(err instanceof Error ? err.message : t('errorGeneric'));
      }
    } finally {
      setExporting(false);
      exportAbortRef.current = null;
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const dx = (e.clientX - drag.startX) / rect.width;
    const dy = (e.clientY - drag.startY) / rect.height;

    updateActiveDesign((prev) => {
      if (drag.target === 'qr') {
        const maxQr = Math.max(0, 1 - prev.qr.size);
        return {
          ...prev,
          qr: {
            ...prev.qr,
            x: clamp01(drag.initX + dx, 0, maxQr),
            y: clamp01(drag.initY + dy, 0, maxQr),
          },
        };
      }
      if (drag.target === 'qr-resize') {
        return {
          ...prev,
          qr: { ...prev.qr, size: clamp01(drag.initSize + dx, 0.12, 0.85) },
        };
      }
      if (drag.target === 'msg') {
        return {
          ...prev,
          messageBox: {
            ...prev.messageBox,
            x: clamp01(drag.initX + dx, 0, Math.max(0, 1 - prev.messageBox.width)),
            y: clamp01(drag.initY + dy, 0, 0.92),
          },
        };
      }
      if (drag.target === 'msg-resize') {
        return {
          ...prev,
          messageBox: {
            ...prev.messageBox,
            width: clamp01(drag.initSize + dx, 0.2, Math.max(0.2, 1 - prev.messageBox.x)),
          },
        };
      }
      return {
        ...prev,
        badge: {
          ...prev.badge,
          x: clamp01(drag.initX + dx, 0, 0.92),
          y: clamp01(drag.initY + dy, 0, 0.92),
        },
      };
    });
  }

  if (loading && !detail) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        {t('loading')}
      </div>
    );
  }

  if (!detail || !activeType) {
    return null;
  }

  const msgDir = detectTextDirection(effectiveMessage, dir);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={() => onNavigate(`/events/${eventId}`)}
            className="mb-1 text-xs font-semibold text-blue-700 hover:underline"
          >
            {t('designBackToEvent')}
          </button>
          <h1 className="text-2xl font-bold text-slate-900">
            {t('designStudioTitle')} — {detail.event.title}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {activeAsset && (
            <button
              type="button"
              onClick={() => void handlePreview()}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              {t('designPreviewButton')}
            </button>
          )}
          <button
            type="button"
            disabled={savingDesign}
            onClick={() => void handleSaveDesign()}
            className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {savingDesign ? t('saving') : t('designSaveButton')}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          {statusMsg}
        </div>
      )}

      {/* Per-type tabs */}
      <div role="tablist" className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {detail.types.map((tp) => {
          const complete = isTypeComplete(tp);
          return (
            <button
              key={tp.id}
              type="button"
              role="tab"
              aria-selected={tp.id === activeType.id}
              onClick={() => {
                setActiveTypeId(tp.id);
                setStatusMsg(null);
              }}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                tp.id === activeType.id
                  ? 'border-blue-600 bg-blue-50 text-blue-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <TypeBadge kind={tp.kind} name={tp.name} color={tp.color} />
              {!complete && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-900">
                  {t('designIncompleteBadge')}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Main Editor Grid */}
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        {/* Interactive Preview Canvas */}
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => void handleBackgroundUpload(e)}
                className="sr-only"
              />
              {uploadingBg ? t('designUploadingBackground') : t('designUploadBackground')}
            </label>

            {otherTypes.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  aria-label={t('designCopyFromLabel')}
                  value={effectiveCopySourceId}
                  onChange={(e) => setCopySourceId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                >
                  {otherTypes.map((tp) => (
                    <option key={tp.id} value={tp.id}>
                      {tp.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!effectiveCopySourceId || !assets[effectiveCopySourceId] || uploadingBg}
                  onClick={() => void handleCopyDesign()}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  {t('designCopyButton')}
                </button>
              </div>
            )}
          </div>

          {!activeAsset ? (
            <div className="flex min-h-[360px] items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-600">
              {t('designNoBackgroundHint')}
            </div>
          ) : (
            <div
              ref={stageRef}
              onPointerMove={handlePointerMove}
              onPointerUp={() => {
                dragRef.current = null;
              }}
              onPointerLeave={() => {
                dragRef.current = null;
              }}
              className="relative mx-auto w-full max-w-[540px] touch-none select-none overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
            >
              <canvas ref={canvasRef} className="block h-auto w-full" />

              {/* Draggable/Resizable QR Handle (square) */}
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  dragRef.current = {
                    target: 'qr',
                    startX: e.clientX,
                    startY: e.clientY,
                    initX: activeDesign.qr.x,
                    initY: activeDesign.qr.y,
                    initSize: activeDesign.qr.size,
                  };
                }}
                style={{
                  left: `${activeDesign.qr.x * 100}%`,
                  top: `${activeDesign.qr.y * 100}%`,
                  width: `${activeDesign.qr.size * 100}%`,
                  aspectRatio: '1 / 1',
                }}
                className="absolute cursor-move border-2 border-dashed border-blue-600/80 bg-blue-500/5"
              >
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    dragRef.current = {
                      target: 'qr-resize',
                      startX: e.clientX,
                      startY: e.clientY,
                      initX: activeDesign.qr.x,
                      initY: activeDesign.qr.y,
                      initSize: activeDesign.qr.size,
                    };
                  }}
                  className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-full border border-white bg-blue-700"
                />
              </div>

              {/* Draggable/Resizable Message Handle */}
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  dragRef.current = {
                    target: 'msg',
                    startX: e.clientX,
                    startY: e.clientY,
                    initX: activeDesign.messageBox.x,
                    initY: activeDesign.messageBox.y,
                    initSize: activeDesign.messageBox.width,
                  };
                }}
                style={{
                  left: `${activeDesign.messageBox.x * 100}%`,
                  top: `${activeDesign.messageBox.y * 100}%`,
                  width: `${activeDesign.messageBox.width * 100}%`,
                  minHeight: '44px',
                }}
                className="absolute cursor-move border-2 border-dashed border-emerald-600/80 bg-emerald-500/5"
              >
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    dragRef.current = {
                      target: 'msg-resize',
                      startX: e.clientX,
                      startY: e.clientY,
                      initX: activeDesign.messageBox.x,
                      initY: activeDesign.messageBox.y,
                      initSize: activeDesign.messageBox.width,
                    };
                  }}
                  className="absolute top-1/2 -right-1.5 h-3.5 w-3.5 -translate-y-1/2 cursor-ew-resize rounded-full border border-white bg-emerald-700"
                />
              </div>

              {/* Draggable Chip Handle */}
              {activeDesign.badge.visible && (
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    dragRef.current = {
                      target: 'badge',
                      startX: e.clientX,
                      startY: e.clientY,
                      initX: activeDesign.badge.x ?? 0.06,
                      initY: activeDesign.badge.y ?? 0.05,
                      initSize: activeDesign.badge.size ?? 1,
                    };
                  }}
                  style={{
                    left: `${(activeDesign.badge.x ?? 0.06) * 100}%`,
                    top: `${(activeDesign.badge.y ?? 0.05) * 100}%`,
                    width: '84px',
                    height: '28px',
                  }}
                  className="absolute cursor-move rounded-full border-2 border-dashed border-amber-500/80"
                />
              )}
            </div>
          )}
        </div>

        {/* Inspector Controls */}
        <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5">
          {/* QR Controls */}
          <section className="space-y-2 border-b border-slate-100 pb-4">
            <h2 className="text-sm font-bold text-slate-900">{t('designQrSection')}</h2>
            <label className="block text-xs text-slate-700">
              {t('designQrSizeLabel')}: {Math.round(activeDesign.qr.size * 100)}%
              <input
                type="range"
                min={14}
                max={75}
                value={Math.round(activeDesign.qr.size * 100)}
                onChange={(e) =>
                  updateActiveDesign((p) => ({
                    ...p,
                    qr: { ...p.qr, size: Number(e.target.value) / 100 },
                  }))
                }
                className="mt-1 w-full"
              />
            </label>
            <p className="text-[11px] text-slate-500">{t('designQrRuleNote')}</p>
          </section>

          {/* Message & Typography */}
          <section className="space-y-3 border-b border-slate-100 pb-4">
            <h2 className="text-sm font-bold text-slate-900">{t('designMessageSection')}</h2>

            <div>
              <label
                htmlFor="type-msg-override"
                className="block text-xs font-medium text-slate-700"
              >
                {t('typeMessageOverrideLabel')}
              </label>
              <textarea
                id="type-msg-override"
                rows={3}
                dir={msgDir}
                value={activeMessageOverride}
                placeholder={t('typeMessageOverridePlaceholder')}
                onChange={(e) =>
                  setMessageDrafts((prev) => ({ ...prev, [activeType.id]: e.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="font-family" className="block text-xs font-medium text-slate-700">
                  {t('designFontFamilyLabel')}
                </label>
                <select
                  id="font-family"
                  value={activeDesign.messageBox.fontFamily ?? 'Cairo'}
                  onChange={(e) =>
                    updateActiveDesign((p) => ({
                      ...p,
                      messageBox: {
                        ...p.messageBox,
                        fontFamily: e.target.value as DesignFontFamily,
                      },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                >
                  {(['Cairo', 'Tajawal', 'Amiri'] as const).map((font) => (
                    <option key={font} value={font}>
                      {font}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="text-align" className="block text-xs font-medium text-slate-700">
                  {t('designTextAlignLabel')}
                </label>
                <select
                  id="text-align"
                  value={activeDesign.messageBox.align}
                  onChange={(e) =>
                    updateActiveDesign((p) => ({
                      ...p,
                      messageBox: {
                        ...p.messageBox,
                        align: e.target.value as 'start' | 'center' | 'end',
                      },
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                >
                  <option value="start">{t('designAlignStart')}</option>
                  <option value="center">{t('designAlignCenter')}</option>
                  <option value="end">{t('designAlignEnd')}</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <label className="block text-xs text-slate-700">
                {t('designFontSizeLabel')} ({activeDesign.messageBox.fontSize})
                <input
                  type="range"
                  min={14}
                  max={80}
                  value={activeDesign.messageBox.fontSize}
                  onChange={(e) =>
                    updateActiveDesign((p) => ({
                      ...p,
                      messageBox: { ...p.messageBox, fontSize: Number(e.target.value) },
                    }))
                  }
                  className="mt-1 w-full"
                />
              </label>

              <label className="block text-xs text-slate-700">
                {t('designLineHeightLabel')} ({activeDesign.messageBox.lineHeight ?? 1.4})
                <input
                  type="range"
                  min={10}
                  max={24}
                  value={Math.round((activeDesign.messageBox.lineHeight ?? 1.4) * 10)}
                  onChange={(e) =>
                    updateActiveDesign((p) => ({
                      ...p,
                      messageBox: { ...p.messageBox, lineHeight: Number(e.target.value) / 10 },
                    }))
                  }
                  className="mt-1 w-full"
                />
              </label>

              <label className="block text-xs text-slate-700">
                {t('designTextColorLabel')}
                <input
                  type="color"
                  value={activeDesign.messageBox.color}
                  onChange={(e) =>
                    updateActiveDesign((p) => ({
                      ...p,
                      messageBox: { ...p.messageBox, color: e.target.value.toUpperCase() },
                    }))
                  }
                  className="mt-1 block h-8 w-full cursor-pointer rounded border border-slate-300"
                />
              </label>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={Boolean(activeDesign.messageBox.pill)}
                onChange={(e) =>
                  updateActiveDesign((p) => ({
                    ...p,
                    messageBox: { ...p.messageBox, pill: e.target.checked },
                  }))
                }
              />
              <span>{t('designSoftPillToggle')}</span>
            </label>
          </section>

          {/* Chip & Accents & Footer */}
          <section className="space-y-2.5">
            <h2 className="text-sm font-bold text-slate-900">{t('designChipSection')}</h2>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={activeDesign.badge.visible}
                onChange={(e) =>
                  updateActiveDesign((p) => ({
                    ...p,
                    badge: { ...p.badge, visible: e.target.checked },
                  }))
                }
              />
              <span>{t('designChipVisibleToggle')}</span>
            </label>

            {activeDesign.badge.visible && (
              <label className="block text-xs text-slate-700">
                {t('designChipSizeLabel')} ({activeDesign.badge.size ?? 1}x)
                <input
                  type="range"
                  min={6}
                  max={18}
                  value={Math.round((activeDesign.badge.size ?? 1) * 10)}
                  onChange={(e) =>
                    updateActiveDesign((p) => ({
                      ...p,
                      badge: { ...p.badge, size: Number(e.target.value) / 10 },
                    }))
                  }
                  className="mt-1 w-full"
                />
              </label>
            )}

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={activeDesign.accent.border}
                onChange={(e) =>
                  updateActiveDesign((p) => ({
                    ...p,
                    accent: { ...p.accent, border: e.target.checked },
                  }))
                }
              />
              <span>{t('designAccentBorderToggle')}</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={activeDesign.accent.ribbon}
                onChange={(e) =>
                  updateActiveDesign((p) => ({
                    ...p,
                    accent: { ...p.accent, ribbon: e.target.checked },
                  }))
                }
              />
              <span>{t('designAccentRibbonToggle')}</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={activeDesign.accent.divider}
                onChange={(e) =>
                  updateActiveDesign((p) => ({
                    ...p,
                    accent: { ...p.accent, divider: e.target.checked },
                  }))
                }
              />
              <span>{t('designAccentDividerToggle')}</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs font-medium text-slate-800">
              <input
                type="checkbox"
                checked={activeDesign.footer.visible}
                onChange={(e) =>
                  updateActiveDesign((p) => ({
                    ...p,
                    footer: { visible: e.target.checked },
                  }))
                }
              />
              <span>{t('designFooterToggle')}</span>
            </label>
          </section>
        </div>
      </div>

      {/* Export Panel */}
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-bold text-slate-900">{t('designExportSection')}</h2>

        <div className="flex flex-wrap items-center gap-4">
          <div>
            <label htmlFor="export-format" className="block text-xs font-medium text-slate-700">
              {t('designExportFormatLabel')}
            </label>
            <select
              id="export-format"
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value as ExportImageFormat)}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="jpeg">{t('designExportFormatJpeg')}</option>
              <option value="png">{t('designExportFormatPng')}</option>
            </select>
          </div>

          <div className="flex items-center gap-4 pt-4 text-xs">
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="export-scope"
                checked={exportScope === 'all'}
                onChange={() => setExportScope('all')}
              />
              <span>{t('designExportScopeAll')}</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="export-scope"
                checked={exportScope === 'selected'}
                onChange={() => setExportScope('selected')}
              />
              <span>{t('designExportScopeSelected')}</span>
            </label>
          </div>
        </div>

        {exportScope === 'selected' && (
          <div className="flex flex-wrap gap-3">
            {detail.types.map((tp) => (
              <label key={tp.id} className="inline-flex cursor-pointer items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={selectedTypeIds.includes(tp.id)}
                  onChange={(e) =>
                    setSelectedTypeIds((prev) =>
                      e.target.checked ? [...prev, tp.id] : prev.filter((id) => id !== tp.id)
                    )
                  }
                />
                <TypeBadge kind={tp.kind} name={tp.name} color={tp.color} />
              </label>
            ))}
          </div>
        )}

        {exporting && exportProgress && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-blue-800">
              <span>
                {t('designExportingProgress', {
                  done: exportProgress.done,
                  total: exportProgress.total,
                  type: exportProgress.currentType,
                  part: exportProgress.partIndex,
                })}
              </span>
              <button
                type="button"
                onClick={() => exportAbortRef.current?.abort()}
                className="rounded border border-red-300 px-2.5 py-1 text-xs text-red-700 hover:bg-red-50"
              >
                {t('cancel')}
              </button>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full bg-blue-700 transition-all"
                style={{
                  width: `${exportProgress.total > 0 ? Math.round((exportProgress.done / exportProgress.total) * 100) : 0}%`,
                }}
              />
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleExport()}
          className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          {t('designExportButton')}
        </button>
      </section>

      {/* Preview Modal */}
      {previewUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="preview-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="preview-modal-title" className="text-base font-bold text-slate-900">
                {t('designPreviewModalTitle')}
              </h2>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-semibold"
              >
                {t('close')}
              </button>
            </div>
            <img
              src={previewUrl}
              alt={t('designPreviewModalTitle')}
              className="w-full rounded-xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}

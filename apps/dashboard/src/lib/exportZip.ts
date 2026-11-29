import type { Invitation, InvitationType } from '@invite/shared';
import { Zip, ZipPassThrough } from 'fflate';
import { slugifyTypeName } from './imageUtils.js';
import { renderInvitation, type CanvasLike } from './renderInvitation.js';

export type ExportImageFormat = 'jpeg' | 'png';

export const MAX_IMAGES_PER_ZIP = 150;

export interface ExportTypeInput {
  type: InvitationType;
  background: CanvasImageSource & { width: number; height: number };
  invitations: Invitation[];
}

export interface ExportProgress {
  done: number;
  total: number;
  currentType: string;
  partIndex: number;
}

export interface ExportZipPart {
  filename: string;
  blob: Blob;
  count: number;
}

async function encodeCanvas(canvas: CanvasLike, format: ExportImageFormat): Promise<Uint8Array> {
  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const quality = format === 'jpeg' ? 0.92 : undefined;

  if (typeof OffscreenCanvas !== 'undefined' && canvas instanceof OffscreenCanvas) {
    const blob = await canvas.convertToBlob({ type: mime, quality });
    return new Uint8Array(await blob.arrayBuffer());
  }
  const htmlCanvas = canvas as HTMLCanvasElement;
  const blob = await new Promise<Blob>((resolve, reject) => {
    htmlCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Canvas encoding failed'))),
      mime,
      quality
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export async function exportInvitationsToZipParts(
  eventTitle: string,
  eventMessage: string,
  groups: ExportTypeInput[],
  format: ExportImageFormat,
  options: {
    signal?: AbortSignal;
    onProgress?: (progress: ExportProgress) => void;
    chunkSize?: number;
    canvasFactory?: (width: number, height: number) => CanvasLike;
    encodeCanvasFn?: (canvas: CanvasLike, format: ExportImageFormat) => Promise<Uint8Array>;
  } = {}
): Promise<ExportZipPart[]> {
  const { signal, onProgress, chunkSize = 10, canvasFactory, encodeCanvasFn } = options;
  const total = groups.reduce((sum, g) => sum + g.invitations.length, 0);
  const ext = format === 'png' ? 'png' : 'jpg';
  const baseSlug = slugifyTypeName(eventTitle, 'invite');
  const parts: ExportZipPart[] = [];

  let done = 0;
  let partIndex = 1;
  let countInPart = 0;
  let chunks: Uint8Array[] = [];
  let zip: Zip | null = null;

  const startZip = () => {
    chunks = [];
    countInPart = 0;
    zip = new Zip((err, data, final) => {
      if (err) throw err;
      chunks.push(data);
      if (final) {
        // Handled on zip.end()
      }
    });
  };

  const finishZip = () => {
    if (!zip || countInPart === 0) return;
    zip.end();
    const blob = new Blob(chunks as BlobPart[], { type: 'application/zip' });
    parts.push({
      filename: `${baseSlug}_part${partIndex}.zip`,
      blob,
      count: countInPart,
    });
    partIndex += 1;
    chunks = [];
    zip = null;
  };

  startZip();

  for (const group of groups) {
    const typeSlug = slugifyTypeName(group.type.name, group.type.kind);
    const effectiveMessage = group.type.message?.trim() ? group.type.message : eventMessage;

    // Reuse one canvas per type to keep peak memory low across 800+ images
    const reusableCanvas: CanvasLike | undefined = canvasFactory
      ? canvasFactory(group.background.width, group.background.height)
      : typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(group.background.width, group.background.height)
        : typeof document !== 'undefined'
          ? Object.assign(document.createElement('canvas'), {
              width: group.background.width,
              height: group.background.height,
            })
          : undefined;

    for (let i = 0; i < group.invitations.length; i++) {
      if (signal?.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }

      const inv = group.invitations[i]!;
      const rendered = await renderInvitation(
        group.type.designJson,
        group.background,
        {
          token: inv.token,
          number: inv.number,
          manualCode: inv.manualCode,
          message: effectiveMessage,
          typeName: group.type.name,
          typeColor: group.type.color,
          typeKind: group.type.kind,
        },
        { canvas: reusableCanvas, skipFontLoad: Boolean(canvasFactory) }
      );

      const bytes = encodeCanvasFn
        ? await encodeCanvasFn(rendered.canvas, format)
        : await encodeCanvas(rendered.canvas, format);
      const padded = String(inv.number).padStart(4, '0');
      const entry = new ZipPassThrough(`${typeSlug}/${typeSlug}_${padded}.${ext}`);
      zip!.add(entry);
      entry.push(bytes, true);

      countInPart += 1;
      done += 1;
      onProgress?.({ done, total, currentType: group.type.name, partIndex });

      if (countInPart >= MAX_IMAGES_PER_ZIP) {
        finishZip();
        if (done < total) {
          startZip();
        }
      }

      if ((i + 1) % chunkSize === 0) {
        await yieldToMainThread();
      }
    }
  }

  finishZip();
  return parts;
}

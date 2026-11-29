import {
  isValidHex,
  normalizeHex,
  pickTextColor,
  type DesignJson,
  type InvitationTypeKind,
} from '@invite/shared';
import QRCode from 'qrcode';
import { detectTextDirection } from './typeValidation.js';

export interface RenderInvitationData {
  token: string;
  number: number;
  manualCode: string;
  message: string;
  typeName: string;
  typeColor: string;
  typeKind?: InvitationTypeKind;
}

export interface CanvasLike {
  width: number;
  height: number;
  getContext(contextId: '2d'): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
}

export interface RenderInvitationOptions {
  canvas?: CanvasLike;
  skipFontLoad?: boolean;
  fontLoader?: (fontSpec: string) => Promise<void>;
}

export interface RenderInvitationResult {
  canvas: CanvasLike;
  width: number;
  height: number;
  modulePx: number;
  quietModules: number;
}

function createTargetCanvas(width: number, height: number, provided?: CanvasLike): CanvasLike {
  if (provided) {
    if (provided.width !== width) provided.width = width;
    if (provided.height !== height) provided.height = height;
    return provided;
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(width, height);
  }
  const el = document.createElement('canvas');
  el.width = width;
  el.height = height;
  return el;
}

async function ensureFontLoaded(
  fontFamily: string,
  options?: RenderInvitationOptions
): Promise<void> {
  if (options?.skipFontLoad) {
    return;
  }
  const families = fontFamily === 'Cairo' ? ['Cairo'] : [fontFamily, 'Cairo'];
  const specs = families.flatMap((family) => [`400 24px "${family}"`, `700 24px "${family}"`]);
  if (options?.fontLoader) {
    await Promise.all(specs.map((s) => options.fontLoader!(s)));
    return;
  }
  const fontSet =
    typeof document !== 'undefined' && document.fonts
      ? document.fonts
      : typeof self !== 'undefined' && 'fonts' in self
        ? (self as unknown as { fonts: FontFaceSet }).fonts
        : null;
  if (fontSet && typeof fontSet.load === 'function') {
    try {
      await Promise.all(specs.map((s) => fontSet.load(s)));
    } catch {
      // Ignore font load errors in restricted environments
    }
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawTypeGlyph(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  kind: InvitationTypeKind,
  cx: number,
  cy: number,
  r: number,
  color: string
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  if (kind === 'regular') {
    ctx.arc(cx, cy, r * 0.85, 0, Math.PI * 2);
  } else if (kind === 'vip') {
    for (let i = 0; i < 10; i++) {
      const angle = (Math.PI / 5) * i - Math.PI / 2;
      const rad = i % 2 === 0 ? r : r * 0.45;
      const px = cx + Math.cos(angle) * rad;
      const py = cy + Math.sin(angle) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else {
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r, cy);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r, cy);
    ctx.closePath();
  }
  ctx.fill();
  ctx.restore();
}

export function wrapTextLines(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
          current = word;
        } else {
          // Single word wider than maxWidth: break by characters
          let slice = '';
          for (const ch of word) {
            if (ctx.measureText(slice + ch).width > maxWidth && slice) {
              lines.push(slice);
              slice = ch;
            } else {
              slice += ch;
            }
          }
          current = slice;
        }
      }
    }
    if (current) {
      lines.push(current);
    }
  }

  return lines;
}

export async function renderInvitation(
  typeDesign: DesignJson,
  backgroundBitmap: CanvasImageSource & { width: number; height: number },
  data: RenderInvitationData,
  options?: RenderInvitationOptions
): Promise<RenderInvitationResult> {
  const width = Math.max(1, backgroundBitmap.width);
  const height = Math.max(1, backgroundBitmap.height);
  const minDim = Math.min(width, height);
  const fontFamily = typeDesign.messageBox?.fontFamily ?? 'Cairo';

  await ensureFontLoaded(fontFamily, options);

  const canvas = createTargetCanvas(width, height, options?.canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D rendering context');
  }

  const safeTypeColor = isValidHex(data.typeColor) ? normalizeHex(data.typeColor) : '#1D4ED8';

  // 1. Background
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(backgroundBitmap, 0, 0, width, height);

  // 2. Accent overlays (border, ribbon, divider)
  const accent = typeDesign.accent;
  if (accent?.border) {
    ctx.save();
    const lw = Math.max(4, Math.round(minDim * 0.012));
    const inset = Math.round(lw * 1.5);
    ctx.strokeStyle = safeTypeColor;
    ctx.lineWidth = lw;
    ctx.strokeRect(inset, inset, width - inset * 2, height - inset * 2);
    ctx.restore();
  }
  if (accent?.ribbon) {
    ctx.save();
    ctx.fillStyle = safeTypeColor;
    ctx.fillRect(0, 0, width, Math.max(8, Math.round(height * 0.018)));
    ctx.restore();
  }
  if (accent?.divider) {
    ctx.save();
    const divY = typeDesign.qr
      ? Math.max(24, Math.round(typeDesign.qr.y * height - height * 0.025))
      : Math.round(height * 0.56);
    const divW = Math.round(width * 0.44);
    ctx.strokeStyle = safeTypeColor;
    ctx.lineWidth = Math.max(2, Math.round(minDim * 0.004));
    ctx.beginPath();
    ctx.moveTo((width - divW) / 2, divY);
    ctx.lineTo((width + divW) / 2, divY);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Type label chip (contrast >= 4.5:1 guaranteed via pickTextColor)
  const badge = typeDesign.badge;
  if (badge?.visible !== false) {
    ctx.save();
    const scale = badge?.size ?? 1;
    const chipFontPx = Math.max(14, Math.round(minDim * 0.026 * scale));
    ctx.font = `700 ${chipFontPx}px "${fontFamily}", sans-serif`;
    ctx.direction = detectTextDirection(data.typeName, 'rtl');
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    const textMetrics = ctx.measureText(data.typeName);
    const padX = Math.round(chipFontPx * 0.75);
    const padY = Math.round(chipFontPx * 0.42);
    const glyphR = Math.round(chipFontPx * 0.36);
    const gap = Math.round(chipFontPx * 0.45);
    const chipW = Math.ceil(padX * 2 + glyphR * 2 + gap + textMetrics.width);
    const chipH = Math.ceil(chipFontPx + padY * 2);
    const chipX = Math.round((badge?.x ?? 0.06) * width);
    const chipY = Math.round((badge?.y ?? 0.05) * height);

    const fg = pickTextColor(safeTypeColor);
    ctx.fillStyle = safeTypeColor;
    drawRoundedRect(ctx, chipX, chipY, chipW, chipH, chipH / 2);
    ctx.fill();

    drawTypeGlyph(
      ctx,
      data.typeKind ?? 'custom',
      chipX + padX + glyphR,
      chipY + chipH / 2,
      glyphR,
      fg
    );

    ctx.fillStyle = fg;
    ctx.fillText(data.typeName, chipX + padX + glyphR * 2 + gap, chipY + chipH / 2);
    ctx.restore();
  }

  // 4. Message box (measureText wrapping + auto RTL/LTR + optional soft pill)
  const msgBox = typeDesign.messageBox;
  if (msgBox && data.message.trim().length > 0) {
    ctx.save();
    const boxX = Math.round(msgBox.x * width);
    const boxY = Math.round(msgBox.y * height);
    const boxW = Math.max(60, Math.round(msgBox.width * width));
    const fontPx = Math.max(12, Math.round((msgBox.fontSize / 1000) * width));
    const lineHeightPx = Math.round(fontPx * (msgBox.lineHeight ?? 1.4));
    const dir = detectTextDirection(data.message, 'rtl');

    ctx.font = `400 ${fontPx}px "${fontFamily}", sans-serif`;
    ctx.direction = dir;
    ctx.textBaseline = 'top';

    const padX = msgBox.pill ? Math.round(fontPx * 0.7) : 0;
    const padY = msgBox.pill ? Math.round(fontPx * 0.5) : 0;
    const innerW = Math.max(40, boxW - padX * 2);
    const lines = wrapTextLines(ctx, data.message, innerW);
    const blockH = lines.length * lineHeightPx + padY * 2;

    if (msgBox.pill) {
      const isDarkText = pickTextColor(msgBox.color) === '#FFFFFF';
      ctx.fillStyle = isDarkText ? 'rgba(255, 255, 255, 0.85)' : 'rgba(15, 23, 42, 0.78)';
      drawRoundedRect(ctx, boxX, boxY, boxW, blockH, Math.round(fontPx * 0.55));
      ctx.fill();
    }

    ctx.fillStyle = msgBox.color;
    let drawX = boxX + padX;
    if (msgBox.align === 'center') {
      ctx.textAlign = 'center';
      drawX = boxX + boxW / 2;
    } else if (msgBox.align === 'start') {
      ctx.textAlign = dir === 'rtl' ? 'right' : 'left';
      drawX = dir === 'rtl' ? boxX + boxW - padX : boxX + padX;
    } else {
      ctx.textAlign = dir === 'rtl' ? 'left' : 'right';
      drawX = dir === 'rtl' ? boxX + padX : boxX + boxW - padX;
    }

    lines.forEach((line, idx) => {
      ctx.fillText(line, drawX, boxY + padY + idx * lineHeightPx);
    });
    ctx.restore();
  }

  // 5. Forced QR rules: vector squares, EC M, integer modulePx, >=4 module light plate, dark modules
  let modulePx = 0;
  const quietModules = 4;

  if (typeDesign.qr) {
    ctx.save();
    const qrObj = QRCode.create(data.token, { errorCorrectionLevel: 'M' });
    const moduleCount = qrObj.modules.size;
    const totalModules = moduleCount + quietModules * 2;
    const targetBoxPx = Math.max(totalModules * 2, Math.round(typeDesign.qr.size * width));
    modulePx = Math.max(2, Math.floor(targetBoxPx / totalModules));

    const platePx = modulePx * totalModules;
    const boxOriginX = Math.round(typeDesign.qr.x * width);
    const boxOriginY = Math.round(typeDesign.qr.y * height);
    const plateX = boxOriginX + Math.floor((targetBoxPx - platePx) / 2);
    const plateY = boxOriginY + Math.floor((targetBoxPx - platePx) / 2);

    // Light plate
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(plateX, plateY, platePx, platePx);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.strokeRect(plateX, plateY, platePx, platePx);

    // Dark modules (never typeColor)
    ctx.fillStyle = '#0F172A';
    const qrStartX = plateX + quietModules * modulePx;
    const qrStartY = plateY + quietModules * modulePx;
    const modData = qrObj.modules.data;
    for (let r = 0; r < moduleCount; r++) {
      for (let c = 0; c < moduleCount; c++) {
        if (modData[r * moduleCount + c]) {
          ctx.fillRect(qrStartX + c * modulePx, qrStartY + r * modulePx, modulePx, modulePx);
        }
      }
    }

    // Number (#0457) + manual code beneath QR on a crisp light pill
    const numLabel = `#${String(data.number).padStart(4, '0')}`;
    const caption = `${numLabel}  •  ${data.manualCode}`;
    const capFontPx = Math.max(12, Math.round(platePx * 0.085));
    ctx.font = `700 ${capFontPx}px "Cairo", monospace`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const capW = Math.max(platePx, Math.ceil(ctx.measureText(caption).width + capFontPx * 1.2));
    const capH = Math.ceil(capFontPx * 1.65);
    const capX = plateX + Math.round((platePx - capW) / 2);
    const capY = plateY + platePx + Math.max(4, Math.round(modulePx * 1.2));

    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    drawRoundedRect(ctx, capX, capY, capW, capH, Math.round(capH / 2));
    ctx.fill();
    ctx.fillStyle = '#0F172A';
    ctx.fillText(caption, capX + capW / 2, capY + capH / 2);
    ctx.restore();
  }

  // 6. "Powered by دعوة-Invite" footer (default ON)
  if (typeDesign.footer?.visible !== false) {
    ctx.save();
    const footerPx = Math.max(11, Math.round(minDim * 0.018));
    const footerText = 'Powered by دعوة-Invite';
    ctx.font = `400 ${footerPx}px "Cairo", sans-serif`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const textW = Math.ceil(ctx.measureText(footerText).width + footerPx * 1.4);
    const pillH = Math.ceil(footerPx * 1.7);
    const pillX = Math.round((width - textW) / 2);
    const pillY = Math.max(0, height - pillH - Math.round(height * 0.015));

    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    drawRoundedRect(ctx, pillX, pillY, textW, pillH, pillH / 2);
    ctx.fill();
    ctx.fillStyle = '#1E293B';
    ctx.fillText(footerText, width / 2, pillY + pillH / 2);
    ctx.restore();
  }

  return { canvas, width, height, modulePx, quietModules };
}

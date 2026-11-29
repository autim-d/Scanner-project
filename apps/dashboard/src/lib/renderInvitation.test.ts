import {
  contrastRatio,
  DEFAULT_TYPE_COLORS,
  MIN_TEXT_CONTRAST,
  PALETTE_COLORS,
  pickTextColor,
  type DesignJson,
  type Invitation,
  type InvitationType,
} from '@invite/shared';
import { createCanvas, loadImage, type Canvas } from '@napi-rs/canvas';
import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import { exportInvitationsToZipParts, MAX_IMAGES_PER_ZIP } from './exportZip.js';
import { slugifyTypeName } from './imageUtils.js';
import { renderInvitation, wrapTextLines, type CanvasLike } from './renderInvitation.js';

function makeSolidBackground(width: number, height: number, hex: string): Canvas {
  const c = createCanvas(width, height);
  const ctx = c.getContext('2d');
  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, width, height);
  return c;
}

function decodeQrFromCanvas(canvas: Canvas): string | null {
  const ctx = canvas.getContext('2d');
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const result = jsQR(imgData.data, canvas.width, canvas.height);
  return result?.data ?? null;
}

async function downscaleAndReencodeJpeg70(canvas: Canvas, targetWidth = 1080): Promise<Canvas> {
  const scale = targetWidth / canvas.width;
  const targetHeight = Math.round(canvas.height * scale);
  const scaled = createCanvas(targetWidth, targetHeight);
  const sCtx = scaled.getContext('2d');
  sCtx.drawImage(canvas, 0, 0, targetWidth, targetHeight);

  const jpegBuf = scaled.toBuffer('image/jpeg', 70);
  const reloaded = await loadImage(jpegBuf);
  const out = createCanvas(targetWidth, targetHeight);
  out.getContext('2d').drawImage(reloaded, 0, 0);
  return out;
}

const SAMPLE_DESIGN: DesignJson = {
  qr: { x: 0.32, y: 0.58, size: 0.36 },
  messageBox: {
    x: 0.08,
    y: 0.16,
    width: 0.84,
    fontSize: 34,
    color: '#0F172A',
    align: 'center',
    fontFamily: 'Cairo',
    lineHeight: 1.45,
    pill: true,
  },
  badge: { visible: true, x: 0.06, y: 0.04, size: 1 },
  accent: { border: true, ribbon: true, divider: true },
  footer: { visible: true },
};

describe('renderInvitation & Stage 4 acceptance', () => {
  it('enforces chip text contrast >= 4.5:1 for all default and palette colors', () => {
    const allColors = [DEFAULT_TYPE_COLORS.regular, DEFAULT_TYPE_COLORS.vip, ...PALETTE_COLORS];
    for (const color of allColors) {
      const fg = pickTextColor(color);
      expect(contrastRatio(color, fg)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    }
  });

  it('renders 10 invitations per type on light & dark backgrounds and decodes QR via jsQR before & after 1080px JPEG q70 compression', async () => {
    const types = [
      { kind: 'regular' as const, name: 'Regular', color: DEFAULT_TYPE_COLORS.regular },
      { kind: 'vip' as const, name: 'VIP', color: DEFAULT_TYPE_COLORS.vip },
      { kind: 'custom' as const, name: 'إعلام', color: PALETTE_COLORS[0]! },
    ];

    const lightBg = makeSolidBackground(1600, 2000, '#F8FAFC');
    const darkBg = makeSolidBackground(1600, 2000, '#0F172A');

    for (const bg of [lightBg, darkBg]) {
      for (const tp of types) {
        for (let i = 1; i <= 10; i++) {
          const token = `tok_${tp.kind}_${String(i).padStart(2, '0')}_1234567890`.slice(0, 22);
          const canvas = createCanvas(1600, 2000);
          const res = await renderInvitation(
            SAMPLE_DESIGN,
            bg as unknown as CanvasImageSource & { width: number; height: number },
            {
              token,
              number: i,
              manualCode: `${String(i).padStart(4, '0')}-ABCD`,
              message: 'يسرنا دعوتكم لحضور حفل التخرج\nWelcome to Graduation 2026',
              typeName: tp.name,
              typeColor: tp.color,
              typeKind: tp.kind,
            },
            { canvas: canvas as unknown as CanvasLike, skipFontLoad: true }
          );

          expect(Number.isInteger(res.modulePx)).toBe(true);
          expect(res.quietModules).toBeGreaterThanOrEqual(4);
          expect(decodeQrFromCanvas(canvas)).toBe(token);

          const compressed = await downscaleAndReencodeJpeg70(canvas, 1080);
          expect(decodeQrFromCanvas(compressed)).toBe(token);
        }
      }
    }
  }, 30_000);

  it('wraps long Arabic (6+ lines) and mixed Arabic/English messages with measureText and Arabic type slugging', async () => {
    const bg = makeSolidBackground(1200, 1600, '#FFFFFF');
    const canvas = createCanvas(1200, 1600);
    const ctx = canvas.getContext('2d');
    ctx.font = '36px sans-serif';

    const longArabic =
      'بسم الله الرحمن الرحيم يسعدنا ويشرفنا دعوتكم لحضور حفل التخرج السنوي لعام ألفين وستة وعشرين في القاعة الكبرى بمركز المؤتمرات الدولي وذلك بحضور نخبة من الضيوف الكرام وأولياء الأمور الأعزاء مع أطيب التمنيات بالتوفيق والنجاح الدائم للجميع ونتمنى لكم أوقاتاً سعيدة ومباركة';
    const lines = wrapTextLines(ctx as unknown as CanvasRenderingContext2D, longArabic, 550);
    expect(lines.length).toBeGreaterThanOrEqual(6);

    const mixedMsg = 'أهلاً بكم في حفل Graduation 2026 — البوابة الرئيسية Gate A';
    const token = 'mixed_arabic_tok_12345';
    await renderInvitation(
      SAMPLE_DESIGN,
      bg as unknown as CanvasImageSource & { width: number; height: number },
      {
        token,
        number: 457,
        manualCode: '0457-K9M2',
        message: mixedMsg,
        typeName: 'كبار الشخصيات',
        typeColor: '#EAB308',
        typeKind: 'vip',
      },
      { canvas: canvas as unknown as CanvasLike, skipFontLoad: true }
    );

    expect(decodeQrFromCanvas(canvas)).toBe(token);
    expect(slugifyTypeName('إعلام وصحافة')).toBe('ialam_wshafa');
    expect(slugifyTypeName('../../etc/passwd')).toBe('etc_passwd');
  });

  it('exports 800 invitations across 3 types into <=150-image ZIP parts without crashing', async () => {
    const bg = makeSolidBackground(1080, 1350, '#F1F5F9');
    const makeInvs = (typeId: string, start: number, count: number): Invitation[] =>
      Array.from({ length: count }, (_, idx) => ({
        id: start + idx,
        eventId: '11111111-1111-4111-8111-111111111111',
        typeId,
        number: start + idx,
        token: `tok_${String(start + idx).padStart(4, '0')}_abcdefghijklm`.slice(0, 22),
        tokenHash: 'a'.repeat(64),
        manualCode: `${String(start + idx).padStart(4, '0')}-ABCD`,
        manualHash: 'b'.repeat(64),
        label: null,
        status: 'unused',
        usedAt: null,
        usedByScanner: null,
        createdAt: '2026-11-29T00:00:00Z',
      }));

    const tReg: InvitationType = {
      id: '22222222-2222-4222-8222-222222222222',
      eventId: '11111111-1111-4111-8111-111111111111',
      kind: 'regular',
      name: 'Regular',
      color: '#1D4ED8',
      seatingHint: null,
      message: null,
      designJson: SAMPLE_DESIGN,
      sortOrder: 0,
      createdAt: '2026-11-29T00:00:00Z',
    };
    const tVip: InvitationType = {
      ...tReg,
      id: '3333',
      kind: 'vip',
      name: 'VIP',
      color: '#EAB308',
    };
    const tCustom: InvitationType = {
      ...tReg,
      id: '4444',
      kind: 'custom',
      name: 'إعلام',
      color: '#059669',
    };

    const startMs = performance.now();
    const parts = await exportInvitationsToZipParts(
      'Graduation 2026',
      'Welcome to Graduation 2026',
      [
        {
          type: tReg,
          background: bg as unknown as CanvasImageSource & { width: number; height: number },
          invitations: makeInvs(tReg.id, 1, 650),
        },
        {
          type: tVip,
          background: bg as unknown as CanvasImageSource & { width: number; height: number },
          invitations: makeInvs(tVip.id, 651, 100),
        },
        {
          type: tCustom,
          background: bg as unknown as CanvasImageSource & { width: number; height: number },
          invitations: makeInvs(tCustom.id, 751, 50),
        },
      ],
      'jpeg',
      {
        chunkSize: 50,
        canvasFactory: (w, h) => createCanvas(w, h) as unknown as CanvasLike,
        encodeCanvasFn: async (c, fmt) => {
          const native = c as unknown as Canvas;
          return fmt === 'png'
            ? new Uint8Array(native.toBuffer('image/png'))
            : new Uint8Array(native.toBuffer('image/jpeg', 92));
        },
      }
    );
    const elapsedMs = Math.round(performance.now() - startMs);
    const rssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
    console.info(
      `[800-image export benchmark] time=${elapsedMs}ms, rss=${rssMb}MB, parts=${parts.length}`
    );

    expect(parts.length).toBe(6); // ceil(800 / 150) = 6
    expect(parts.every((p) => p.count <= MAX_IMAGES_PER_ZIP)).toBe(true);
    expect(parts.reduce((s, p) => s + p.count, 0)).toBe(800);
  }, 60_000);
});

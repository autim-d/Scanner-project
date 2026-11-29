import { z } from 'zod';
import {
  contrastRatio,
  DELTA_E_THRESHOLD,
  deltaE76,
  isValidHex,
  MIN_TEXT_CONTRAST,
  normalizeHex,
  pickTextColor,
} from './colors.js';

export const MAX_TYPES_PER_EVENT = 8;
export const MAX_INVITATIONS_PER_REQUEST = 400;
export const MAX_SYNC_EVENTS_PER_REQUEST = 100;
export const MAX_DESIGN_ASSET_BYTES = 1_572_864; // 1.5 MiB

export const EventStatusSchema = z.enum(['draft', 'active', 'archived']);
export const InvitationTypeKindSchema = z.enum(['regular', 'vip', 'custom']);
export const InvitationStatusSchema = z.enum(['unused', 'used']);
export const ScanResultSchema = z.enum(['VALID', 'ALREADY_USED', 'INVALID', 'MANUAL_VALID']);

export const HexColorSchema = z
  .string()
  .refine(isValidHex, { message: 'Color must be a valid #RRGGBB hex string' })
  .transform((val) => normalizeHex(val))
  .refine((val) => contrastRatio(val, pickTextColor(val)) >= MIN_TEXT_CONTRAST, {
    message: 'Color must achieve at least 4.5:1 text contrast with black or white',
  });

export const TypeNameSchema = z
  .string()
  .trim()
  .min(1, 'Type name must be at least 1 character')
  .max(30, 'Type name must be at most 30 characters');

export const TokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{22}$/, 'Token must be a 22-character base64url string');

export const Sha256HexSchema = z
  .string()
  .regex(/^[0-9a-f]{64}$/, 'Hash must be 64 lowercase hexadecimal characters');

export const ManualCodeSchema = z
  .string()
  .regex(/^[0-9]{4,}-[0-9A-HJKMNP-TV-Z]{4}$/, 'Manual code must match NNNN-XXXX Crockford format');

export const MAX_DESIGN_JSON_BYTES = 4096;

export const DesignFontFamilySchema = z.enum(['Cairo', 'Tajawal', 'Amiri']);
export type DesignFontFamily = z.infer<typeof DesignFontFamilySchema>;

export const DesignJsonSchema = z
  .object({
    qr: z
      .object({
        x: z.number().min(0).max(1),
        y: z.number().min(0).max(1),
        size: z.number().gt(0).max(1),
      })
      .strict()
      .optional(),
    messageBox: z
      .object({
        x: z.number().min(0).max(1),
        y: z.number().min(0).max(1),
        width: z.number().gt(0).max(1),
        fontSize: z.number().min(8).max(120),
        color: HexColorSchema,
        align: z.enum(['start', 'center', 'end']).default('center'),
        fontFamily: DesignFontFamilySchema.default('Cairo').optional(),
        lineHeight: z.number().min(1).max(2.5).default(1.4).optional(),
        pill: z.boolean().default(false).optional(),
      })
      .strict()
      .optional(),
    badge: z
      .object({
        visible: z.boolean().default(true),
        x: z.number().min(0).max(1).optional(),
        y: z.number().min(0).max(1).optional(),
        size: z.number().min(0.5).max(2).default(1).optional(),
      })
      .strict()
      .optional(),
    accent: z
      .object({
        border: z.boolean().default(false),
        ribbon: z.boolean().default(false),
        divider: z.boolean().default(false),
      })
      .strict()
      .optional(),
    footer: z
      .object({
        visible: z.boolean().default(true),
      })
      .strict()
      .optional(),
    extra: z
      .record(
        z.string().max(64),
        z.union([z.string().max(256), z.number().finite(), z.boolean(), z.null()])
      )
      .refine((val) => Object.keys(val).length <= 16, {
        message: 'Design extra metadata may have at most 16 keys',
      })
      .optional(),
  })
  .strict()
  .refine((val) => JSON.stringify(val).length <= MAX_DESIGN_JSON_BYTES, {
    message: `Design JSON must be at most ${MAX_DESIGN_JSON_BYTES} bytes`,
  });

// --- Entities matching D1 schema ---

export const EventSchema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(120),
  message: z.string().max(1000),
  seatsPerInvitation: z.number().int().min(1).max(20).default(1),
  status: EventStatusSchema,
  createdAt: z.string().min(1),
});

export const InvitationTypeSchema = z.object({
  id: z.uuid(),
  eventId: z.uuid(),
  kind: InvitationTypeKindSchema,
  name: TypeNameSchema,
  color: HexColorSchema,
  seatingHint: z.string().trim().max(120).nullable(),
  message: z.string().max(1000).nullable(),
  designJson: DesignJsonSchema,
  sortOrder: z.number().int().min(0),
  createdAt: z.string().min(1),
});

export const InvitationSchema = z.object({
  id: z.number().int().positive(),
  eventId: z.uuid(),
  typeId: z.uuid(),
  number: z.number().int().positive(),
  token: TokenSchema,
  tokenHash: Sha256HexSchema,
  manualCode: ManualCodeSchema,
  manualHash: Sha256HexSchema,
  label: z.string().trim().max(120).nullable(),
  status: InvitationStatusSchema,
  usedAt: z.string().min(1).nullable(),
  usedByScanner: z.uuid().nullable(),
  createdAt: z.string().min(1),
});

export const ScannerSchema = z.object({
  id: z.uuid(),
  eventId: z.uuid(),
  name: z.string().trim().min(1).max(60),
  keyHash: Sha256HexSchema,
  createdAt: z.string().min(1),
  revokedAt: z.string().min(1).nullable(),
});

export const ScanEventSchema = z.object({
  id: z.uuid(),
  eventId: z.uuid(),
  scannerId: z.uuid(),
  tokenHash: Sha256HexSchema,
  result: ScanResultSchema,
  scannedAt: z.string().min(1),
  receivedAt: z.string().min(1),
});

export const DesignAssetMetaSchema = z.object({
  typeId: z.uuid(),
  eventId: z.uuid(),
  mime: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  byteSize: z.number().int().min(1).max(MAX_DESIGN_ASSET_BYTES),
});

export const AdminAuditSchema = z.object({
  id: z.uuid(),
  eventId: z.uuid(),
  action: z.string().min(1).max(80),
  detail: z.string().max(2000),
  at: z.string().min(1),
});

// --- Invitation type validation rules ---

export const CreateInvitationTypeItemSchema = z
  .object({
    kind: InvitationTypeKindSchema,
    name: TypeNameSchema,
    color: HexColorSchema,
    seatingHint: z
      .string()
      .trim()
      .max(120)
      .transform((v) => (v === '' ? undefined : v))
      .optional(),
    count: z.number().int().min(0).max(MAX_INVITATIONS_PER_REQUEST),
  })
  .strict();

export const InvitationTypesArraySchema = z
  .array(CreateInvitationTypeItemSchema)
  .min(1, 'At least 1 invitation type is required')
  .max(MAX_TYPES_PER_EVENT, `At most ${MAX_TYPES_PER_EVENT} invitation types are allowed`)
  .superRefine((types, ctx) => {
    let regularCount = 0;
    let vipCount = 0;
    const seenNames = new Map<string, number>();
    const seenColors = new Map<string, number>();

    for (let i = 0; i < types.length; i += 1) {
      const item = types[i]!;

      if (item.kind === 'regular') {
        regularCount += 1;
        if (regularCount > 1) {
          ctx.addIssue({
            code: 'custom',
            path: [i, 'kind'],
            message: 'At most one Regular type is allowed per event',
          });
        }
      } else if (item.kind === 'vip') {
        vipCount += 1;
        if (vipCount > 1) {
          ctx.addIssue({
            code: 'custom',
            path: [i, 'kind'],
            message: 'At most one VIP type is allowed per event',
          });
        }
      }

      const lowerName = item.name.trim().toLowerCase();
      if (seenNames.has(lowerName)) {
        ctx.addIssue({
          code: 'custom',
          path: [i, 'name'],
          message: `Duplicate invitation type name "${item.name}" (case-insensitive)`,
        });
      } else {
        seenNames.set(lowerName, i);
      }

      const upperColor = item.color.toUpperCase();
      if (seenColors.has(upperColor)) {
        ctx.addIssue({
          code: 'custom',
          path: [i, 'color'],
          message: `Duplicate invitation type color "${upperColor}"`,
        });
      } else {
        for (const [prevColor] of seenColors) {
          if (deltaE76(upperColor, prevColor) < DELTA_E_THRESHOLD) {
            ctx.addIssue({
              code: 'custom',
              path: [i, 'color'],
              message: `Color "${upperColor}" is too visually close to "${prevColor}" (CIE76 delta-E < ${DELTA_E_THRESHOLD})`,
            });
            break;
          }
        }
        seenColors.set(upperColor, i);
      }
    }
  });

// --- API contract schemas ---

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
  }),
});

export const HealthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.literal('invite-api'),
  timestamp: z.string().min(1),
});

export const CreateEventRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    message: z.string().max(1000).default(''),
    seatsPerInvitation: z.number().int().min(1).max(20).default(1),
    types: InvitationTypesArraySchema,
  })
  .strict()
  .refine(
    (data) => data.types.reduce((sum, t) => sum + t.count, 0) <= MAX_INVITATIONS_PER_REQUEST,
    {
      message: `At most ${MAX_INVITATIONS_PER_REQUEST} invitations can be created in a single request; use POST /api/events/:id/invitations to append more`,
    }
  );

export const UpdateEventRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    message: z.string().max(1000).optional(),
    seatsPerInvitation: z.number().int().min(1).max(20).optional(),
    status: EventStatusSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const EventTypeStatsSchema = InvitationTypeSchema.extend({
  totalCount: z.number().int().min(0),
  usedCount: z.number().int().min(0),
});

export const EventScannerStatsSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  createdAt: z.string().min(1),
  revokedAt: z.string().min(1).nullable(),
  scanCount: z.number().int().min(0),
});

export const EventDetailResponseSchema = z.object({
  event: EventSchema,
  stats: z.object({
    total: z.number().int().min(0),
    used: z.number().int().min(0),
    unused: z.number().int().min(0),
  }),
  types: z.array(EventTypeStatsSchema),
  scanners: z.array(EventScannerStatsSchema),
});

export const CreateCustomTypeRequestSchema = z
  .object({
    kind: z.literal('custom'),
    name: TypeNameSchema,
    color: HexColorSchema,
    seatingHint: z
      .string()
      .trim()
      .max(120)
      .transform((v) => (v === '' ? undefined : v))
      .optional(),
    count: z.number().int().min(0).max(MAX_INVITATIONS_PER_REQUEST),
  })
  .strict();

export const UpdateTypeRequestSchema = z
  .object({
    name: TypeNameSchema.optional(),
    color: HexColorSchema.optional(),
    seatingHint: z
      .string()
      .trim()
      .max(120)
      .nullable()
      .transform((v) => (v === '' ? null : v))
      .optional(),
    message: z.string().max(1000).nullable().optional(),
    designJson: DesignJsonSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for type update',
  });

export const AppendInvitationsRequestSchema = z
  .object({
    typeId: z.uuid(),
    count: z.number().int().min(1).max(MAX_INVITATIONS_PER_REQUEST),
  })
  .strict();

export const ListInvitationsQuerySchema = z.object({
  typeId: z.uuid().optional(),
  cursor: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const UpdateInvitationRequestSchema = z
  .object({
    label: z.string().trim().max(120).nullable().optional(),
    status: InvitationStatusSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for invitation update',
  });

export const CreateScannerRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
  })
  .strict();

export const CreateScannerResponseSchema = z.object({
  scanner: ScannerSchema.omit({ keyHash: true }),
  key: z.string().min(16),
});

export const ExportCsvQuerySchema = z.object({
  includeTokens: z.enum(['true', 'false']).optional().default('false'),
});

export const PurgeEventRequestSchema = z
  .object({
    confirm: z.literal(true),
  })
  .strict();

export const PurgeEventResponseSchema = z.object({
  purgedInvitations: z.number().int().min(0),
  purgedScanEvents: z.number().int().min(0),
});

// --- Scanner contract ---

export const ScannerTypeSummarySchema = z.object({
  id: z.uuid(),
  name: TypeNameSchema,
  color: HexColorSchema,
  kind: InvitationTypeKindSchema,
  seatingHint: z.string().nullable(),
});

export const ScannerManifestQuerySchema = z.object({
  cursor: z.string().optional(),
});

export const ScannerManifestInvitationSchema = z.object({
  number: z.number().int().positive(),
  typeId: z.uuid(),
  token_hash: Sha256HexSchema,
  manual_hash: Sha256HexSchema,
  used_at: z.string().nullable(),
});

export const ScannerManifestResponseSchema = z.object({
  event: EventSchema.pick({
    id: true,
    title: true,
    seatsPerInvitation: true,
    status: true,
  }),
  types: z.array(ScannerTypeSummarySchema),
  invitations: z.array(ScannerManifestInvitationSchema),
  cursor: z.string().nullable(),
});

export const ScannerSyncEventInputSchema = z
  .object({
    id: z.uuid(),
    token_hash: Sha256HexSchema,
    result: ScanResultSchema,
    scanned_at: z.string().min(1),
  })
  .strict();

export const ScannerSyncRequestSchema = z
  .object({
    deviceId: z.string().trim().min(1).max(120),
    cursor: z.string().nullable().optional(),
    events: z.array(ScannerSyncEventInputSchema).max(MAX_SYNC_EVENTS_PER_REQUEST),
  })
  .strict();

export const ScannerSyncDuplicateSchema = z.object({
  number: z.number().int().positive(),
  typeId: z.uuid(),
  firstScannedAt: z.string().min(1),
  firstScanner: z.string().min(1),
});

export const ScannerSyncResponseSchema = z.object({
  accepted: z.array(z.uuid()),
  duplicates: z.array(ScannerSyncDuplicateSchema),
  delta: z.array(ScannerManifestInvitationSchema),
  types: z.array(ScannerTypeSummarySchema),
  cursor: z.string().nullable(),
});

// --- Inferred TypeScript types ---

export type EventStatus = z.infer<typeof EventStatusSchema>;
export type InvitationTypeKind = z.infer<typeof InvitationTypeKindSchema>;
export type InvitationStatus = z.infer<typeof InvitationStatusSchema>;
export type ScanResult = z.infer<typeof ScanResultSchema>;
export type DesignJson = z.infer<typeof DesignJsonSchema>;

export type Event = z.infer<typeof EventSchema>;
export type InvitationType = z.infer<typeof InvitationTypeSchema>;
export type Invitation = z.infer<typeof InvitationSchema>;
export type Scanner = z.infer<typeof ScannerSchema>;
export type ScanEvent = z.infer<typeof ScanEventSchema>;
export type DesignAssetMeta = z.infer<typeof DesignAssetMetaSchema>;
export type AdminAudit = z.infer<typeof AdminAuditSchema>;

export type ApiError = z.infer<typeof ApiErrorSchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
export type CreateEventRequest = z.infer<typeof CreateEventRequestSchema>;
export type UpdateEventRequest = z.infer<typeof UpdateEventRequestSchema>;
export type EventDetailResponse = z.infer<typeof EventDetailResponseSchema>;
export type CreateCustomTypeRequest = z.infer<typeof CreateCustomTypeRequestSchema>;
export type UpdateTypeRequest = z.infer<typeof UpdateTypeRequestSchema>;
export type AppendInvitationsRequest = z.infer<typeof AppendInvitationsRequestSchema>;
export type UpdateInvitationRequest = z.infer<typeof UpdateInvitationRequestSchema>;
export type CreateScannerRequest = z.infer<typeof CreateScannerRequestSchema>;
export type CreateScannerResponse = z.infer<typeof CreateScannerResponseSchema>;
export type PurgeEventRequest = z.infer<typeof PurgeEventRequestSchema>;
export type ScannerManifestResponse = z.infer<typeof ScannerManifestResponseSchema>;
export type ScannerSyncRequest = z.infer<typeof ScannerSyncRequestSchema>;
export type ScannerSyncResponse = z.infer<typeof ScannerSyncResponseSchema>;

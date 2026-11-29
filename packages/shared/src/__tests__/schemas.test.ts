import { describe, expect, it } from 'vitest';
import { DEFAULT_TYPE_COLORS, PALETTE_COLORS } from '../colors.js';
import {
  ApiErrorSchema,
  CreateCustomTypeRequestSchema,
  CreateEventRequestSchema,
  HealthResponseSchema,
  ScannerManifestResponseSchema,
  ScannerSyncRequestSchema,
} from '../schemas.js';

describe('schemas', () => {
  const validBase = {
    title: 'Graduation 2026',
    message: 'Welcome to the ceremony',
    seatsPerInvitation: 1,
  };

  it('accepts a valid event with Regular, VIP, and custom types', () => {
    const parsed = CreateEventRequestSchema.safeParse({
      ...validBase,
      types: [
        {
          kind: 'regular',
          name: 'Regular',
          color: DEFAULT_TYPE_COLORS.regular,
          count: 500,
        },
        {
          kind: 'vip',
          name: 'VIP',
          color: DEFAULT_TYPE_COLORS.vip,
          seatingHint: 'Front rows, left',
          count: 100,
        },
        {
          kind: 'custom',
          name: 'Press',
          color: PALETTE_COLORS[0]!,
          count: 20,
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects zero types', () => {
    const parsed = CreateEventRequestSchema.safeParse({
      ...validBase,
      types: [],
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects 9 types (exceeds max 8)', () => {
    const types = Array.from({ length: 9 }, (_, i) => ({
      kind: 'custom' as const,
      name: `Type ${i + 1}`,
      color: PALETTE_COLORS[i] ?? '#000000',
      count: 10,
    }));
    const parsed = CreateEventRequestSchema.safeParse({
      ...validBase,
      types,
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects two VIP types', () => {
    const parsed = CreateEventRequestSchema.safeParse({
      ...validBase,
      types: [
        { kind: 'vip', name: 'VIP 1', color: DEFAULT_TYPE_COLORS.vip, count: 10 },
        { kind: 'vip', name: 'VIP 2', color: PALETTE_COLORS[0]!, count: 10 },
      ],
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects two Regular types', () => {
    const parsed = CreateEventRequestSchema.safeParse({
      ...validBase,
      types: [
        { kind: 'regular', name: 'Regular 1', color: DEFAULT_TYPE_COLORS.regular, count: 10 },
        { kind: 'regular', name: 'Regular 2', color: PALETTE_COLORS[0]!, count: 10 },
      ],
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects duplicate names (case-insensitive and trimmed)', () => {
    const parsed = CreateEventRequestSchema.safeParse({
      ...validBase,
      types: [
        { kind: 'regular', name: 'Guests', color: DEFAULT_TYPE_COLORS.regular, count: 10 },
        { kind: 'custom', name: ' guests ', color: PALETTE_COLORS[0]!, count: 5 },
      ],
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects duplicate colors (case-insensitive)', () => {
    const parsed = CreateEventRequestSchema.safeParse({
      ...validBase,
      types: [
        { kind: 'regular', name: 'Regular', color: '#1d4ed8', count: 10 },
        { kind: 'custom', name: 'Press', color: '#1D4ED8', count: 5 },
      ],
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects perceptually close colors (deltaE < 30)', () => {
    const parsed = CreateEventRequestSchema.safeParse({
      ...validBase,
      types: [
        { kind: 'regular', name: 'Regular', color: '#1D4ED8', count: 10 },
        { kind: 'custom', name: 'Press', color: '#1E40AF', count: 5 },
      ],
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects invalid type names (>30 chars or empty)', () => {
    const tooLong = CreateCustomTypeRequestSchema.safeParse({
      kind: 'custom',
      name: 'A'.repeat(31),
      color: PALETTE_COLORS[0]!,
      count: 5,
    });
    expect(tooLong.success).toBe(false);

    const emptyName = CreateCustomTypeRequestSchema.safeParse({
      kind: 'custom',
      name: '   ',
      color: PALETTE_COLORS[0]!,
      count: 5,
    });
    expect(emptyName.success).toBe(false);
  });

  it('validates API contract payloads for health, error, manifest, and sync', () => {
    expect(
      HealthResponseSchema.safeParse({
        ok: true,
        service: 'invite-api',
        timestamp: '2026-11-29T16:50:00.000Z',
      }).success
    ).toBe(true);

    expect(
      ApiErrorSchema.safeParse({
        error: { code: 'NOT_FOUND', message: 'Route not found' },
      }).success
    ).toBe(true);

    expect(
      ScannerManifestResponseSchema.safeParse({
        event: {
          id: '11111111-1111-4111-8111-111111111111',
          title: 'Graduation',
          seatsPerInvitation: 1,
          status: 'active',
        },
        types: [
          {
            id: '22222222-2222-4222-8222-222222222222',
            name: 'VIP',
            color: DEFAULT_TYPE_COLORS.vip,
            kind: 'vip',
            seatingHint: 'Front rows',
          },
        ],
        invitations: [
          {
            number: 1,
            typeId: '22222222-2222-4222-8222-222222222222',
            token_hash: 'a'.repeat(64),
            manual_hash: 'b'.repeat(64),
            used_at: null,
          },
        ],
        cursor: '1',
      }).success
    ).toBe(true);

    expect(
      ScannerSyncRequestSchema.safeParse({
        deviceId: 'gate-android-1',
        events: [
          {
            id: '33333333-3333-4333-8333-333333333333',
            token_hash: 'c'.repeat(64),
            result: 'VALID',
            scanned_at: '2026-11-29T17:00:00.000Z',
          },
        ],
      }).success
    ).toBe(true);
  });
});

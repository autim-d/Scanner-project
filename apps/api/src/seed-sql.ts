import {
  DEFAULT_TYPE_COLORS,
  generateManualCode,
  generateToken,
  manualHash,
  PALETTE_COLORS,
  sha256Hex,
} from '@invite/shared';

export const DEMO_EVENT_ID = '00000000-0000-4000-8000-000000000001';

const DEMO_TYPES = [
  {
    id: '00000000-0000-4000-8000-000000000101',
    kind: 'regular' as const,
    name: 'Regular',
    color: DEFAULT_TYPE_COLORS.regular,
    seatingHint: 'Main Hall - General Seating',
    count: 15,
    sortOrder: 0,
  },
  {
    id: '00000000-0000-4000-8000-000000000102',
    kind: 'vip' as const,
    name: 'VIP',
    color: DEFAULT_TYPE_COLORS.vip,
    seatingHint: 'Front Rows - Left Gate',
    count: 5,
    sortOrder: 1,
  },
  {
    id: '00000000-0000-4000-8000-000000000103',
    kind: 'custom' as const,
    name: 'Press',
    color: PALETTE_COLORS[0],
    seatingHint: 'Media Balcony',
    count: 3,
    sortOrder: 2,
  },
];

function sqlEscape(value: string | null): string {
  if (value === null) {
    return 'NULL';
  }
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Build SQL statements to idempotently seed one demo event with:
 * Regular x15, VIP x5, and custom "Press" x3 (23 invitations total).
 */
export async function buildSeedSql(now = new Date().toISOString()): Promise<string> {
  const statements: string[] = [
    `DELETE FROM admin_audit WHERE event_id = ${sqlEscape(DEMO_EVENT_ID)};`,
    `DELETE FROM scan_events WHERE event_id = ${sqlEscape(DEMO_EVENT_ID)};`,
    `DELETE FROM design_assets WHERE event_id = ${sqlEscape(DEMO_EVENT_ID)};`,
    `DELETE FROM invitations WHERE event_id = ${sqlEscape(DEMO_EVENT_ID)};`,
    `DELETE FROM scanners WHERE event_id = ${sqlEscape(DEMO_EVENT_ID)};`,
    `DELETE FROM invitation_types WHERE event_id = ${sqlEscape(DEMO_EVENT_ID)};`,
    `DELETE FROM events WHERE id = ${sqlEscape(DEMO_EVENT_ID)};`,
    `INSERT INTO events (id, title, message, seats_per_invitation, status, created_at) VALUES (${sqlEscape(
      DEMO_EVENT_ID
    )}, ${sqlEscape('حفل التخرج التجريبي — Demo Graduation')}, ${sqlEscape(
      'يسعدنا حضوركم حفل التخرج — We are delighted to welcome you to the graduation ceremony.'
    )}, 1, 'active', ${sqlEscape(now)});`,
  ];

  let nextNumber = 1;
  for (const typeDef of DEMO_TYPES) {
    statements.push(
      `INSERT INTO invitation_types (id, event_id, kind, name, color, seating_hint, message, design_json, sort_order, created_at) VALUES (${sqlEscape(
        typeDef.id
      )}, ${sqlEscape(DEMO_EVENT_ID)}, ${sqlEscape(typeDef.kind)}, ${sqlEscape(
        typeDef.name
      )}, ${sqlEscape(typeDef.color)}, ${sqlEscape(typeDef.seatingHint)}, NULL, '{}', ${
        typeDef.sortOrder
      }, ${sqlEscape(now)});`
    );

    for (let i = 0; i < typeDef.count; i += 1) {
      const number = nextNumber;
      nextNumber += 1;
      const token = generateToken();
      const tokenHash = await sha256Hex(token);
      const code = generateManualCode(number);
      const codeHash = await manualHash(code);

      statements.push(
        `INSERT INTO invitations (event_id, type_id, number, token, token_hash, manual_code, manual_hash, label, status, used_at, used_by_scanner, created_at) VALUES (${sqlEscape(
          DEMO_EVENT_ID
        )}, ${sqlEscape(typeDef.id)}, ${number}, ${sqlEscape(token)}, ${sqlEscape(
          tokenHash
        )}, ${sqlEscape(code)}, ${sqlEscape(codeHash)}, NULL, 'unused', NULL, NULL, ${sqlEscape(
          now
        )});`
      );
    }
  }

  return statements.join('\n');
}

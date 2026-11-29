import { generateManualCode, generateToken, manualHash, sha256Hex } from '@invite/shared';

// D1 allows max 100 bound parameters per SQL statement.
// Each invitation row binds 8 parameters, so 12 rows/statement = 96 params (< 100),
// keeping 400 invitations at 34 INSERT statements (< 50 queries/invocation D1 Free limit).
const ROWS_PER_INSERT_STATEMENT = 12;

export interface InvitationBatchSpec {
  typeId: string;
  count: number;
}

export async function buildInvitationInsertStatements(
  db: D1Database,
  eventId: string,
  startNumber: number,
  batches: readonly InvitationBatchSpec[],
  createdAt: string
): Promise<D1PreparedStatement[]> {
  interface Row {
    typeId: string;
    number: number;
    token: string;
    tokenHash: string;
    manualCode: string;
    manualCodeHash: string;
  }

  const rows: Row[] = [];
  let currentNumber = startNumber;

  for (const batch of batches) {
    for (let i = 0; i < batch.count; i += 1) {
      const number = currentNumber;
      currentNumber += 1;
      const token = generateToken();
      const [tokenHash, code] = await Promise.all([
        sha256Hex(token),
        Promise.resolve(generateManualCode(number)),
      ]);
      const codeHash = await manualHash(code);

      rows.push({
        typeId: batch.typeId,
        number,
        token,
        tokenHash,
        manualCode: code,
        manualCodeHash: codeHash,
      });
    }
  }

  const statements: D1PreparedStatement[] = [];
  for (let offset = 0; offset < rows.length; offset += ROWS_PER_INSERT_STATEMENT) {
    const chunk = rows.slice(offset, offset + ROWS_PER_INSERT_STATEMENT);
    const placeholders = chunk
      .map(() => `(?, ?, ?, ?, ?, ?, ?, NULL, 'unused', NULL, NULL, ?)`)
      .join(', ');
    const bindings: unknown[] = [];
    for (const row of chunk) {
      bindings.push(
        eventId,
        row.typeId,
        row.number,
        row.token,
        row.tokenHash,
        row.manualCode,
        row.manualCodeHash,
        createdAt
      );
    }

    statements.push(
      db
        .prepare(
          `INSERT INTO invitations (event_id, type_id, number, token, token_hash, manual_code, manual_hash, label, status, used_at, used_by_scanner, created_at)
           VALUES ${placeholders}`
        )
        .bind(...bindings)
    );
  }

  return statements;
}

export function isUniqueConstraintError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  const msg = err.message.toLowerCase();
  return msg.includes('unique constraint') || msg.includes('sqlite_constraint_unique');
}

export async function runBatchWithCollisionRetry(
  db: D1Database,
  buildStatements: () => Promise<D1PreparedStatement[]>,
  maxAttempts = 3
): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const statements = await buildStatements();
    if (statements.length === 0) {
      return;
    }
    try {
      await db.batch(statements);
      return;
    } catch (err) {
      lastError = err;
      if (!isUniqueConstraintError(err) || attempt === maxAttempts) {
        throw err;
      }
    }
  }
  throw lastError;
}

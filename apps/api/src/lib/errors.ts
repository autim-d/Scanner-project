import type { ApiError } from '@invite/shared';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { ZodType } from 'zod';

export class ApiHttpError extends Error {
  readonly status: ContentfulStatusCode;
  readonly code: string;

  constructor(status: ContentfulStatusCode, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function errorResponse(
  c: Context,
  status: ContentfulStatusCode,
  code: string,
  message: string
): Response {
  const payload: ApiError = { error: { code, message } };
  return c.json(payload, status);
}

export async function parseJsonBody<T>(c: Context, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new ApiHttpError(400, 'INVALID_JSON', 'Request body must be valid JSON');
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    throw new ApiHttpError(400, 'VALIDATION_ERROR', `${path}${issue?.message ?? 'Invalid input'}`);
  }
  return parsed.data;
}

export function parseQuery<T>(c: Context, schema: ZodType<T>): T {
  const raw = c.req.query();
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    throw new ApiHttpError(400, 'VALIDATION_ERROR', `${path}${issue?.message ?? 'Invalid query'}`);
  }
  return parsed.data;
}

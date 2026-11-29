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

export const MAX_JSON_BODY_BYTES = 524_288; // 512 KiB

export async function parseJsonBody<T>(c: Context, schema: ZodType<T>): Promise<T> {
  const contentLength = c.req.header('Content-Length');
  if (contentLength) {
    const parsedLen = Number.parseInt(contentLength, 10);
    if (Number.isFinite(parsedLen) && parsedLen > MAX_JSON_BODY_BYTES) {
      throw new ApiHttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds maximum size');
    }
  }

  let rawText: string;
  const bodyStream = c.req.raw.body;
  if (bodyStream) {
    const reader = bodyStream.getReader();
    const decoder = new TextDecoder();
    const parts: string[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        totalBytes += value.byteLength;
        if (totalBytes > MAX_JSON_BODY_BYTES) {
          await reader.cancel();
          throw new ApiHttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds maximum size');
        }
        parts.push(decoder.decode(value, { stream: true }));
      }
      parts.push(decoder.decode());
      rawText = parts.join('');
    } catch (err) {
      if (err instanceof ApiHttpError) {
        throw err;
      }
      throw new ApiHttpError(400, 'INVALID_JSON', 'Request body must be valid JSON');
    }
  } else {
    try {
      rawText = await c.req.text();
    } catch {
      throw new ApiHttpError(400, 'INVALID_JSON', 'Request body must be valid JSON');
    }
    if (new TextEncoder().encode(rawText).byteLength > MAX_JSON_BODY_BYTES) {
      throw new ApiHttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds maximum size');
    }
  }

  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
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

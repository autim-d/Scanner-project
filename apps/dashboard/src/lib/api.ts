import {
  MAX_INVITATIONS_PER_REQUEST,
  type ApiError,
  type CreateCustomTypeRequest,
  type CreateEventRequest,
  type CreateScannerResponse,
  type Event,
  type EventDetailResponse,
  type Invitation,
  type InvitationType,
  type Scanner,
  type UpdateEventRequest,
  type UpdateInvitationRequest,
  type UpdateTypeRequest,
} from '@invite/shared';

export interface EventListItem extends Event {
  stats: {
    total: number;
    used: number;
    unused: number;
  };
}

export interface ListInvitationsResponse {
  invitations: Invitation[];
  cursor: string | null;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

export class ChunkedCreationError extends Error {
  readonly eventId: string;
  readonly done: number;
  readonly total: number;

  constructor(eventId: string, done: number, total: number, cause: unknown) {
    const detail = cause instanceof Error ? cause.message : 'Batch creation failed';
    super(detail);
    this.name = 'ChunkedCreationError';
    this.eventId = eventId;
    this.done = done;
    this.total = total;
    this.cause = cause;
  }
}

async function parseApiError(
  response: Response,
  fallbackCode = 'HTTP_ERROR'
): Promise<ApiClientError> {
  let code = fallbackCode;
  let message = response.statusText || 'Request failed';
  try {
    const parsed = (await response.json()) as Partial<ApiError>;
    if (parsed?.error?.code) {
      code = parsed.error.code;
    }
    if (parsed?.error?.message) {
      message = parsed.error.message;
    }
  } catch {
    // Ignore non-JSON error bodies
  }
  return new ApiClientError(response.status, code, message);
}

export function createApiClient(
  getSecret: () => string | null,
  baseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? ''
) {
  const normalizedBase = baseUrl.replace(/\/+$/, '');

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const secret = getSecret();
    const headers = new Headers(init.headers);
    if (secret) {
      headers.set('Authorization', `Bearer ${secret}`);
    }
    if (init.body !== undefined && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const response = await fetch(`${normalizedBase}${path}`, {
      ...init,
      headers,
    });

    if (!response.ok) {
      throw await parseApiError(response);
    }

    return (await response.json()) as T;
  }

  async function appendInvitations(
    eventId: string,
    typeId: string,
    count: number,
    onChunkDone?: (added: number) => void
  ): Promise<void> {
    let remaining = count;
    while (remaining > 0) {
      const batch = Math.min(remaining, MAX_INVITATIONS_PER_REQUEST);
      await request(`/api/events/${encodeURIComponent(eventId)}/invitations`, {
        method: 'POST',
        body: JSON.stringify({ typeId, count: batch }),
      });
      remaining -= batch;
      onChunkDone?.(batch);
    }
  }

  return {
    listEvents(): Promise<{ events: EventListItem[] }> {
      return request('/api/events');
    },

    getEvent(eventId: string): Promise<EventDetailResponse> {
      return request(`/api/events/${encodeURIComponent(eventId)}`);
    },

    createEvent(payload: CreateEventRequest): Promise<EventDetailResponse> {
      return request('/api/events', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },

    /**
     * Create an event with any total invitation count, automatically chunking
     * > 400 invitations via POST /api/events/:id/invitations to respect D1 Free limits.
     */
    async createEventWithChunking(
      payload: CreateEventRequest,
      onProgress?: (done: number, total: number) => void
    ): Promise<EventDetailResponse> {
      const total = payload.types.reduce((sum, t) => sum + t.count, 0);
      if (total <= MAX_INVITATIONS_PER_REQUEST) {
        onProgress?.(0, total);
        const created = await request<EventDetailResponse>('/api/events', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onProgress?.(total, total);
        return created;
      }

      let budget = MAX_INVITATIONS_PER_REQUEST;
      const initialCounts: number[] = [];
      const remainingCounts: number[] = [];

      for (const t of payload.types) {
        const take = Math.min(t.count, budget);
        initialCounts.push(take);
        remainingCounts.push(t.count - take);
        budget -= take;
      }

      onProgress?.(0, total);
      const initialPayload: CreateEventRequest = {
        ...payload,
        types: payload.types.map((t, idx) => ({
          ...t,
          count: initialCounts[idx]!,
        })),
      };

      const created = await request<EventDetailResponse>('/api/events', {
        method: 'POST',
        body: JSON.stringify(initialPayload),
      });

      let done = initialCounts.reduce((s, c) => s + c, 0);
      onProgress?.(done, total);

      try {
        for (let idx = 0; idx < payload.types.length; idx += 1) {
          const rem = remainingCounts[idx]!;
          if (rem <= 0) {
            continue;
          }
          const createdType = created.types[idx];
          if (!createdType) {
            continue;
          }
          await appendInvitations(created.event.id, createdType.id, rem, (added) => {
            done += added;
            onProgress?.(done, total);
          });
        }
      } catch (err) {
        throw new ChunkedCreationError(created.event.id, done, total, err);
      }

      return request<EventDetailResponse>(`/api/events/${encodeURIComponent(created.event.id)}`);
    },

    updateEvent(eventId: string, payload: UpdateEventRequest): Promise<{ event: Event }> {
      return request(`/api/events/${encodeURIComponent(eventId)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },

    async createCustomType(
      eventId: string,
      payload: CreateCustomTypeRequest
    ): Promise<{ type: InvitationType }> {
      const initialCount = Math.min(payload.count, MAX_INVITATIONS_PER_REQUEST);
      const remaining = payload.count - initialCount;
      const res = await request<{ type: InvitationType }>(
        `/api/events/${encodeURIComponent(eventId)}/types`,
        {
          method: 'POST',
          body: JSON.stringify({ ...payload, count: initialCount }),
        }
      );
      if (remaining > 0) {
        try {
          await appendInvitations(eventId, res.type.id, remaining);
        } catch (err) {
          throw new ChunkedCreationError(eventId, initialCount, payload.count, err);
        }
      }
      return res;
    },

    updateType(
      eventId: string,
      typeId: string,
      payload: UpdateTypeRequest
    ): Promise<{ type: InvitationType }> {
      return request(
        `/api/events/${encodeURIComponent(eventId)}/types/${encodeURIComponent(typeId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      );
    },

    deleteType(eventId: string, typeId: string): Promise<{ deleted: true; typeId: string }> {
      return request(
        `/api/events/${encodeURIComponent(eventId)}/types/${encodeURIComponent(typeId)}`,
        { method: 'DELETE' }
      );
    },

    appendInvitations,

    listInvitations(
      eventId: string,
      params: { typeId?: string; cursor?: number; limit?: number } = {}
    ): Promise<ListInvitationsResponse> {
      const sp = new URLSearchParams();
      if (params.typeId) {
        sp.set('typeId', params.typeId);
      }
      if (params.cursor !== undefined) {
        sp.set('cursor', String(params.cursor));
      }
      if (params.limit !== undefined) {
        sp.set('limit', String(params.limit));
      }
      const qs = sp.toString();
      return request(`/api/events/${encodeURIComponent(eventId)}/invitations${qs ? `?${qs}` : ''}`);
    },

    updateInvitation(
      eventId: string,
      number: number,
      payload: UpdateInvitationRequest
    ): Promise<{ invitation: Invitation }> {
      return request(`/api/events/${encodeURIComponent(eventId)}/invitations/${number}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },

    createScanner(eventId: string, name: string): Promise<CreateScannerResponse> {
      return request(`/api/events/${encodeURIComponent(eventId)}/scanners`, {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
    },

    listScanners(eventId: string): Promise<{ scanners: Array<Omit<Scanner, 'keyHash'>> }> {
      return request(`/api/events/${encodeURIComponent(eventId)}/scanners`);
    },

    revokeScanner(
      eventId: string,
      scannerId: string
    ): Promise<{ scanner: Omit<Scanner, 'keyHash'> }> {
      return request(
        `/api/events/${encodeURIComponent(eventId)}/scanners/${encodeURIComponent(scannerId)}`,
        { method: 'DELETE' }
      );
    },

    purgeEvent(eventId: string): Promise<{ purgedInvitations: number; purgedScanEvents: number }> {
      return request(`/api/events/${encodeURIComponent(eventId)}/purge`, {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
      });
    },

    async downloadCsv(eventId: string, includeTokens = false): Promise<Blob> {
      const secret = getSecret();
      const headers = new Headers();
      if (secret) {
        headers.set('Authorization', `Bearer ${secret}`);
      }
      const response = await fetch(
        `${normalizedBase}/api/events/${encodeURIComponent(eventId)}/export.csv?includeTokens=${includeTokens ? 'true' : 'false'}`,
        { headers }
      );
      if (!response.ok) {
        throw await parseApiError(response, 'EXPORT_FAILED');
      }
      return response.blob();
    },

    async uploadDesignAsset(
      eventId: string,
      typeId: string,
      blob: Blob
    ): Promise<{ ok: true; typeId: string; mime: string; byteSize: number }> {
      const secret = getSecret();
      const headers = new Headers();
      if (secret) {
        headers.set('Authorization', `Bearer ${secret}`);
      }
      headers.set('Content-Type', blob.type || 'image/jpeg');
      const response = await fetch(
        `${normalizedBase}/api/events/${encodeURIComponent(eventId)}/types/${encodeURIComponent(typeId)}/design-asset`,
        {
          method: 'PUT',
          headers,
          body: blob,
        }
      );
      if (!response.ok) {
        throw await parseApiError(response, 'UPLOAD_FAILED');
      }
      return (await response.json()) as {
        ok: true;
        typeId: string;
        mime: string;
        byteSize: number;
      };
    },

    async getDesignAsset(eventId: string, typeId: string): Promise<Blob | null> {
      const secret = getSecret();
      const headers = new Headers();
      if (secret) {
        headers.set('Authorization', `Bearer ${secret}`);
      }
      const response = await fetch(
        `${normalizedBase}/api/events/${encodeURIComponent(eventId)}/types/${encodeURIComponent(typeId)}/design-asset`,
        { headers, cache: 'no-store' }
      );
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw await parseApiError(response, 'ASSET_FETCH_FAILED');
      }
      return response.blob();
    },

    async listAllInvitations(eventId: string, typeId?: string): Promise<Invitation[]> {
      const all: Invitation[] = [];
      let cursor: number | undefined;
      do {
        const sp = new URLSearchParams({ limit: '500' });
        if (typeId) sp.set('typeId', typeId);
        if (cursor !== undefined) sp.set('cursor', String(cursor));
        const page = await request<ListInvitationsResponse>(
          `/api/events/${encodeURIComponent(eventId)}/invitations?${sp.toString()}`
        );
        all.push(...page.invitations);
        cursor = page.cursor ? Number.parseInt(page.cursor, 10) : undefined;
      } while (cursor !== undefined);
      return all;
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

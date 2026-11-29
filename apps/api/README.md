# `@invite/api` — Cloudflare Worker API

Hono + TypeScript + Cloudflare D1 API for **دعوة-Invite**.

- **Error shape everywhere:** `{ "error": { "code": "...", "message": "..." } }`
- **CORS:** Restricted to `DASHBOARD_ORIGIN` (no wildcard `*`).
- **Auth:**
  - Admin endpoints: `Authorization: Bearer <ADMIN_SECRET>` (constant-time comparison).
  - Scanner endpoints: `Authorization: Bearer <SCANNER_KEY>` (32-byte base64url key, hashed with SHA-256, scoped to one event, rejected when revoked).

---

## Public

### `GET /api/health`

```bash
curl http://127.0.0.1:8787/api/health
```

Response `200`:

```json
{ "ok": true, "service": "invite-api", "timestamp": "2026-11-29T17:30:00.000Z" }
```

---

## Admin Endpoints (`Authorization: Bearer $ADMIN_SECRET`)

### `POST /api/events`

Creates an event, its 1–8 invitation types, and all initial invitations atomically.

```bash
curl -X POST http://127.0.0.1:8787/api/events \
  -H "Authorization: Bearer $ADMIN_SECRET" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Graduation 2026",
    "message": "Welcome to the ceremony",
    "seatsPerInvitation": 1,
    "types": [
      { "kind": "regular", "name": "Regular", "color": "#1D4ED8", "count": 650 },
      { "kind": "vip", "name": "VIP", "color": "#EAB308", "seatingHint": "Front rows", "count": 100 },
      { "kind": "custom", "name": "Press", "color": "#059669", "seatingHint": "Balcony", "count": 50 }
    ]
  }'
```

### `GET /api/events`

Lists all events with summary `stats: { total, used, unused }`.

### `GET /api/events/:id`

Returns `{ event, stats, types, scanners }` (overall stats, per-type `totalCount`/`usedCount`, and per-scanner `scanCount`).

### `PATCH /api/events/:id`

Updates `{ title?, message?, seatsPerInvitation?, status? }`.

### `POST /api/events/:id/types`

Appends a custom invitation type (`kind: "custom"`) and generates `count` invitations continuing from the event's current max number.

### `PATCH /api/events/:id/types/:typeId`

Updates `{ name?, color?, seatingHint?, message?, designJson? }`.

### `DELETE /api/events/:id/types/:typeId`

Deletes a type only if it has zero invitations and is not the event's last remaining type.

### `PUT /api/events/:id/types/:typeId/design-asset`

Uploads a `image/jpeg`, `image/png`, or `image/webp` background (max 1.5 MiB). Verifies magic bytes against `Content-Type`.

```bash
curl -X PUT http://127.0.0.1:8787/api/events/$EVENT_ID/types/$TYPE_ID/design-asset \
  -H "Authorization: Bearer $ADMIN_SECRET" \
  -H "Content-Type: image/png" \
  --data-binary @bg.png
```

### `GET /api/events/:id/types/:typeId/design-asset`

Downloads the raw binary design asset for the type.

### `POST /api/events/:id/invitations`

Appends `{ typeId, count }` invitations to an existing type.

### `GET /api/events/:id/invitations?typeId=&cursor=&limit=`

Lists invitations with optional `typeId` filter and numeric `cursor` pagination.

### `PATCH /api/events/:id/invitations/:number`

Updates `{ label?, status? }` (`unused` | `used`) and writes an `admin_audit` row. Type reassignment is not allowed.

### `POST /api/events/:id/scanners`

Creates a scanner (`{ "name": "Gate 1" }`) and returns `{ scanner, key }` (the 43-char key is shown **once**).

### `GET /api/events/:id/scanners`

Lists scanners for the event (without `keyHash`).

### `DELETE /api/events/:id/scanners/:scannerId`

Revokes a scanner key (`revoked_at` set).

### `GET /api/events/:id/export.csv?includeTokens=false`

Exports invitations CSV with `type_name`; raw `token` is included only when `?includeTokens=true`.

### `POST /api/events/:id/purge`

Deletes all `invitations` and `scan_events` for the event. Requires `{ "confirm": true }`.

---

## Scanner Endpoints (`Authorization: Bearer $SCANNER_KEY`)

### `GET /api/scanner/manifest?cursor=&limit=500`

Returns `{ event, types, invitations, cursor }`. The first page (`cursor` omitted or `0`) includes the full `types` list.

### `POST /api/scanner/sync`

Idempotent offline scan sync (`{ deviceId, cursor?, events: [{ id, token_hash, result, scanned_at }] }`).

```bash
curl -X POST http://127.0.0.1:8787/api/scanner/sync \
  -H "Authorization: Bearer $SCANNER_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "deviceId": "android-gate-1",
    "cursor": null,
    "events": [
      {
        "id": "33333333-3333-4333-8333-333333333333",
        "token_hash": "<64-char-sha256-hex>",
        "result": "VALID",
        "scanned_at": "2026-11-29T10:00:00.000Z"
      }
    ]
  }'
```

Response `200`:

```json
{
  "accepted": ["33333333-3333-4333-8333-333333333333"],
  "duplicates": [],
  "delta": [],
  "types": [
    { "id": "...", "name": "VIP", "color": "#EAB308", "kind": "vip", "seatingHint": "Front rows" }
  ],
  "cursor": "2026-11-29T10:05:00.000Z"
}
```

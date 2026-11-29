# {{دعوة-Invite}} — Project Context (read fully before every task)

## Product
Digital invitations with a unique QR code per invitation, plus an offline-capable gate scanner. First real use: a graduation with 800 guests. The organizer asks for N invitations (no guest names required), split into INVITATION TYPES (Regular, VIP, and any custom types he names). Within a type all invitations share one design; only two things differ per invitation: (1) the unique QR code, (2) the organizer-written message overlaid on the design (shared per event, with an optional per-type override).

## Invitation types (core feature)
- The organizer picks one or more types with checkboxes: Regular, VIP, and "Other". Ticking "Other" reveals a name field (and "Add another type" for more custom types). Each selected type has a COUNT, a COLOR, an optional seating hint (e.g. "Front rows, left"), and its own THEME (its own background image and layout, with a "copy design from another type" shortcut).
- Rules: 1-8 types per event; at most one Regular and one VIP; names 1-30 chars, unique per event (case-insensitive); colors unique per event, valid #RRGGBB, perceptually distinct from each other (CIE76 delta-E >= 30, tune and document), and label text on the color must reach contrast >= 4.5:1 (choose black or white automatically). Defaults: Regular = blue, VIP = gold, custom types get the next color from a distinct palette.
- The type is NEVER encoded in the QR. The scanner learns it from its local manifest, so a guest cannot forge a type by editing the QR.
- When a QR is scanned, the scanner must show the type name (text) in the type color, plus the seating hint, so staff can guide the guest to the right seat. Never rely on color alone (always show the name and a distinct shape glyph).
- Out of scope for MVP: changing an existing invitation's type.

## Naming rule
- Display name: **دعوة-Invite** (used only in UI text and the invitation footer).
- Code identifiers (folder names, package names, wrangler project names, database names, Flutter package id): use the ASCII slug `invite`.

## Users
- Organizer (single admin for MVP): creates the event and types, writes the message, designs each type's theme, exports invitations, monitors attendance per type.
- Gate staff: scan QR codes on an Android phone; must work with NO internet.
- Guest: receives an image via WhatsApp and shows the QR on their phone. No app, no account.

## Non-negotiables
1. $0 hosting, no payment card required: Cloudflare Workers + D1 + Pages only. Do NOT use R2, Durable Objects, Queues or any paid/card-gated feature. Verify free-plan limits in current Cloudflare docs (free Workers have a ~10 ms CPU limit per request, so no heavy server-side work).
2. Offline-first scanning. The server is needed only before and after the event.
3. No personal data stored by default (no names/phones). Only an optional free-text label per invitation.
4. Arabic-first: RTL UI by default, English toggle, all strings in i18n files.
5. Security: unguessable tokens, no secrets in client bundles, no personal data and no type information in the QR.

## Stack
Monorepo (pnpm workspaces): apps/api (Cloudflare Worker, TypeScript, Hono, Zod), apps/dashboard (React + Vite + TypeScript + Tailwind, Cloudflare Pages), apps/scanner (Flutter, Android first), packages/shared (types, Zod schemas, token utils, color utils). DB: Cloudflare D1 (SQLite) with versioned SQL migrations. Tests: Vitest (+ Cloudflare Workers vitest pool), Flutter test.

## Token design (fixed, do not change)
- token: 16 random bytes (crypto.getRandomValues) -> base64url, 22 chars. This exact string is the QR payload (no URL, no prefix, no type).
- token_hash: lowercase hex SHA-256 of the token string. Scanners receive ONLY hashes.
- number: 1..N per event across all types, displayed as #0001.
- manual_code: "NNNN-XXXX" (number + 4 chars from Crockford base32), fallback for unscannable QRs. Scanners receive sha256(manual_code).
- Server stores the raw token (needed for re-export) AND token_hash.

## Data model (D1)
events(id TEXT PK uuid, title, message, seats_per_invitation INT default 1, status, created_at)
invitation_types(id TEXT PK uuid, event_id, kind 'regular'|'vip'|'custom', name, color TEXT '#RRGGBB', seating_hint TEXT NULL, message TEXT NULL (override), design_json, sort_order INT, created_at; UNIQUE(event_id, name COLLATE NOCASE); UNIQUE(event_id, color))
invitations(id INTEGER PK, event_id, type_id NOT NULL -> invitation_types, number INT, token UNIQUE, token_hash UNIQUE, manual_code, manual_hash, label NULL, status 'unused'|'used', used_at NULL, used_by_scanner NULL, created_at; UNIQUE(event_id, number))
scanners(id TEXT PK, event_id, name, key_hash, created_at, revoked_at NULL)
scan_events(id TEXT PK = client UUID for idempotency, event_id, scanner_id, token_hash, result 'VALID'|'ALREADY_USED'|'INVALID'|'MANUAL_VALID', scanned_at (client clock), received_at)
design_assets(type_id PK, event_id, mime, data BLOB <= 1.5 MB)  -- one background per type, stored in D1, not R2
admin_audit(id, event_id, action, detail, at)

## API contract (JSON, prefix /api)
Admin (Authorization: Bearer ADMIN_SECRET):
POST /events {title, message, seatsPerInvitation, types:[{kind, name, color, seatingHint?, count}]}; GET /events; GET /events/:id (stats overall AND per type); PATCH /events/:id
POST /events/:id/types {kind:'custom', name, color, seatingHint?, count}; PATCH /events/:id/types/:typeId {name?, color?, seatingHint?, message?, designJson?}; DELETE /events/:id/types/:typeId (only if it has zero invitations)
PUT|GET /events/:id/types/:typeId/design-asset
POST /events/:id/invitations {typeId, count} (append); GET /events/:id/invitations?typeId=&cursor=&limit=
PATCH /events/:id/invitations/:number {label?, status?} (manual override, audited)
POST /events/:id/scanners {name} -> scanner key returned ONCE; DELETE /events/:id/scanners/:scannerId (revoke)
GET /events/:id/export.csv (includes type name; tokens only with ?includeTokens=true)
POST /events/:id/purge (delete tokens and scan data after the event)
Scanner (Authorization: Bearer SCANNER_KEY, scoped to one event):
GET /scanner/manifest?cursor= -> {event, types:[{id, name, color, kind, seatingHint}], invitations:[{number, typeId, token_hash, manual_hash, used_at|null}], cursor}
POST /scanner/sync {deviceId, events:[...]} -> {accepted, duplicates:[{number, typeId, firstScannedAt, firstScanner}], delta, types (full current list), cursor}
Public: GET /health
Error shape everywhere: {error:{code,message}}.

## Working rules (apply to every task)
1. Plan first: post a plan of at most 10 lines (files to touch, risks), then implement.
2. If a requirement is ambiguous or conflicts with this file, STOP and ask. Do not guess.
3. Check current official docs before using any library or Cloudflare API; do not rely on memory for APIs.
4. TypeScript strict; Zod validation on every input; no secrets in code (use wrangler secrets / .dev.vars, gitignored).
5. No new dependency without a one-line justification in your summary.
6. Stay within the current stage's scope. Do not build later stages early.
7. Finish with: tests passing, README updated, and a summary of what changed + exact commands to verify.

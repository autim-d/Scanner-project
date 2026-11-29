# Security Architecture & Threat Model — دعوة-Invite (`invite`)

This document describes the security controls, data boundaries, and residual risks for the **دعوة-Invite** platform (Cloudflare Workers + D1 + Pages + Android Flutter offline scanner).

---

## Security Controls Implemented

### 1. Authentication & Secrets

- **Admin Secret (`ADMIN_SECRET`)**: Stored as a Cloudflare Worker secret (`.dev.vars` locally, never committed to git or client bundles). Verified using constant-time comparison (`constantTimeEqual` in `packages/shared/src/tokens.ts`, called by `requireAdmin` in `apps/api/src/lib/auth.ts`).
- **Dashboard Session**: Stored in `window.sessionStorage` (`readSessionSecret` / `writeSessionSecret` in `apps/dashboard/src/lib/auth.tsx`), cleared on tab close and logout, never persisted to `localStorage`.
- **Scanner Keys**: Generated via `generateScannerKey` (`packages/shared/src/tokens.ts`), returned **once** on creation (`scannersRoutes.post('/')` in `apps/api/src/routes/scanners.ts`), and stored hashed (`sha256Hex`) in D1 `scanners.key_hash`. On Android, the raw key is stored in Android Keystore / EncryptedSharedPreferences via `FlutterSecureKeyStore` (`apps/scanner/lib/data/app_preferences.dart`).

### 2. Abuse Protection (Free Plan)

- Uses Cloudflare Workers native **Rate Limiting bindings** (`[[ratelimits]]` in `apps/api/wrangler.toml`, available on Workers Free plan):
  - `RL_GLOBAL`: 120 req / 60s per client IP (`enforceRateLimit` in `apps/api/src/index.ts`).
  - `RL_AUTH_FAIL`: 10 failed auth attempts / 60s per IP (`requireAdmin` and `requireScanner` in `apps/api/src/lib/auth.ts`).
  - `RL_SYNC`: 30 sync requests / 60s per scanner+IP (`scannerRoutes.post('/sync')` in `apps/api/src/routes/scanner.ts`).

### 3. Transport & Browser Security Headers

- **API Worker** (`apps/api/src/index.ts`): Sets `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `X-Frame-Options: DENY`. CORS is strictly restricted to `DASHBOARD_ORIGIN`.
- **Dashboard Pages** (`apps/dashboard/public/_headers`): Sets strict `Content-Security-Policy` (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`), HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `X-Frame-Options: DENY`.

### 4. Input Hardening & Untrusted Type Names

- **Strict Zod Validation**: All API request schemas in `packages/shared/src/schemas.ts` use `.strict()` to reject unknown fields.
- **Body Size Caps**: `parseJsonBody` (`apps/api/src/lib/errors.ts`) rejects JSON payloads > 512 KiB (`413 PAYLOAD_TOO_LARGE`); `design-asset` uploads (`apps/api/src/routes/types.ts`) enforce `MAX_DESIGN_ASSET_BYTES` (1.5 MiB) and magic-byte verification (`verifyImageMagicBytes` in `apps/api/src/lib/magic-bytes.ts`).
- **Sanitized Errors**: `app.onError` (`apps/api/src/index.ts`) returns `{ error: { code, message } }` with no stack traces.
- **Untrusted Type Names**:
  - React JSX auto-escapes text in UI components.
  - CSV export (`csvCell` in `apps/api/src/routes/events.ts`) prefixes cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with `'` to neutralize spreadsheet formula injection.
  - ZIP export (`slugifyTypeName` in `apps/dashboard/src/lib/imageUtils.ts` + `exportInvitationsToZipParts` in `apps/dashboard/src/lib/exportZip.ts`) transliterates and strips non-alphanumeric characters to `[A-Za-z0-9_]`, preventing path traversal (`../`).
  - Canvas rendering (`renderInvitation` in `apps/dashboard/src/lib/renderInvitation.ts`) draws text via `fillText` with fixed bounds, preventing HTML/script execution.

### 5. Data Lifecycle

- **Post-Event Purge**: `POST /api/events/:id/purge` (`eventsRoutes.post('/:id/purge')` in `apps/api/src/routes/events.ts`) deletes `scan_events`, `invitations` (including raw tokens and hashes), and `design_assets` for the event, archives the event (`status = 'archived'`), revokes active scanners (`revoked_at`), and logs an `admin_audit` record. Dashboard provides a Danger Zone purge button with typed `PURGE` confirmation (`EventDetailPage.tsx`).

---

## Threat Model & Residual Risks (Ranked by Severity)

| Threat                           | Mitigation in Place                                                                                                                                                                                                                                       | Residual Risk                                                                                                                                                | Severity       |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| **Leaked Admin Secret**          | Stored only in Worker secrets / `.dev.vars` (never in client bundle or git); dashboard uses `sessionStorage` (`auth.tsx`); constant-time check + `RL_AUTH_FAIL` rate limit (`auth.ts`).                                                                   | If an organizer's browser or secret is compromised, attacker has full admin control until `ADMIN_SECRET` is rotated via `wrangler secret put`.               | **High**       |
| **Stolen Scanner Phone**         | Scanner key stored in Android Keystore (`FlutterSecureKeyStore`); DB stores only `token_hash` / `manual_hash` (no raw tokens, no guest PII); organizer can revoke key (`DELETE /scanners/:id`), blocking future `/manifest` & `/sync` (`requireScanner`). | Until revoked, thief can scan offline against the local SQLite manifest or read invitation counts/types on the unlocked device.                              | **Medium**     |
| **Forwarded / Screenshot QR**    | Earliest-scan-wins across gates (`scanner.ts` `/sync`); offline 2s debounce + `ALREADY_USED` banner with first scan time & gate (`VerificationService`, `ScanResultPanel`).                                                                               | Two guests presenting screenshots at _different_ offline gates before sync will both see `VALID` locally; second is flagged in `duplicates` upon sync.       | **Medium**     |
| **Quota Exhaustion (Free Plan)** | `RL_GLOBAL` (120/60s/IP), `RL_AUTH_FAIL` (10/60s/IP), `RL_SYNC` (30/60s/scanner+IP) in `wrangler.toml`; `MAX_INVITATIONS_PER_REQUEST = 400`, `MAX_SYNC_EVENTS_PER_REQUEST = 100`, 512 KiB JSON cap (`errors.ts`).                                         | Distributed botnet across many IPs can still exhaust the 100k/day Workers Free request quota (Cloudflare edge DDoS protection mitigates volumetric attacks). | **Medium**     |
| **Scanner Clock Manipulation**   | `clampScannedAt` (`apps/api/src/routes/scanner.ts`) clamps future client `scanned_at` timestamps to server `receivedAt`; scanner `syncCursor` uses server `receivedAt` (`app.dart`).                                                                      | A malicious or misconfigured scanner with a _past_ clock could backdate `scanned_at` to win an earliest-scan race against another gate.                      | **Low**        |
| **Sync Replay**                  | `scan_events.id` is a client UUID PK; `/sync` pre-fetches existing IDs (`scanner.ts`) and treats replays idempotently without re-updating `invitations`.                                                                                                  | Replayed valid `scan_events` with _new_ UUIDs for an already-used invitation are recorded as `ALREADY_USED` and do not alter state.                          | **Low**        |
| **Type Forgery**                 | QR payload contains only the 22-char random `token` (`generateToken` in `packages/shared/src/tokens.ts`); type is never encoded in QR and is resolved from local SQLite / server D1 `invitations.type_id`.                                                | None (guest cannot alter `type_id` by editing QR without invalidating `token_hash`).                                                                         | **Negligible** |
| **Token Guessing**               | 16 random bytes (`crypto.getRandomValues`, 128 bits entropy = $2^{128} \approx 3.4 \times 10^{38}$); manual code has $32^4 = 1,048,576$ combinations per `#NNNN` and is not exposed to guests except on their own card.                                   | Brute-forcing online is blocked by `RL_GLOBAL` and `RL_SYNC`; offline guessing against a stolen phone's SQLite DB is infeasible for 128-bit tokens.          | **Negligible** |
| **Malicious Type Names**         | `TypeNameSchema` (1–30 chars), React auto-escaping, `csvCell` formula prefixing (`events.ts`), `slugifyTypeName` path-traversal stripping (`imageUtils.ts`), Canvas `fillText` (`renderInvitation.ts`).                                                   | None known.                                                                                                                                                  | **Negligible** |

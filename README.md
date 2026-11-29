# دعوة-Invite (`invite`)

Digital invitations with unique QR codes per invitation, configurable invitation types (`Regular`, `VIP`, and custom types), and an offline-capable gate scanner.

- **Display name:** `دعوة-Invite`
- **Code slug:** `invite` (packages, worker name, D1 database, Flutter app id)

## Monorepo Structure

```text
├── apps/
│   ├── api/         # Cloudflare Worker (Hono + TypeScript + D1)
│   ├── dashboard/   # Vite + React + TypeScript + Tailwind CSS v4 (RTL Arabic-first)
│   └── scanner/     # Reserved for Flutter Android offline gate scanner
├── packages/
│   └── shared/      # Zod schemas, Web Crypto token utilities, WCAG/CIE76 color utilities
├── PROJECT_CONTEXT.md
├── AGENTS.md
└── README.md
```

## Setup from Zero (Free Cloudflare Account, No Payment Card)

### 1. Prerequisites

- **Node.js** 22+ (tested with Node 24)
- **pnpm** (`npm install -g pnpm` or `corepack enable`)
- A **free Cloudflare account** (no credit card required for Workers Free, D1 Free, and Pages Free)

### 2. Install Dependencies

```bash
pnpm install
```

### 3. Local Development (No Cloudflare Account Needed Yet)

Apply the initial D1 migration locally and seed the demo event (`Regular` x15, `VIP` x5, `Press` x3):

```bash
pnpm db:migrate:local
pnpm db:seed:local
```

Create `apps/api/.dev.vars` (gitignored) when secrets are needed in later stages:

```env
ADMIN_SECRET=replace-with-local-dev-secret
```

Start the API Worker (`http://127.0.0.1:8787`) and Dashboard (`http://localhost:5173`):

```bash
pnpm dev
```

Verify the health endpoint:

```bash
curl http://127.0.0.1:8787/api/health
```

### 4. Connect Your Free Cloudflare Account (For Remote D1 Later)

1. Authenticate Wrangler with your free Cloudflare account:
   ```bash
   pnpm --filter @invite/api exec wrangler login
   ```
2. Create the free D1 database (Workers & D1 free tier requires no payment card):
   ```bash
   pnpm --filter @invite/api exec wrangler d1 create invite-db
   ```
3. Copy the printed `database_id` into `apps/api/wrangler.toml`:
   ```toml
   [[d1_databases]]
   binding = "DB"
   database_name = "invite-db"
   database_id = "<your-database-id>"
   migrations_dir = "migrations"
   ```
4. Apply migrations to remote D1 when ready:
   ```bash
   pnpm db:migrate:remote
   ```

## Scripts

| Command                                      | Description                                                                  |
| -------------------------------------------- | ---------------------------------------------------------------------------- |
| `pnpm dev`                                   | Run `apps/api` (`wrangler dev`) and `apps/dashboard` (`vite`) in parallel    |
| `pnpm build`                                 | Build `apps/dashboard` for production                                        |
| `pnpm test`                                  | Run Vitest suites across `packages/shared`, `apps/api`, and `apps/dashboard` |
| `pnpm lint`                                  | Run ESLint across the monorepo                                               |
| `pnpm typecheck`                             | Run TypeScript (`tsc --noEmit`) across all workspaces                        |
| `pnpm format:check`                          | Check Prettier formatting                                                    |
| `pnpm --filter @invite/dashboard check:i18n` | Verify no hardcoded user-facing strings in TSX                               |
| `pnpm db:migrate:local`                      | Apply D1 migrations to local Wrangler/Miniflare D1                           |
| `pnpm db:migrate:remote`                     | Apply D1 migrations to remote Cloudflare D1                                  |
| `pnpm db:seed:local`                         | Seed local D1 with demo event (`Regular` x15, `VIP` x5, `Press` x3)          |

## Invitation Type Color Rules

- Valid `#RRGGBB` hex colors, unique per event.
- Perceptually distinct via CIE76 `deltaE76 >= 30` (`DELTA_E_THRESHOLD = 30`).
- Curated 10-color palette (`PALETTE_COLORS` + `DEFAULT_TYPE_COLORS`: Regular `#1D4ED8`, VIP `#EAB308`) verified with minimum pairwise `deltaE76 = 32.76` and minimum WCAG 2.1 text contrast `4.83:1` (choosing `#000000` or `#FFFFFF` automatically via `pickTextColor`).

## Cloudflare Free Plan Guardrails

- **Workers Free:** ~10 ms CPU per request, 100,000 requests/day, 128 MB RAM.
- **D1 Free:** 5,000,000 row reads/day, 100,000 row writes/day, 500 MB per database, max 50 queries per Worker invocation.
- **Batching caps:** Single-request invitation generation is capped at `400` (`MAX_INVITATIONS_PER_REQUEST`); for larger events (e.g., 800 guests), create up to 400 in `POST /api/events` and append remaining batches via `POST /api/events/:id/invitations`. `POST /api/scanner/sync` accepts up to `100` events per request (`MAX_SYNC_EVENTS_PER_REQUEST`) using bulk pre-fetch and batched writes.
- **Manifest pagination:** `GET /api/scanner/manifest` returns `types` on the first page (`cursor=0` / omitted) and `[]` on subsequent pages.
- **Local CORS:** `apps/api/wrangler.toml` sets `DASHBOARD_ORIGIN = "http://localhost:5173"` for local `pnpm dev`; override it in Cloudflare Pages/Workers environment variables for production.
- No R2, Durable Objects, Queues, or paid bindings are used.

## Manual Test Script (Stage 3 — Organizer Dashboard)

1. Start local services: `pnpm db:migrate:local`, set `ADMIN_SECRET` in `apps/api/.dev.vars`, and run `pnpm dev`.
2. Open `http://localhost:5173` (Arabic RTL by default; toggle **English** / **العربية** in the header) and sign in with `ADMIN_SECRET`.
3. Click **Create Event** -> Step 1: enter title, message (verify RTL/LTR auto-direction preview), seats per invitation -> **Next**.
4. Step 2: select **Regular** (`650`), **VIP** (`100`), and **Other** -> name `"Press"` (`50`). Verify total `800` and click **Create Event** (automatically chunks into `400` + appends).
5. On `/events/:id/design`, click **Go to Event Detail**.
6. Open the **Invitations** tab: filter by type (`VIP`, `Press`, `Regular`), clear filter, search `#0457`, click the label cell on `#0457` to edit and save a label, and test **Mark as Used** -> confirm in the dialog.
7. Return to **Overview**, click **Edit Type** on `"Press"` and rename it (e.g. `"Media"`).
8. Open the **Scanners** tab: create a scanner (`"Gate 1"`), verify the one-time key + pairing QR modal, close it, then click **Revoke** and confirm.

## Manual Test Script (Stage 4 — Design Studio & Export)

1. From Event Detail, click **Design Studio & Export** (`/events/:id/design`).
2. On the **Regular** tab, upload a background image (JPG/PNG/WebP; automatically downscaled to `<= 1600px` / `<= 1.5 MB`), drag/resize the QR box and message box, customize typography (`Cairo`, `Tajawal`, or `Amiri`) and chip/accent toggles, then click **Save Design**.
3. Switch to **VIP** (or a custom type tab), choose **Regular** in **Copy design from**, click **Copy**, adjust as needed, and click **Save Design**.
4. Click **Preview Invitation** to inspect the rendered invitation modal, then close it.
5. In **Export Invitations**, choose **JPEG** or **PNG** and **All types** (or **Selected types only**), then click **Export ZIP** (chunks into `<= 150` images per ZIP part).

### Stage 4 Dependencies

- `fflate` (`apps/dashboard`): Lightweight streaming ZIP writer (`ZipPassThrough`) to package up to 800+ invitations in `<= 150`-image ZIP parts client-side.
- `@napi-rs/canvas` (`apps/dashboard`, dev): Native Node Canvas implementation used in Vitest to verify 2D rendering and 800-image export performance.
- `jsqr` (`apps/dashboard`, dev): Pure-JS QR decoder used in Vitest to verify rendered QR payloads before and after JPEG compression.

## Security & Post-Event Purge (Stage 6)

See [SECURITY.md](./SECURITY.md) for the full threat model and implemented controls:

- **Rate limiting (Workers Free `[[ratelimits]]`):** `RL_GLOBAL` (120 req/60s per `CF-Connecting-IP`), `RL_AUTH_FAIL` (10 failed auths/60s per IP), and `RL_SYNC` (30 syncs/60s per scanner+IP).
- **Security headers & strict input validation:** CSP, HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` on API & Pages (`apps/dashboard/public/_headers`); strict Zod schemas (`.strict()`); 512 KiB streaming JSON body cap; CSV formula-injection prefixing.
- **Post-event purge:** Use the **Danger Zone** in Event Detail (requires typing `PURGE`) or `POST /api/events/:id/purge` with `{"confirm": true}` to delete `scan_events`, `invitations`, and `design_assets`, archive the event, and revoke active scanners.

## Release, Dry Run & Event-Day Operations

- **Deployment & APK Sideloading:** [DEPLOYMENT.md](./DEPLOYMENT.md) (`pnpm deploy:api`, `pnpm deploy:dashboard`, `flutter build apk --release`)
- **Load & Behavior Simulation:** `pnpm load-test -- --url <API_URL> --secret <ADMIN_SECRET>` (simulates 3 scanners x 300 scans across 3 types with overlaps)
- **Pre-Event Dry Run:** [DRY_RUN.md](./DRY_RUN.md)
- **Event-Day Runbook:** [EVENT_DAY_RUNBOOK.md](./EVENT_DAY_RUNBOOK.md)
- **MVP Acceptance Matrix:** [ACCEPTANCE_MATRIX.md](./ACCEPTANCE_MATRIX.md)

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

| Command                  | Description                                                                  |
| ------------------------ | ---------------------------------------------------------------------------- |
| `pnpm dev`               | Run `apps/api` (`wrangler dev`) and `apps/dashboard` (`vite`) in parallel    |
| `pnpm test`              | Run Vitest suites across `packages/shared`, `apps/api`, and `apps/dashboard` |
| `pnpm lint`              | Run ESLint across the monorepo                                               |
| `pnpm typecheck`         | Run TypeScript (`tsc --noEmit`) across all workspaces                        |
| `pnpm format:check`      | Check Prettier formatting                                                    |
| `pnpm db:migrate:local`  | Apply D1 migrations to local Wrangler/Miniflare D1                           |
| `pnpm db:migrate:remote` | Apply D1 migrations to remote Cloudflare D1                                  |
| `pnpm db:seed:local`     | Seed local D1 with demo event (`Regular` x15, `VIP` x5, `Press` x3)          |

## Invitation Type Color Rules

- Valid `#RRGGBB` hex colors, unique per event.
- Perceptually distinct via CIE76 `deltaE76 >= 30` (`DELTA_E_THRESHOLD = 30`).
- Curated 10-color palette (`PALETTE_COLORS` + `DEFAULT_TYPE_COLORS`: Regular `#1D4ED8`, VIP `#EAB308`) verified with minimum pairwise `deltaE76 = 32.76` and minimum WCAG 2.1 text contrast `4.83:1` (choosing `#000000` or `#FFFFFF` automatically via `pickTextColor`).

## Cloudflare Free Plan Guardrails

- **Workers Free:** ~10 ms CPU per request, 100,000 requests/day, 128 MB RAM.
- **D1 Free:** 5,000,000 row reads/day, 100,000 row writes/day, 500 MB per database, max 50 queries per Worker invocation.
- No R2, Durable Objects, Queues, or paid bindings are used.

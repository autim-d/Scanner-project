# Deployment Guide — دعوة-Invite (`invite`)

This guide takes **دعوة-Invite** live from a fresh clone on the **$0 Cloudflare Free Plan** (no payment card required) and builds the **Android Release APK** for gate phones.

---

## 1. Prerequisites

- **Node.js** 22+ and **pnpm** 10+ (`corepack enable`)
- **Cloudflare account** (free tier: Workers Free, D1 Free, Pages Free — no payment card required)
- **Flutter SDK** 3.x + Android SDK (API 34+ / Java 17) for building the Android scanner APK

From a fresh clone:

```bash
pnpm install
```

---

## 2. Create & Migrate Remote D1 Database

1. Authenticate Wrangler with your Cloudflare account:
   ```bash
   pnpm --filter @invite/api exec wrangler login
   ```
2. Create the D1 database:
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
4. Apply D1 migrations remotely:
   ```bash
   pnpm db:migrate:remote
   ```

---

## 3. Set Worker Secrets & Deploy the API Worker

1. Set a strong, random `ADMIN_SECRET` (never commit it to git or client bundles):
   ```bash
   pnpm --filter @invite/api exec wrangler secret put ADMIN_SECRET
   ```
2. Deploy the Worker (pre-deploy check: confirm `database_id` in `apps/api/wrangler.toml` is **not** still the `00000000-0000-0000-0000-000000000000` placeholder from step 2):
   ```bash
   pnpm deploy:api
   ```
3. Note the deployed Worker URL printed by Wrangler, e.g.:
   `https://invite-api.<your-subdomain>.workers.dev`
4. Verify the health endpoint:
   ```bash
   curl https://invite-api.<your-subdomain>.workers.dev/api/health
   ```

---

## 4. Build & Deploy the Dashboard (Cloudflare Pages)

1. Build the dashboard pointing `VITE_API_BASE_URL` at your live Worker URL (used for API calls and scanner pairing QR codes):
   - **Bash / macOS / Linux:**
     ```bash
     VITE_API_BASE_URL="https://invite-api.<your-subdomain>.workers.dev" pnpm build
     ```
   - **PowerShell (Windows):**
     ```powershell
     $env:VITE_API_BASE_URL="https://invite-api.<your-subdomain>.workers.dev"; pnpm build
     ```
2. Create the Pages project (first time only) and deploy `apps/dashboard/dist`:
   ```bash
   pnpm --filter @invite/dashboard exec wrangler pages project create invite-dashboard --production-branch main
   pnpm deploy:dashboard
   ```
3. Note the Pages URL printed by Wrangler, e.g.:
   `https://invite-dashboard.pages.dev`

---

## 5. Configure CORS (`DASHBOARD_ORIGIN`)

The API Worker restricts CORS to `DASHBOARD_ORIGIN`.

1. Update `[vars]` in `apps/api/wrangler.toml` (or set it via `wrangler secret put DASHBOARD_ORIGIN` / Cloudflare Dashboard Worker Variables):
   ```toml
   [vars]
   DASHBOARD_ORIGIN = "https://invite-dashboard.pages.dev"
   ```
2. Redeploy the Worker so the updated CORS origin takes effect:
   ```bash
   pnpm deploy:api
   ```
3. Open `https://invite-dashboard.pages.dev` in your browser, sign in with `ADMIN_SECRET`, and confirm `/api/events` loads without CORS errors.

---

## 6. Optional Custom Domains

1. **Dashboard Custom Domain (Pages):**
   - In Cloudflare Dashboard -> **Workers & Pages** -> `invite-dashboard` -> **Custom domains** -> **Set up a custom domain** (e.g., `invite.example.com`).
2. **API Custom Domain (Workers):**
   - In Cloudflare Dashboard -> **Workers & Pages** -> `invite-api` -> **Settings** -> **Domains & Routes** -> **Add** -> **Custom domain** (e.g., `api.invite.example.com`).
3. **Update CORS & Rebuild Dashboard:**
   - Set `DASHBOARD_ORIGIN = "https://invite.example.com"` in `apps/api/wrangler.toml` and run `pnpm deploy:api`.
   - Rebuild and redeploy the dashboard with `VITE_API_BASE_URL="https://api.invite.example.com"`:
     ```bash
     VITE_API_BASE_URL="https://api.invite.example.com" pnpm build
     pnpm deploy:dashboard
     ```

---

## 7. Release Android APK Build & Sideload Instructions

1. Verify Flutter toolchain and run scanner tests:
   ```bash
   cd apps/scanner
   flutter pub get
   flutter analyze
   flutter test
   ```
2. Build the release APK:
   ```bash
   # Universal APK (works on all Android ABIs):
   flutter build apk --release

   # Or smaller per-ABI APKs (recommended for faster transfer; most modern phones are arm64-v8a):
   flutter build apk --release --split-per-abi
   ```
3. Output file paths:
   - Universal: `apps/scanner/build/app/outputs/flutter-apk/app-release.apk`
   - ARM64: `apps/scanner/build/app/outputs/flutter-apk/app-arm64-v8a-release.apk`
4. Sideload onto gate Android phones:
   - **Option A (USB / ADB):**
     ```bash
     adb install -r apps/scanner/build/app/outputs/flutter-apk/app-release.apk
     ```
   - **Option B (Direct file transfer):** Copy the `.apk` to the phone (USB, local share, or private link), open it in the phone's file manager, and allow **"Install unknown apps"** when prompted.
   - _Signing note:_ `apps/scanner/android/app/build.gradle.kts` uses the debug signing config for `release` builds by default. For Play Store distribution or consistent in-place APK upgrades across different build machines, configure a shared release keystore in `android/app/build.gradle.kts` (and `android/key.properties`, gitignored).

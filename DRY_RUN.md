# Dry-Run Checklist — دعوة-Invite (`invite`)

Execute this numbered checklist end-to-end against your live Cloudflare deployment (or local `pnpm dev`) **before** the real event.

---

## Setup & Export (Dashboard)

1. **Sign in:** Open the live Dashboard URL (`https://invite-dashboard.pages.dev`), confirm Arabic RTL is active by default (test toggling **English** / **العربية**), and sign in with `ADMIN_SECRET`.
2. **Create 20-invitation test event:** Click **Create Event**:
   - Step 1: Enter title `"Dry Run Test"`, message `"أهلاً بكم في الحفل التجريبي"`, seats per invitation `1` -> **Next**.
   - Step 2: Select **Regular** (`12`, seating hint `"Main Hall"`), **VIP** (`5`, seating hint `"Front Rows"`), and **Other** -> `"Press"` (`3`, seating hint `"Media Balcony"`). Total = `20`. Click **Create Event**.
3. **Give each type a distinct theme:** On `/events/:id/design`:
   - **Regular:** Upload background A, place QR & message box, select `Cairo` font, click **Save Design**.
   - **VIP:** Upload background B, enable accent border/ribbon, set a custom message override, click **Save Design**.
   - **Press:** Upload background C (or use **Copy design from -> Regular** then change background/pill), click **Save Design**.
4. **Export invitations:** Click **Export ZIP** (`JPEG`, `All types`) and extract at least one image from each type (`Regular`, `VIP`, `Press`).

## WhatsApp Compression & Scanner Pairing

5. **WhatsApp round-trip:** Send 1–3 exported invitation images to yourself (or a test contact) via **WhatsApp** (standard photo compression, not "Document"), then open the received image on a second phone/screen.
6. **Pair 2 scanners:** In Event Detail -> **Scanners** tab:
   - Create `Gate 1` -> scan its pairing QR with **Scanner Phone 1**.
   - Create `Gate 2` -> scan its pairing QR with **Scanner Phone 2**.
7. **Prepare offline manifests:** On both phones, open the **Prepare** tab -> tap **Download Manifest** -> confirm `20 invitations` downloaded on each phone.

## Offline Gate Simulation (Airplane Mode)

8. **Enable Airplane Mode** on both Scanner Phone 1 and Scanner Phone 2.
9. **Scan WhatsApp-compressed QR:** On Scanner Phone 1, scan the WhatsApp-compressed QR image from Step 5 and confirm it decodes cleanly as **VALID**.
10. **Verify all 3 types on screen:** Scan at least one **Regular**, one **VIP**, and one **Press** invitation on Scanner Phone 1. For each scan, confirm the screen displays:
    - **Type name** (text)
    - **Type color** with high-contrast text
    - **Distinct shape glyph** (Circle for Regular, Star for VIP, Diamond for Press)
    - **Seating hint** (`"Main Hall"`, `"Front Rows"`, `"Media Balcony"`)
    - **Invitation number** (`#0001`..`#0020`)
11. **Scan duplicates (same phone):** Re-scan one of the already-scanned QR codes on Scanner Phone 1 -> confirm amber **ALREADY USED** banner with first scan time, gate name, and the type band.
12. **Scan a forwarded screenshot (across offline phones):** Scan an invitation on Scanner Phone 1 (already used there) using **Scanner Phone 2** while still in Airplane Mode -> confirm Phone 2 shows **VALID** locally (expected offline behavior before sync).
13. **Manual entry:** On Scanner Phone 1, switch to **Manual Entry**, enter the `NNNN-XXXX` code printed beneath an unused invitation's QR -> confirm **MANUAL VALID** (green) and type band display.

## Online Sync, Live Type Edit & Verification

14. **Edit a type while online:** In the Dashboard (Event Detail -> **Overview**), click **Edit Type** on `"Press"`, rename it to `"Media"`, and pick a different distinct color -> **Save**.
15. **Reconnect & sync:** Disable Airplane Mode on Scanner Phone 1 and Scanner Phone 2, and tap **Sync** on both:
    - Confirm Phone 2 reports the cross-gate duplicate from Step 12 in its sync summary.
    - Scan an unused `"Media"` invitation (or view **History** / **Stats**) on Phone 1 and confirm the scanner now displays **`"Media"`** in the **new color**.
16. **Verify dashboard counts:** Refresh Event Detail -> **Overview** and confirm overall `used` and per-type `usedCount` (`Regular`, `VIP`, `Media`) match the exact unique invitations scanned.
17. **Revoke one scanner:** In **Scanners** tab, click **Revoke** on `Gate 2` and confirm. Tap **Sync** on Scanner Phone 2 and verify it is blocked (`401` / revoked message).
18. **Purge the test event:** Scroll to **Danger Zone — Purge Event Data** on Event Detail -> click **Purge Event Data** -> type `PURGE` -> confirm. Verify invitations, scan logs, and design assets are deleted and the event is archived.

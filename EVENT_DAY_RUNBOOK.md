# Event-Day Runbook — دعوة-Invite (`invite`)

## Timeline

### T-7 Days (Setup & Dry Run)

- [ ] Verify Cloudflare Worker (`invite-api`), D1 (`invite-db`), and Pages (`invite-dashboard`) are deployed and `/api/health` returns `{"ok":true}`.
- [ ] Create the real event (e.g., 800 invitations split across `Regular`, `VIP`, and any custom types).
- [ ] Upload type backgrounds, finalize layouts in Design Studio, and export all invitation ZIPs.
- [ ] **Backup:** Save the exported invitation ZIPs **and** download `export.csv` (`?includeTokens=false` for gate fallback; keep `?includeTokens=true` encrypted/offline only if re-export is ever needed).
- [ ] Sideload the release APK onto all gate Android phones and complete [DRY_RUN.md](./DRY_RUN.md).

### T-1 Day (Pre-Event Prep)

- [ ] Charge all gate phones to 100% and pack power banks.
- [ ] Create one scanner entry per physical gate (`Gate 1`, `Gate 2`, ...) in the Dashboard.
- [ ] Pair each gate phone and tap **Download Manifest** on Wi-Fi; confirm total count matches the event total.
- [ ] Print (or save offline on gate supervisors' phones) the **Fallback CSV** (`number`, `type_name`, `manual_code`) in case of hardware/camera failure.
- [ ] Verify no last-minute type additions or invitation appends are pending; if any were made, tap **Download Manifest** again on every phone.

### T-2 Hours (Gate Readiness)

- [ ] On each gate phone, run a quick **Sync** while online to pull any final type edits or pre-event manual overrides.
- [ ] Switch gate phones to **Airplane Mode** (or disable mobile data if venue signal is congested; re-enable briefly only for periodic multi-gate syncs).
- [ ] Keep screen brightness high and auto-lock timeout >= 5 minutes.
- [ ] Brief gate staff using the **Staff Briefing** section below.

---

## At the Gate — Staff Briefing

### 1. Invitation Type Legend (Update seating hints per event)

| Type                             | Default Color          | Shape Glyph       | Where to Send Guest                                     |
| -------------------------------- | ---------------------- | ----------------- | ------------------------------------------------------- |
| **Regular**                      | Blue (`#1D4ED8`)       | **Circle** (`●`)  | Main seating / General hall                             |
| **VIP**                          | Gold (`#EAB308`)       | **Star** (`★`)    | Front rows / VIP section                                |
| **Custom** (e.g. Press / Family) | Distinct palette color | **Diamond** (`◆`) | Follow the **seating hint** shown on the scanner screen |

> Always read **both** the **type name** and **seating hint** on the scanner screen — never rely on color alone.

### 2. Scan Status Colors

| Banner Color | Status                   | Meaning & Staff Action                                                                                                                            |
| ------------ | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Green**    | `VALID` / `MANUAL VALID` | Admit guest(s) (check `seatsPerInvitation` if > 1) and direct them using the type name + seating hint.                                            |
| **Amber**    | `ALREADY USED`           | **Do not admit automatically.** Show the guest the first-scan timestamp and gate name displayed on screen, and escalate to the gate supervisor.   |
| **Red**      | `INVALID`                | Unrecognized QR/code. Ask the guest to increase phone brightness or try **Manual Entry** (`NNNN-XXXX`); if still invalid, escalate to supervisor. |

### 3. Camera Failure or Damaged QR Fallback

1. If the QR is blurry, cracked-screen, or camera autofocus fails:
   - Tap the **Manual Entry** tab on the scanner app.
   - Type the `NNNN-XXXX` code printed directly below the QR on the guest's invitation (e.g. `0457-9K2M`).
   - Tap **Verify** — the app hashes `NNNN-XXXX` locally and shows the exact same type band and status.
2. If the scanner phone itself fails (battery/hardware):
   - Use the **Backup Fallback CSV** (`number`, `type_name`, `manual_code`) saved offline on the supervisor's phone or printed on paper to verify `#NNNN` + `XXXX` and mark it off manually, then update via Dashboard **Invitations** tab (`Mark as Used`) after the event.

---

## After the Event

1. **Final Sync:** Reconnect all gate phones to the internet and tap **Sync** on each until `pending = 0`.
2. **Verify & Export Attendance:**
   - Open Event Detail -> **Overview** to review overall and per-type attendance (`usedCount / totalCount`).
   - Download `export.csv` from the Dashboard for your post-event attendance record.
3. **Revoke & Purge:**
   - Revoke scanner keys in the **Scanners** tab if devices are being returned.
   - In **Danger Zone — Purge Event Data**, click **Purge Event Data**, type `PURGE`, and confirm. This permanently deletes all invitation tokens, `scan_events`, and `design_assets`, archives the event, and revokes any remaining scanners.

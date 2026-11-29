# invite — Offline-First Android Gate Scanner

Flutter Android gate scanner (`app.invite.invite`, display name **دعوة-Invite**) for validating digital invitation QR codes and manual codes (`NNNN-XXXX`) fully offline.

## Local Storage Justification

- **`sqflite` (+ `sqflite_common_ffi` in tests):** Chosen over `drift` because it requires zero `build_runner` code generation, supports fast batched transactions for 800+ invitations, and runs real SQLite in-memory tests on host machines via `sqflite_common_ffi`.
- **`flutter_secure_storage`:** Stores the scanner bearer key (`SCANNER_KEY`) in Android Keystore / EncryptedSharedPreferences.
- **`mobile_scanner` (bundled ML Kit):** Uses the bundled on-device ML Kit barcode model so QR scanning works in airplane mode on first launch without Google Play Services downloads.

## Verification Commands

```bash
cd apps/scanner
flutter pub get
flutter analyze
flutter test
```

### Wrangler Dev Integration Script

With the API running locally (`pnpm --filter @invite/api dev` on `http://127.0.0.1:8787`) and a valid `SCANNER_KEY` created from the dashboard:

```bash
cd apps/scanner
dart run test/integration/wrangler_sync_integration.dart <SCANNER_KEY> http://127.0.0.1:8787
```

## Manual Test Script (Offline Gate Scanning)

1. In the Organizer Dashboard, create an event with **3 types** (`Regular`, `VIP`, and a custom type like `Press`) and create a scanner (`Gate 1`) to display its pairing QR.
2. Open the **دعوة-Invite** Android app, scan the pairing QR (or enter API URL, Event ID, and Key manually).
3. On the **Prepare** tab, tap **Download Manifest** and verify the downloaded count and timestamp.
4. Enable **Airplane Mode** on the Android phone.
5. On the **Scan** tab, scan **20 QR codes** across all 3 types (plus at least 1 manual `NNNN-XXXX` code), then re-scan **3 duplicates**:
   - Verify each valid scan shows the green banner + large type band in the type color with high-contrast label, distinct glyph (circle / star / diamond), seating hint, `#number`, and distinct audio/haptic feedback (double chime/pulse for VIP).
   - Verify each duplicate shows the amber **ALREADY USED** banner with the first scan time and device name, plus the type band.
   - Verify per-type `used/total` counters in the header and filterable **History** tab update immediately.
6. Disable Airplane Mode, tap **Sync** (or wait for automatic connectivity sync), and verify the dashboard's **Overview** per-type `usedCount` matches the 20 scanned invitations.

## Release APK Build Instructions (Sideloading)

1. Ensure Android SDK (API 34+ / Java 17) is installed and `flutter doctor` passes.
2. Build a universal release APK or smaller per-ABI APKs:
   ```bash
   cd apps/scanner
   flutter build apk --release
   # Or smaller per-ABI APKs:
   flutter build apk --release --split-per-abi
   ```
3. Output APK location:
   - Universal: `apps/scanner/build/app/outputs/flutter-apk/app-release.apk`
   - Per-ABI: `apps/scanner/build/app/outputs/flutter-apk/app-arm64-v8a-release.apk`
4. Sideload via USB (`adb install apps/scanner/build/app/outputs/flutter-apk/app-release.apk`) or transfer the APK to the gate phones and allow "Install unknown apps".
   - Note: `android/app/build.gradle.kts` currently uses the debug signing config for `release` builds; configure a release keystore before distributing outside internal testing.

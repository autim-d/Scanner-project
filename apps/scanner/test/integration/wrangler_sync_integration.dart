// Integration test script: runs ScannerDatabase + SyncService against a live wrangler dev API.
// Usage (with `pnpm --filter @invite/api dev` running on 127.0.0.1:8787):
//   dart run test/integration/wrangler_sync_integration.dart <SCANNER_KEY> [API_BASE]

import 'dart:io';
import 'package:invite/data/scanner_api.dart';
import 'package:invite/data/scanner_database.dart';
import 'package:invite/domain/sync_service.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

Future<void> main(List<String> args) async {
  if (args.isEmpty) {
    stderr.writeln('Usage: dart run test/integration/wrangler_sync_integration.dart <SCANNER_KEY> [API_BASE]');
    exit(2);
  }
  final scannerKey = args[0];
  final apiBase = args.length > 1 ? args[1] : 'http://127.0.0.1:8787';

  sqfliteFfiInit();
  final db = await ScannerDatabase.open(
    factory: databaseFactoryFfi,
    path: inMemoryDatabasePath,
  );
  final api = HttpScannerApiClient();
  final sync = SyncService(db: db, api: api);

  try {
    stdout.writeln('1. Preparing manifest from $apiBase ...');
    final first = await sync.prepareFullManifest(
      apiBase: apiBase,
      scannerKey: scannerKey,
      onProgress: (p) => stdout.writeln('   page ${p.pages}: ${p.downloadedInvitations} invitations'),
    );
    stdout.writeln('   Prepared event "${first.eventTitle}" with ${first.types.length} types.');

    stdout.writeln('2. Running sync against $apiBase ...');
    final syncRes = await sync.syncPending(
      apiBase: apiBase,
      scannerKey: scannerKey,
      deviceId: 'wrangler-integration-test',
    );
    if (!syncRes.ok) {
      stderr.writeln('Sync failed: ${syncRes.errorMessage}');
      exit(1);
    }
    stdout.writeln(
      '   Sync OK: confirmed=${syncRes.confirmedCount}, delta=${syncRes.deltaCount}, types=${syncRes.typesCount}',
    );
  } finally {
    await db.close();
  }
}

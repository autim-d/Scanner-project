import 'package:flutter_test/flutter_test.dart';
import 'package:invite/data/scanner_api.dart';
import 'package:invite/data/scanner_database.dart';
import 'package:invite/domain/hash_utils.dart';
import 'package:invite/domain/models.dart';
import 'package:invite/domain/sync_service.dart';
import 'package:invite/domain/verification_service.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class _FakeScannerApiClient implements ScannerApiClient {
  _FakeScannerApiClient({
    this.onSync,
    this.onFetchManifest,
  });

  Future<SyncBatchResponse> Function(
    List<PendingScanEvent> events,
    String? cursor,
  )? onSync;

  Future<ManifestPageResponse> Function(String? cursor)? onFetchManifest;

  @override
  Future<ManifestPageResponse> fetchManifestPage({
    required String apiBase,
    required String scannerKey,
    String? cursor,
    int limit = 500,
  }) async {
    if (onFetchManifest != null) {
      return onFetchManifest!(cursor);
    }
    throw UnimplementedError();
  }

  @override
  Future<SyncBatchResponse> syncEvents({
    required String apiBase,
    required String scannerKey,
    required String deviceId,
    String? cursor,
    required List<PendingScanEvent> events,
  }) {
    return onSync!(events, cursor);
  }
}

void main() {
  sqfliteFfiInit();

  Future<ScannerDatabase> openMemDb() => ScannerDatabase.open(
        factory: databaseFactoryFfi,
        path: inMemoryDatabasePath,
      );

  const regType = InvitationTypeModel(
    id: 'type-reg',
    name: 'Regular',
    color: '#1D4ED8',
    kind: InvitationTypeKind.regular,
    seatingHint: 'Main Hall',
  );
  const vipType = InvitationTypeModel(
    id: 'type-vip',
    name: 'VIP',
    color: '#EAB308',
    kind: InvitationTypeKind.vip,
    seatingHint: 'Front Rows',
  );

  test('PairingConfig.tryParseQr parses valid payload and rejects invalid', () {
    final valid = PairingConfig.tryParseQr(
      '{"v":1,"api":"https://api.example.com/","eventId":"evt-1","key":"secret-key"}',
    );
    expect(valid, isNotNull);
    expect(valid!.normalizedApiBase, 'https://api.example.com');
    expect(valid.eventId, 'evt-1');
    expect(valid.key, 'secret-key');

    expect(PairingConfig.tryParseQr('not-json'), isNull);
    expect(PairingConfig.tryParseQr('{"v":2,"api":"https://a.com","eventId":"1","key":"k"}'), isNull);
  });

  test('VerificationService handles valid, already_used, invalid, manual_valid, and 2s debounce', () async {
    final db = await openMemDb();
    addTearDown(db.close);

    final token1 = 'AbCdEfGhIjKlMnOpQrStUv';
    final manual1 = '0001-K9M2';
    final token2 = 'ZxYwVuTsRqPoNmLkJiHgFe';
    final manual2 = '0002-P4Q7';

    await db.replaceManifest(
      types: [regType, vipType],
      invitations: [
        InvitationRecord(
          number: 1,
          typeId: regType.id,
          tokenHash: sha256Hex(token1),
          manualHash: sha256Hex(manual1),
        ),
        InvitationRecord(
          number: 2,
          typeId: vipType.id,
          tokenHash: sha256Hex(token2),
          manualHash: sha256Hex(manual2),
        ),
      ],
    );

    var now = DateTime.utc(2026, 11, 29, 10, 0, 0);
    final verifier = VerificationService(
      db: db,
      clock: () => now,
      debounceWindow: const Duration(seconds: 2),
    );

    // 1. Valid QR scan
    final resValid = await verifier.verifyQrPayload(token1, deviceName: 'Gate 1', seatsPerInvitation: 2);
    expect(resValid.result, ScanResultKind.valid);
    expect(resValid.type?.name, 'Regular');
    expect(resValid.invitation?.number, 1);
    expect(resValid.seatsPerInvitation, 2);

    // 2. Same QR within 2s -> debounced
    now = now.add(const Duration(milliseconds: 800));
    final resDebounced = await verifier.verifyQrPayload(token1, deviceName: 'Gate 1');
    expect(resDebounced.debounced, isTrue);

    // 3. Same QR after 2s -> ALREADY_USED with first scan time & device
    now = now.add(const Duration(seconds: 3));
    final resUsed = await verifier.verifyQrPayload(token1, deviceName: 'Gate 1');
    expect(resUsed.result, ScanResultKind.alreadyUsed);
    expect(resUsed.firstUsedBy, 'Gate 1');
    expect(resUsed.firstUsedAt, isNotNull);

    // 4. Invalid QR
    final resInvalid = await verifier.verifyQrPayload('unknown_token_12345678', deviceName: 'Gate 1');
    expect(resInvalid.result, ScanResultKind.invalid);

    // 5. Manual entry (lowercase/unpadded) -> MANUAL_VALID
    final resManual = await verifier.verifyManualCode('2-p4q7', deviceName: 'Gate 1');
    expect(resManual.result, ScanResultKind.manualValid);
    expect(resManual.type?.kind, InvitationTypeKind.vip);
    expect(resManual.invitation?.number, 2);

    expect(await db.getPendingCount(), 4);
  });

  test('SyncService retries with backoff on partial failure, merges delta (earliest wins), and refreshes types', () async {
    final db = await openMemDb();
    addTearDown(db.close);

    final tok1 = 'tok_0001_abcdefghijklm';
    final tok2 = 'tok_0002_abcdefghijklm';
    await db.replaceManifest(
      types: [regType, vipType],
      invitations: [
        InvitationRecord(
          number: 1,
          typeId: regType.id,
          tokenHash: sha256Hex(tok1),
          manualHash: sha256Hex('0001-AAAA'),
        ),
        InvitationRecord(
          number: 2,
          typeId: vipType.id,
          tokenHash: sha256Hex(tok2),
          manualHash: sha256Hex('0002-BBBB'),
          usedAt: '2026-11-29T10:05:00.000Z',
          usedBy: 'Gate 1',
        ),
      ],
    );

    final verifier = VerificationService(
      db: db,
      clock: () => DateTime.utc(2026, 11, 29, 10, 10, 0),
    );
    await verifier.verifyQrPayload(tok1, deviceName: 'Gate 1');
    expect(await db.getPendingCount(), 1);

    var attempts = 0;
    final delays = <Duration>[];
    final api = _FakeScannerApiClient(
      onSync: (events, cursor) async {
        attempts += 1;
        if (attempts == 1) {
          throw const ScannerApiException(statusCode: 503, code: 'TEMP', message: 'Retry');
        }
        return SyncBatchResponse(
          accepted: events.map((e) => e.id).toList(),
          duplicates: const [],
          delta: [
            // Earlier remote scan for #2 should win over 10:05:00Z
            InvitationRecord(
              number: 2,
              typeId: vipType.id,
              tokenHash: sha256Hex(tok2),
              manualHash: sha256Hex('0002-BBBB'),
              usedAt: '2026-11-29T09:59:00.000Z',
            ),
          ],
          types: const [
            InvitationTypeModel(
              id: 'type-reg',
              name: 'General Admission',
              color: '#059669',
              kind: InvitationTypeKind.regular,
              seatingHint: 'North Wing',
            ),
            vipType,
          ],
          cursor: '2026-11-29T10:11:00.000Z',
        );
      },
    );

    final sync = SyncService(
      db: db,
      api: api,
      delayFn: (d) async => delays.add(d),
    );

    final res = await sync.syncPending(
      apiBase: 'https://api.example.com',
      scannerKey: 'key',
      deviceId: 'dev-1',
    );

    expect(res.ok, isTrue);
    expect(res.confirmedCount, 1);
    expect(delays, [const Duration(milliseconds: 400)]);
    expect(await db.getPendingCount(), 0);

    // Confirmed scan clears invitations.pending_sync
    final inv1AfterSync = await db.findByTokenHash(sha256Hex(tok1));
    expect(inv1AfterSync?.pendingSync, isFalse);

    // Earliest scan wins for #2
    final inv2 = await db.findByTokenHash(sha256Hex(tok2));
    expect(inv2?.usedAt, '2026-11-29T09:59:00.000Z');

    // Types table refreshed with renamed type & new color/seatingHint
    final refreshedReg = await db.getTypeById('type-reg');
    expect(refreshedReg?.name, 'General Admission');
    expect(refreshedReg?.color, '#059669');
    expect(refreshedReg?.seatingHint, 'North Wing');
  });

  test('SyncService stops on 401/403 revoked and preserves pending scans', () async {
    final db = await openMemDb();
    addTearDown(db.close);

    final tok1 = 'tok_0001_revoked_12345';
    await db.replaceManifest(
      types: [regType],
      invitations: [
        InvitationRecord(
          number: 1,
          typeId: regType.id,
          tokenHash: sha256Hex(tok1),
          manualHash: sha256Hex('0001-AAAA'),
        ),
      ],
    );

    final verifier = VerificationService(db: db);
    await verifier.verifyQrPayload(tok1, deviceName: 'Gate 1');

    final api = _FakeScannerApiClient(
      onSync: (_, _) async {
        throw const ScannerApiException(
          statusCode: 401,
          code: 'SCANNER_REVOKED',
          message: 'Revoked',
        );
      },
    );

    final sync = SyncService(db: db, api: api, delayFn: (_) async {});
    final res = await sync.syncPending(
      apiBase: 'https://api.example.com',
      scannerKey: 'revoked-key',
      deviceId: 'dev-1',
    );

    expect(res.revoked, isTrue);
    expect(res.ok, isFalse);
    expect(await db.getPendingCount(), 1);
  });

  test('SyncService.prepareFullManifest rejects mismatched eventId without wiping existing data', () async {
    final db = await openMemDb();
    addTearDown(db.close);

    final tok1 = 'tok_0001_existing_1234';
    await db.replaceManifest(
      types: [regType],
      invitations: [
        InvitationRecord(
          number: 1,
          typeId: regType.id,
          tokenHash: sha256Hex(tok1),
          manualHash: sha256Hex('0001-AAAA'),
        ),
      ],
    );

    final api = _FakeScannerApiClient(
      onFetchManifest: (_) async => const ManifestPageResponse(
        eventId: 'other-event',
        eventTitle: 'Other',
        seatsPerInvitation: 1,
        types: [vipType],
        invitations: [],
        cursor: null,
      ),
    );

    final sync = SyncService(db: db, api: api);
    await expectLater(
      () => sync.prepareFullManifest(
        apiBase: 'https://api.example.com',
        scannerKey: 'key',
        expectedEventId: 'expected-event',
        mismatchMessage: 'Mismatch',
      ),
      throwsA(isA<ScannerApiException>().having((e) => e.code, 'code', 'EVENT_ID_MISMATCH')),
    );

    // Existing manifest remains intact
    expect(await db.findByTokenHash(sha256Hex(tok1)), isNotNull);
  });

  test('replaceManifest and appendManifestPage preserve pending_scans, scan_history, and local used state', () async {
    final db = await openMemDb();
    addTearDown(db.close);

    final tok1 = 'tok_0001_pending_12345';
    final tok2 = 'tok_0002_pending_67890';
    final tok3 = 'tok_0003_appended_1111';

    await db.replaceManifest(
      types: [regType],
      invitations: [
        InvitationRecord(
          number: 1,
          typeId: regType.id,
          tokenHash: sha256Hex(tok1),
          manualHash: sha256Hex('0001-AAAA'),
        ),
        InvitationRecord(
          number: 2,
          typeId: regType.id,
          tokenHash: sha256Hex(tok2),
          manualHash: sha256Hex('0002-BBBB'),
        ),
      ],
    );

    final verifier = VerificationService(
      db: db,
      clock: () => DateTime.utc(2026, 11, 29, 12, 0, 0),
    );
    final scan1 = await verifier.verifyQrPayload(tok1, deviceName: 'Gate 1');
    final scan2 = await verifier.verifyQrPayload(tok2, deviceName: 'Gate 1');
    expect(scan1.result, ScanResultKind.valid);
    expect(scan2.result, ScanResultKind.valid);
    expect(await db.getPendingCount(), 2);

    // Re-download manifest (page 1 has #1, page 2 has #2 and newly appended #3)
    await db.replaceManifest(
      types: [regType],
      invitations: [
        InvitationRecord(
          number: 1,
          typeId: regType.id,
          tokenHash: sha256Hex(tok1),
          manualHash: sha256Hex('0001-AAAA'),
        ),
      ],
    );
    await db.appendManifestPage([
      InvitationRecord(
        number: 2,
        typeId: regType.id,
        tokenHash: sha256Hex(tok2),
        manualHash: sha256Hex('0002-BBBB'),
      ),
      InvitationRecord(
        number: 3,
        typeId: regType.id,
        tokenHash: sha256Hex(tok3),
        manualHash: sha256Hex('0003-CCCC'),
      ),
    ]);

    expect(await db.getPendingCount(), 2);
    final history = await db.queryHistory();
    expect(history.length, 2);

    final inv1After = await db.findByTokenHash(sha256Hex(tok1));
    final inv2After = await db.findByTokenHash(sha256Hex(tok2));
    final inv3After = await db.findByTokenHash(sha256Hex(tok3));
    expect(inv1After?.isUsed, isTrue);
    expect(inv1After?.pendingSync, isTrue);
    expect(inv2After?.isUsed, isTrue);
    expect(inv2After?.pendingSync, isTrue);
    expect(inv3After?.isUsed, isFalse);
  });
}

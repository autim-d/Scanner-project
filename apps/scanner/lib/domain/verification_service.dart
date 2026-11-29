import 'package:uuid/uuid.dart';
import '../data/scanner_database.dart';
import 'hash_utils.dart';
import 'models.dart';

class VerificationService {
  VerificationService({
    required this.db,
    Uuid? uuid,
    DateTime Function()? clock,
    this.debounceWindow = const Duration(seconds: 2),
  })  : _uuid = uuid ?? const Uuid(),
        _clock = clock ?? _defaultClock;

  static DateTime _defaultClock() => DateTime.now().toUtc();

  final ScannerDatabase db;
  final Uuid _uuid;
  final DateTime Function() _clock;
  final Duration debounceWindow;

  String? _lastPayload;
  DateTime? _lastScanTime;

  void resetDebounce() {
    _lastPayload = null;
    _lastScanTime = null;
  }

  Future<VerificationOutcome> verifyQrPayload(
    String rawPayload, {
    required String deviceName,
    int seatsPerInvitation = 1,
  }) async {
    final payload = rawPayload.trim();
    final now = _clock();

    if (_lastPayload == payload &&
        _lastScanTime != null &&
        now.difference(_lastScanTime!) < debounceWindow) {
      return VerificationOutcome(
        result: ScanResultKind.invalid,
        seatsPerInvitation: seatsPerInvitation,
        debounced: true,
      );
    }
    _lastPayload = payload;
    _lastScanTime = now;

    if (payload.isEmpty) {
      return VerificationOutcome(
        result: ScanResultKind.invalid,
        seatsPerInvitation: seatsPerInvitation,
      );
    }

    final hash = sha256Hex(payload);
    final inv = await db.findByTokenHash(hash);
    return _evaluateInvitation(
      inv: inv,
      hash: hash,
      nowIso: now.toIso8601String(),
      deviceName: deviceName,
      seatsPerInvitation: seatsPerInvitation,
      isManual: false,
    );
  }

  Future<VerificationOutcome> verifyManualCode(
    String rawCode, {
    required String deviceName,
    int seatsPerInvitation = 1,
  }) async {
    final normalized = normalizeManualCode(rawCode);
    final nowIso = _clock().toIso8601String();
    if (normalized == null) {
      return VerificationOutcome(
        result: ScanResultKind.invalid,
        seatsPerInvitation: seatsPerInvitation,
      );
    }

    final hash = sha256Hex(normalized);
    final inv = await db.findByManualHash(hash);
    return _evaluateInvitation(
      inv: inv,
      hash: hash,
      nowIso: nowIso,
      deviceName: deviceName,
      seatsPerInvitation: seatsPerInvitation,
      isManual: true,
    );
  }

  Future<VerificationOutcome> _evaluateInvitation({
    required InvitationRecord? inv,
    required String hash,
    required String nowIso,
    required String deviceName,
    required int seatsPerInvitation,
    required bool isManual,
  }) async {
    final scanId = _uuid.v4();
    if (inv == null) {
      await db.recordNonValidScan(
        scanId: scanId,
        number: null,
        typeId: null,
        hashToSync: hash,
        result: ScanResultKind.invalid,
        scannedAt: nowIso,
        usedBy: null,
      );
      return VerificationOutcome(
        result: ScanResultKind.invalid,
        seatsPerInvitation: seatsPerInvitation,
      );
    }

    final type = await db.getTypeById(inv.typeId);

    if (inv.isUsed) {
      await db.recordNonValidScan(
        scanId: scanId,
        number: inv.number,
        typeId: inv.typeId,
        hashToSync: hash,
        result: ScanResultKind.alreadyUsed,
        scannedAt: nowIso,
        usedBy: inv.usedBy,
      );
      return VerificationOutcome(
        result: ScanResultKind.alreadyUsed,
        invitation: inv,
        type: type,
        firstUsedAt: inv.usedAt,
        firstUsedBy: inv.usedBy,
        seatsPerInvitation: seatsPerInvitation,
      );
    }

    final validResult = isManual ? ScanResultKind.manualValid : ScanResultKind.valid;
    await db.markUsedAndEnqueueScan(
      number: inv.number,
      typeId: inv.typeId,
      scanId: scanId,
      hashToSync: hash,
      result: validResult,
      scannedAt: nowIso,
      usedBy: deviceName,
    );

    final updated = InvitationRecord(
      number: inv.number,
      typeId: inv.typeId,
      tokenHash: inv.tokenHash,
      manualHash: inv.manualHash,
      usedAt: nowIso,
      usedBy: deviceName,
      pendingSync: true,
    );

    return VerificationOutcome(
      result: validResult,
      invitation: updated,
      type: type,
      seatsPerInvitation: seatsPerInvitation,
    );
  }
}

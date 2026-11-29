import 'dart:convert';

enum InvitationTypeKind {
  regular,
  vip,
  custom;

  static InvitationTypeKind fromApi(String raw) {
    switch (raw) {
      case 'regular':
        return InvitationTypeKind.regular;
      case 'vip':
        return InvitationTypeKind.vip;
      default:
        return InvitationTypeKind.custom;
    }
  }
}

enum ScanResultKind {
  valid('VALID'),
  alreadyUsed('ALREADY_USED'),
  invalid('INVALID'),
  manualValid('MANUAL_VALID');

  const ScanResultKind(this.apiValue);
  final String apiValue;

  static ScanResultKind fromApi(String raw) {
    switch (raw) {
      case 'VALID':
        return ScanResultKind.valid;
      case 'ALREADY_USED':
        return ScanResultKind.alreadyUsed;
      case 'MANUAL_VALID':
        return ScanResultKind.manualValid;
      default:
        return ScanResultKind.invalid;
    }
  }
}

class InvitationTypeModel {
  const InvitationTypeModel({
    required this.id,
    required this.name,
    required this.color,
    required this.kind,
    this.seatingHint,
    this.sortOrder = 0,
  });

  final String id;
  final String name;
  final String color;
  final InvitationTypeKind kind;
  final String? seatingHint;
  final int sortOrder;

  factory InvitationTypeModel.fromJson(Map<String, dynamic> json, [int sortOrder = 0]) {
    return InvitationTypeModel(
      id: json['id'] as String,
      name: json['name'] as String,
      color: (json['color'] as String).toUpperCase(),
      kind: InvitationTypeKind.fromApi(json['kind'] as String? ?? 'custom'),
      seatingHint: json['seatingHint'] as String?,
      sortOrder: sortOrder,
    );
  }
}

class InvitationRecord {
  const InvitationRecord({
    required this.number,
    required this.typeId,
    required this.tokenHash,
    required this.manualHash,
    this.usedAt,
    this.usedBy,
    this.pendingSync = false,
  });

  final int number;
  final String typeId;
  final String tokenHash;
  final String manualHash;
  final String? usedAt;
  final String? usedBy;
  final bool pendingSync;

  bool get isUsed => usedAt != null && usedAt!.isNotEmpty;

  factory InvitationRecord.fromApiJson(Map<String, dynamic> json) {
    final usedAt = json['used_at'] as String?;
    return InvitationRecord(
      number: (json['number'] as num).toInt(),
      typeId: json['typeId'] as String,
      tokenHash: json['token_hash'] as String,
      manualHash: json['manual_hash'] as String,
      usedAt: usedAt,
      usedBy: usedAt != null ? '__SERVER__' : null,
    );
  }
}

class PendingScanEvent {
  const PendingScanEvent({
    required this.id,
    required this.tokenHash,
    required this.result,
    required this.scannedAt,
  });

  final String id;
  final String tokenHash;
  final ScanResultKind result;
  final String scannedAt;

  Map<String, dynamic> toApiJson() => {
        'id': id,
        'token_hash': tokenHash,
        'result': result.apiValue,
        'scanned_at': scannedAt,
      };
}

class ScanHistoryItem {
  const ScanHistoryItem({
    required this.id,
    required this.number,
    required this.typeId,
    required this.typeName,
    required this.typeColor,
    required this.typeKind,
    required this.seatingHint,
    required this.result,
    required this.scannedAt,
    required this.usedBy,
    required this.synced,
  });

  final String id;
  final int? number;
  final String? typeId;
  final String? typeName;
  final String? typeColor;
  final InvitationTypeKind? typeKind;
  final String? seatingHint;
  final ScanResultKind result;
  final String scannedAt;
  final String? usedBy;
  final bool synced;
}

class TypeStats {
  const TypeStats({
    required this.type,
    required this.total,
    required this.used,
  });

  final InvitationTypeModel type;
  final int total;
  final int used;
}

class VerificationOutcome {
  const VerificationOutcome({
    required this.result,
    this.invitation,
    this.type,
    this.firstUsedAt,
    this.firstUsedBy,
    this.seatsPerInvitation = 1,
    this.debounced = false,
  });

  final ScanResultKind result;
  final InvitationRecord? invitation;
  final InvitationTypeModel? type;
  final String? firstUsedAt;
  final String? firstUsedBy;
  final int seatsPerInvitation;
  final bool debounced;
}

class PairingConfig {
  const PairingConfig({
    required this.apiBase,
    required this.eventId,
    required this.key,
  });

  final String apiBase;
  final String eventId;
  final String key;

  String get normalizedApiBase {
    final trimmed = apiBase.trim();
    return trimmed.endsWith('/') ? trimmed.substring(0, trimmed.length - 1) : trimmed;
  }

  static PairingConfig? tryParseQr(String raw) {
    try {
      final decoded = jsonDecode(raw);
      if (decoded is! Map<String, dynamic>) return null;
      if (decoded['v'] != 1) return null;
      final api = (decoded['api'] as String?)?.trim() ?? '';
      final eventId = (decoded['eventId'] as String?)?.trim() ?? '';
      final key = (decoded['key'] as String?)?.trim() ?? '';
      if (api.isEmpty || eventId.isEmpty || key.isEmpty) return null;
      final uri = Uri.tryParse(api);
      if (uri == null || !uri.hasScheme || (uri.scheme != 'http' && uri.scheme != 'https')) {
        return null;
      }
      return PairingConfig(apiBase: api, eventId: eventId, key: key);
    } catch (_) {
      return null;
    }
  }
}

class SyncDuplicateInfo {
  const SyncDuplicateInfo({
    required this.number,
    required this.typeId,
    required this.firstScannedAt,
    required this.firstScanner,
  });

  final int number;
  final String typeId;
  final String firstScannedAt;
  final String firstScanner;

  factory SyncDuplicateInfo.fromJson(Map<String, dynamic> json) {
    return SyncDuplicateInfo(
      number: (json['number'] as num).toInt(),
      typeId: json['typeId'] as String,
      firstScannedAt: json['firstScannedAt'] as String,
      firstScanner: json['firstScanner'] as String,
    );
  }
}

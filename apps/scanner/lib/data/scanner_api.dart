import 'dart:convert';
import 'package:http/http.dart' as http;
import '../domain/models.dart';

class ScannerApiException implements Exception {
  const ScannerApiException({
    required this.statusCode,
    required this.code,
    required this.message,
  });

  final int statusCode;
  final String code;
  final String message;

  bool get isRevokedOrUnauthorized => statusCode == 401 || statusCode == 403;

  @override
  String toString() => 'ScannerApiException($statusCode, $code): $message';
}

class ManifestPageResponse {
  const ManifestPageResponse({
    required this.eventId,
    required this.eventTitle,
    required this.seatsPerInvitation,
    required this.types,
    required this.invitations,
    required this.cursor,
  });

  final String eventId;
  final String eventTitle;
  final int seatsPerInvitation;
  final List<InvitationTypeModel> types;
  final List<InvitationRecord> invitations;
  final String? cursor;
}

class SyncBatchResponse {
  const SyncBatchResponse({
    required this.accepted,
    required this.duplicates,
    required this.delta,
    required this.types,
    required this.cursor,
  });

  final List<String> accepted;
  final List<SyncDuplicateInfo> duplicates;
  final List<InvitationRecord> delta;
  final List<InvitationTypeModel> types;
  final String cursor;
}

abstract class ScannerApiClient {
  Future<ManifestPageResponse> fetchManifestPage({
    required String apiBase,
    required String scannerKey,
    String? cursor,
    int limit = 500,
  });

  Future<SyncBatchResponse> syncEvents({
    required String apiBase,
    required String scannerKey,
    required String deviceId,
    String? cursor,
    required List<PendingScanEvent> events,
  });
}

class HttpScannerApiClient implements ScannerApiClient {
  HttpScannerApiClient({http.Client? client}) : _client = client ?? http.Client();

  final http.Client _client;

  @override
  Future<ManifestPageResponse> fetchManifestPage({
    required String apiBase,
    required String scannerKey,
    String? cursor,
    int limit = 500,
  }) async {
    final base = _normalizeBase(apiBase);
    final query = <String, String>{'limit': '$limit'};
    if (cursor != null && cursor.isNotEmpty) {
      query['cursor'] = cursor;
    }
    final uri = Uri.parse('$base/api/scanner/manifest').replace(queryParameters: query);
    final response = await _client
        .get(
          uri,
          headers: {'Authorization': 'Bearer $scannerKey'},
        )
        .timeout(const Duration(seconds: 20));

    final json = _decodeOrThrow(response);
    final event = json['event'] as Map<String, dynamic>;
    final typesJson = (json['types'] as List<dynamic>? ?? []);
    final invsJson = (json['invitations'] as List<dynamic>? ?? []);

    return ManifestPageResponse(
      eventId: event['id'] as String,
      eventTitle: event['title'] as String,
      seatsPerInvitation: (event['seatsPerInvitation'] as num?)?.toInt() ?? 1,
      types: [
        for (var i = 0; i < typesJson.length; i++)
          InvitationTypeModel.fromJson(typesJson[i] as Map<String, dynamic>, i),
      ],
      invitations: invsJson
          .map((e) => InvitationRecord.fromApiJson(e as Map<String, dynamic>))
          .toList(),
      cursor: json['cursor'] as String?,
    );
  }

  @override
  Future<SyncBatchResponse> syncEvents({
    required String apiBase,
    required String scannerKey,
    required String deviceId,
    String? cursor,
    required List<PendingScanEvent> events,
  }) async {
    final base = _normalizeBase(apiBase);
    final uri = Uri.parse('$base/api/scanner/sync');
    final response = await _client
        .post(
          uri,
          headers: {
            'Authorization': 'Bearer $scannerKey',
            'Content-Type': 'application/json',
          },
          body: jsonEncode({
            'deviceId': deviceId,
            if (cursor != null && cursor.isNotEmpty) 'cursor': cursor,
            'events': events.map((e) => e.toApiJson()).toList(),
          }),
        )
        .timeout(const Duration(seconds: 20));

    final json = _decodeOrThrow(response);
    final accepted = (json['accepted'] as List<dynamic>? ?? []).cast<String>();
    final duplicates = (json['duplicates'] as List<dynamic>? ?? [])
        .map((e) => SyncDuplicateInfo.fromJson(e as Map<String, dynamic>))
        .toList();
    final delta = (json['delta'] as List<dynamic>? ?? [])
        .map((e) => InvitationRecord.fromApiJson(e as Map<String, dynamic>))
        .toList();
    final typesJson = (json['types'] as List<dynamic>? ?? []);

    return SyncBatchResponse(
      accepted: accepted,
      duplicates: duplicates,
      delta: delta,
      types: [
        for (var i = 0; i < typesJson.length; i++)
          InvitationTypeModel.fromJson(typesJson[i] as Map<String, dynamic>, i),
      ],
      cursor: json['cursor'] as String? ?? DateTime.now().toUtc().toIso8601String(),
    );
  }

  Map<String, dynamic> _decodeOrThrow(http.Response response) {
    if (response.statusCode >= 200 && response.statusCode < 300) {
      return jsonDecode(response.body) as Map<String, dynamic>;
    }
    String code = 'HTTP_${response.statusCode}';
    String message = 'Request failed with status ${response.statusCode}';
    try {
      final parsed = jsonDecode(response.body) as Map<String, dynamic>;
      final err = parsed['error'] as Map<String, dynamic>?;
      if (err != null) {
        code = (err['code'] as String?) ?? code;
        message = (err['message'] as String?) ?? message;
      }
    } catch (_) {
      // Keep fallback message
    }
    throw ScannerApiException(
      statusCode: response.statusCode,
      code: code,
      message: message,
    );
  }

  String _normalizeBase(String apiBase) {
    final trimmed = apiBase.trim();
    return trimmed.endsWith('/') ? trimmed.substring(0, trimmed.length - 1) : trimmed;
  }
}

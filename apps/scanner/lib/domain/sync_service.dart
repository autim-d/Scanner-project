import 'dart:async';
import '../data/scanner_api.dart';
import '../data/scanner_database.dart';
import 'models.dart';

class PrepareProgress {
  const PrepareProgress({
    required this.downloadedInvitations,
    required this.pages,
  });

  final int downloadedInvitations;
  final int pages;
}

class SyncRunResult {
  const SyncRunResult({
    required this.confirmedCount,
    required this.duplicates,
    required this.deltaCount,
    required this.typesCount,
    required this.cursor,
    this.revoked = false,
    this.errorMessage,
  });

  final int confirmedCount;
  final List<SyncDuplicateInfo> duplicates;
  final int deltaCount;
  final int typesCount;
  final String? cursor;
  final bool revoked;
  final String? errorMessage;

  bool get ok => !revoked && errorMessage == null;
}

class SyncService {
  SyncService({
    required this.db,
    required this.api,
    Future<void> Function(Duration)? delayFn,
    this.maxBatchSize = 100,
    this.maxRetries = 3,
  }) : _delayFn = delayFn ?? Future<void>.delayed;

  final ScannerDatabase db;
  final ScannerApiClient api;
  final Future<void> Function(Duration) _delayFn;
  final int maxBatchSize;
  final int maxRetries;

  Future<ManifestPageResponse> prepareFullManifest({
    required String apiBase,
    required String scannerKey,
    String? expectedEventId,
    String? mismatchMessage,
    void Function(PrepareProgress)? onProgress,
  }) async {
    String? cursor;
    var pages = 0;
    var totalDownloaded = 0;
    ManifestPageResponse? firstPage;

    do {
      final page = await api.fetchManifestPage(
        apiBase: apiBase,
        scannerKey: scannerKey,
        cursor: cursor,
      );
      pages += 1;
      if (pages == 1 && expectedEventId != null && page.eventId != expectedEventId) {
        throw ScannerApiException(
          statusCode: 400,
          code: 'EVENT_ID_MISMATCH',
          message: mismatchMessage ?? 'Event ID does not match scanner key',
        );
      }
      totalDownloaded += page.invitations.length;

      if (pages == 1) {
        firstPage = page;
        await db.replaceManifest(
          types: page.types,
          invitations: page.invitations,
        );
      } else {
        await db.appendManifestPage(page.invitations);
      }

      onProgress?.call(
        PrepareProgress(downloadedInvitations: totalDownloaded, pages: pages),
      );
      cursor = page.cursor;
    } while (cursor != null && cursor.isNotEmpty);

    return firstPage!;
  }

  Future<SyncRunResult> syncPending({
    required String apiBase,
    required String scannerKey,
    required String deviceId,
    String? initialCursor,
  }) async {
    var cursor = initialCursor;
    var totalConfirmed = 0;
    var totalDelta = 0;
    var latestTypesCount = 0;
    final allDuplicates = <SyncDuplicateInfo>[];

    while (true) {
      final batch = await db.getPendingScans(limit: maxBatchSize);
      if (batch.isEmpty && totalConfirmed > 0) {
        break;
      }

      SyncBatchResponse? response;
      ScannerApiException? apiError;
      Object? unknownError;

      for (var attempt = 0; attempt <= maxRetries; attempt++) {
        try {
          response = await api.syncEvents(
            apiBase: apiBase,
            scannerKey: scannerKey,
            deviceId: deviceId,
            cursor: cursor,
            events: batch,
          );
          apiError = null;
          unknownError = null;
          break;
        } on ScannerApiException catch (e) {
          apiError = e;
          if (e.isRevokedOrUnauthorized || e.statusCode == 400) {
            break;
          }
          if (attempt < maxRetries) {
            await _delayFn(Duration(milliseconds: 400 * (1 << attempt)));
          }
        } catch (e) {
          unknownError = e;
          if (attempt < maxRetries) {
            await _delayFn(Duration(milliseconds: 400 * (1 << attempt)));
          }
        }
      }

      if (apiError != null) {
        if (apiError.isRevokedOrUnauthorized) {
          return SyncRunResult(
            confirmedCount: totalConfirmed,
            duplicates: allDuplicates,
            deltaCount: totalDelta,
            typesCount: latestTypesCount,
            cursor: cursor,
            revoked: true,
            errorMessage: apiError.message,
          );
        }
        return SyncRunResult(
          confirmedCount: totalConfirmed,
          duplicates: allDuplicates,
          deltaCount: totalDelta,
          typesCount: latestTypesCount,
          cursor: cursor,
          errorMessage: apiError.message,
        );
      }

      if (unknownError != null || response == null) {
        return SyncRunResult(
          confirmedCount: totalConfirmed,
          duplicates: allDuplicates,
          deltaCount: totalDelta,
          typesCount: latestTypesCount,
          cursor: cursor,
          errorMessage: unknownError?.toString(),
        );
      }

      if (response.accepted.isNotEmpty) {
        await db.markScansConfirmed(response.accepted);
        totalConfirmed += response.accepted.length;
      }

      await db.applyDeltaAndTypes(
        delta: response.delta,
        types: response.types,
      );

      totalDelta += response.delta.length;
      latestTypesCount = response.types.length;
      allDuplicates.addAll(response.duplicates);
      cursor = response.cursor;

      if (batch.isEmpty) {
        break;
      }
      // Guard against infinite loop if server did not accept anything from a non-empty batch
      if (response.accepted.isEmpty) {
        break;
      }
    }

    return SyncRunResult(
      confirmedCount: totalConfirmed,
      duplicates: allDuplicates,
      deltaCount: totalDelta,
      typesCount: latestTypesCount,
      cursor: cursor,
    );
  }
}

import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';
import '../domain/models.dart';

class ScannerDatabase {
  ScannerDatabase._(this._db);

  final Database _db;

  static Future<ScannerDatabase> open({
    DatabaseFactory? factory,
    String? path,
  }) async {
    final dbFactory = factory ?? databaseFactory;
    final dbPath = path ?? p.join(await dbFactory.getDatabasesPath(), 'invite_scanner.db');
    final db = await dbFactory.openDatabase(
      dbPath,
      options: OpenDatabaseOptions(
        version: 1,
        onCreate: (db, version) async {
          await db.execute('''
            CREATE TABLE types (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              color TEXT NOT NULL,
              kind TEXT NOT NULL,
              seating_hint TEXT,
              sort_order INTEGER NOT NULL DEFAULT 0
            )
          ''');
          await db.execute('''
            CREATE TABLE invitations (
              number INTEGER PRIMARY KEY,
              type_id TEXT NOT NULL,
              token_hash TEXT NOT NULL,
              manual_hash TEXT NOT NULL,
              used_at TEXT,
              used_by TEXT,
              pending_sync INTEGER NOT NULL DEFAULT 0
            )
          ''');
          await db.execute('CREATE INDEX idx_inv_token_hash ON invitations(token_hash)');
          await db.execute('CREATE INDEX idx_inv_manual_hash ON invitations(manual_hash)');
          await db.execute('CREATE INDEX idx_inv_type_id ON invitations(type_id)');

          await db.execute('''
            CREATE TABLE pending_scans (
              id TEXT PRIMARY KEY,
              token_hash TEXT NOT NULL,
              result TEXT NOT NULL,
              scanned_at TEXT NOT NULL
            )
          ''');

          await db.execute('''
            CREATE TABLE scan_history (
              id TEXT PRIMARY KEY,
              number INTEGER,
              type_id TEXT,
              result TEXT NOT NULL,
              scanned_at TEXT NOT NULL,
              used_by TEXT,
              synced INTEGER NOT NULL DEFAULT 0
            )
          ''');
          await db.execute('CREATE INDEX idx_history_scanned_at ON scan_history(scanned_at DESC)');
        },
      ),
    );
    return ScannerDatabase._(db);
  }

  Future<void> close() => _db.close();

  Future<void> _reapplyPendingScans(Transaction txn) async {
    final pendingRows = await txn.rawQuery('''
      SELECT p.id, p.token_hash, p.result, p.scanned_at, h.used_by
      FROM pending_scans p
      LEFT JOIN scan_history h ON h.id = p.id
      WHERE p.result IN ('VALID', 'MANUAL_VALID')
      ORDER BY p.scanned_at ASC
    ''');

    for (final row in pendingRows) {
      final hash = row['token_hash'] as String;
      final scannedAt = row['scanned_at'] as String;
      final usedBy = (row['used_by'] as String?) ?? '__LOCAL__';
      await txn.rawUpdate(
        '''
        UPDATE invitations
        SET used_at = CASE WHEN used_at IS NULL OR used_at > ? THEN ? ELSE used_at END,
            used_by = CASE WHEN used_at IS NULL OR used_at > ? THEN ? ELSE used_by END,
            pending_sync = 1
        WHERE token_hash = ? OR manual_hash = ?
        ''',
        [scannedAt, scannedAt, scannedAt, usedBy, hash, hash],
      );
    }
  }

  Future<void> replaceManifest({
    required List<InvitationTypeModel> types,
    required List<InvitationRecord> invitations,
  }) async {
    await _db.transaction((txn) async {
      await txn.delete('types');
      await txn.delete('invitations');

      final batch = txn.batch();
      for (var i = 0; i < types.length; i++) {
        final t = types[i];
        batch.insert('types', {
          'id': t.id,
          'name': t.name,
          'color': t.color,
          'kind': t.kind.name,
          'seating_hint': t.seatingHint,
          'sort_order': i,
        });
      }
      for (final inv in invitations) {
        batch.insert('invitations', {
          'number': inv.number,
          'type_id': inv.typeId,
          'token_hash': inv.tokenHash,
          'manual_hash': inv.manualHash,
          'used_at': inv.usedAt,
          'used_by': inv.usedBy,
          'pending_sync': 0,
        });
      }
      await batch.commit(noResult: true);
      await _reapplyPendingScans(txn);
    });
  }

  Future<void> appendManifestPage(List<InvitationRecord> invitations) async {
    if (invitations.isEmpty) return;
    await _db.transaction((txn) async {
      final batch = txn.batch();
      for (final inv in invitations) {
        batch.insert(
          'invitations',
          {
            'number': inv.number,
            'type_id': inv.typeId,
            'token_hash': inv.tokenHash,
            'manual_hash': inv.manualHash,
            'used_at': inv.usedAt,
            'used_by': inv.usedBy,
            'pending_sync': 0,
          },
          conflictAlgorithm: ConflictAlgorithm.replace,
        );
      }
      await batch.commit(noResult: true);
      await _reapplyPendingScans(txn);
    });
  }

  Future<InvitationTypeModel?> getTypeById(String typeId) async {
    final rows = await _db.query('types', where: 'id = ?', whereArgs: [typeId], limit: 1);
    if (rows.isEmpty) return null;
    return _mapType(rows.first);
  }

  Future<List<InvitationTypeModel>> getAllTypes() async {
    final rows = await _db.query('types', orderBy: 'sort_order ASC, name ASC');
    return rows.map(_mapType).toList();
  }

  Future<InvitationRecord?> findByTokenHash(String tokenHash) async {
    final rows = await _db.query(
      'invitations',
      where: 'token_hash = ?',
      whereArgs: [tokenHash],
      limit: 1,
    );
    if (rows.isEmpty) return null;
    return _mapInvitation(rows.first);
  }

  Future<InvitationRecord?> findByManualHash(String manualHash) async {
    final rows = await _db.query(
      'invitations',
      where: 'manual_hash = ?',
      whereArgs: [manualHash],
      limit: 1,
    );
    if (rows.isEmpty) return null;
    return _mapInvitation(rows.first);
  }

  Future<void> markUsedAndEnqueueScan({
    required int number,
    required String typeId,
    required String scanId,
    required String hashToSync,
    required ScanResultKind result,
    required String scannedAt,
    required String usedBy,
  }) async {
    await _db.transaction((txn) async {
      await txn.update(
        'invitations',
        {
          'used_at': scannedAt,
          'used_by': usedBy,
          'pending_sync': 1,
        },
        where: 'number = ?',
        whereArgs: [number],
      );
      await txn.insert('pending_scans', {
        'id': scanId,
        'token_hash': hashToSync,
        'result': result.apiValue,
        'scanned_at': scannedAt,
      });
      await txn.insert('scan_history', {
        'id': scanId,
        'number': number,
        'type_id': typeId,
        'result': result.apiValue,
        'scanned_at': scannedAt,
        'used_by': usedBy,
        'synced': 0,
      });
    });
  }

  Future<void> recordNonValidScan({
    required String scanId,
    required int? number,
    required String? typeId,
    required String hashToSync,
    required ScanResultKind result,
    required String scannedAt,
    required String? usedBy,
  }) async {
    await _db.transaction((txn) async {
      await txn.insert('pending_scans', {
        'id': scanId,
        'token_hash': hashToSync,
        'result': result.apiValue,
        'scanned_at': scannedAt,
      });
      await txn.insert('scan_history', {
        'id': scanId,
        'number': number,
        'type_id': typeId,
        'result': result.apiValue,
        'scanned_at': scannedAt,
        'used_by': usedBy,
        'synced': 0,
      });
    });
  }

  Future<List<PendingScanEvent>> getPendingScans({int limit = 100}) async {
    final rows = await _db.query(
      'pending_scans',
      orderBy: 'scanned_at ASC',
      limit: limit,
    );
    return rows
        .map(
          (r) => PendingScanEvent(
            id: r['id'] as String,
            tokenHash: r['token_hash'] as String,
            result: ScanResultKind.fromApi(r['result'] as String),
            scannedAt: r['scanned_at'] as String,
          ),
        )
        .toList();
  }

  Future<int> getPendingCount() async {
    final res = await _db.rawQuery('SELECT COUNT(*) AS cnt FROM pending_scans');
    return (res.first['cnt'] as num?)?.toInt() ?? 0;
  }

  Future<void> markScansConfirmed(List<String> ids) async {
    if (ids.isEmpty) return;
    await _db.transaction((txn) async {
      final batch = txn.batch();
      for (final id in ids) {
        batch.rawUpdate(
          '''
          UPDATE invitations
          SET pending_sync = 0
          WHERE number IN (
            SELECT number FROM scan_history WHERE id = ? AND number IS NOT NULL
          )
          ''',
          [id],
        );
        batch.delete('pending_scans', where: 'id = ?', whereArgs: [id]);
        batch.update('scan_history', {'synced': 1}, where: 'id = ?', whereArgs: [id]);
      }
      await batch.commit(noResult: true);
    });
  }

  /// Merges server delta (earliest scan wins) and replaces the local types table
  /// with the full current list returned by `/api/scanner/sync`.
  Future<void> applyDeltaAndTypes({
    required List<InvitationRecord> delta,
    required List<InvitationTypeModel> types,
  }) async {
    await _db.transaction((txn) async {
      if (types.isNotEmpty) {
        await txn.delete('types');
        final typeBatch = txn.batch();
        for (var i = 0; i < types.length; i++) {
          final t = types[i];
          typeBatch.insert('types', {
            'id': t.id,
            'name': t.name,
            'color': t.color,
            'kind': t.kind.name,
            'seating_hint': t.seatingHint,
            'sort_order': i,
          });
        }
        await typeBatch.commit(noResult: true);
      }

      for (final remote in delta) {
        final existingRows = await txn.query(
          'invitations',
          columns: ['number', 'used_at'],
          where: 'number = ?',
          whereArgs: [remote.number],
          limit: 1,
        );

        if (existingRows.isEmpty) {
          await txn.insert('invitations', {
            'number': remote.number,
            'type_id': remote.typeId,
            'token_hash': remote.tokenHash,
            'manual_hash': remote.manualHash,
            'used_at': remote.usedAt,
            'used_by': remote.usedAt != null ? '__REMOTE__' : null,
            'pending_sync': 0,
          });
          continue;
        }

        final localUsedAt = existingRows.first['used_at'] as String?;
        if (remote.usedAt == null) {
          // Admin manual reset to unused
          await txn.update(
            'invitations',
            {'used_at': null, 'used_by': null, 'pending_sync': 0},
            where: 'number = ?',
            whereArgs: [remote.number],
          );
        } else if (localUsedAt == null || remote.usedAt!.compareTo(localUsedAt) < 0) {
          // Earliest scan wins
          await txn.update(
            'invitations',
            {'used_at': remote.usedAt, 'used_by': '__REMOTE__', 'pending_sync': 0},
            where: 'number = ?',
            whereArgs: [remote.number],
          );
        }
      }
    });
  }

  Future<List<TypeStats>> getTypeStats() async {
    final rows = await _db.rawQuery('''
      SELECT
        t.id, t.name, t.color, t.kind, t.seating_hint, t.sort_order,
        COUNT(i.number) AS total_count,
        SUM(CASE WHEN i.used_at IS NOT NULL THEN 1 ELSE 0 END) AS used_count
      FROM types t
      LEFT JOIN invitations i ON i.type_id = t.id
      GROUP BY t.id
      ORDER BY t.sort_order ASC, t.name ASC
    ''');

    return rows.map((r) {
      final type = _mapType(r);
      return TypeStats(
        type: type,
        total: (r['total_count'] as num?)?.toInt() ?? 0,
        used: (r['used_count'] as num?)?.toInt() ?? 0,
      );
    }).toList();
  }

  Future<List<ScanHistoryItem>> queryHistory({
    String? search,
    String? typeId,
    int limit = 200,
  }) async {
    final whereParts = <String>[];
    final args = <Object?>[];

    if (typeId != null && typeId.isNotEmpty) {
      whereParts.add('h.type_id = ?');
      args.add(typeId);
    }

    final trimmed = search?.trim() ?? '';
    if (trimmed.isNotEmpty) {
      final numQuery = trimmed.replaceFirst('#', '');
      final parsedNum = int.tryParse(numQuery);
      if (parsedNum != null) {
        whereParts.add('(h.number = ? OR LOWER(COALESCE(t.name, \'\')) LIKE ?)');
        args.add(parsedNum);
        args.add('%${trimmed.toLowerCase()}%');
      } else {
        whereParts.add('LOWER(COALESCE(t.name, \'\')) LIKE ?');
        args.add('%${trimmed.toLowerCase()}%');
      }
    }

    final whereClause = whereParts.isEmpty ? '' : 'WHERE ${whereParts.join(' AND ')}';
    args.add(limit);

    final rows = await _db.rawQuery('''
      SELECT
        h.id, h.number, h.type_id, h.result, h.scanned_at, h.used_by, h.synced,
        t.name AS type_name, t.color AS type_color, t.kind AS type_kind, t.seating_hint
      FROM scan_history h
      LEFT JOIN types t ON t.id = h.type_id
      $whereClause
      ORDER BY h.scanned_at DESC
      LIMIT ?
    ''', args);

    return rows.map((r) {
      final kindRaw = r['type_kind'] as String?;
      return ScanHistoryItem(
        id: r['id'] as String,
        number: (r['number'] as num?)?.toInt(),
        typeId: r['type_id'] as String?,
        typeName: r['type_name'] as String?,
        typeColor: r['type_color'] as String?,
        typeKind: kindRaw != null ? InvitationTypeKind.fromApi(kindRaw) : null,
        seatingHint: r['seating_hint'] as String?,
        result: ScanResultKind.fromApi(r['result'] as String),
        scannedAt: r['scanned_at'] as String,
        usedBy: r['used_by'] as String?,
        synced: ((r['synced'] as num?)?.toInt() ?? 0) == 1,
      );
    }).toList();
  }

  Future<void> wipeAll() async {
    await _db.transaction((txn) async {
      await txn.delete('types');
      await txn.delete('invitations');
      await txn.delete('pending_scans');
      await txn.delete('scan_history');
    });
  }

  InvitationTypeModel _mapType(Map<String, Object?> r) {
    return InvitationTypeModel(
      id: r['id'] as String,
      name: r['name'] as String,
      color: (r['color'] as String).toUpperCase(),
      kind: InvitationTypeKind.fromApi(r['kind'] as String? ?? 'custom'),
      seatingHint: r['seating_hint'] as String?,
      sortOrder: (r['sort_order'] as num?)?.toInt() ?? 0,
    );
  }

  InvitationRecord _mapInvitation(Map<String, Object?> r) {
    return InvitationRecord(
      number: (r['number'] as num).toInt(),
      typeId: r['type_id'] as String,
      tokenHash: r['token_hash'] as String,
      manualHash: r['manual_hash'] as String,
      usedAt: r['used_at'] as String?,
      usedBy: r['used_by'] as String?,
      pendingSync: ((r['pending_sync'] as num?)?.toInt() ?? 0) == 1,
    );
  }
}

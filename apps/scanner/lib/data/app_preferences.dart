import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:uuid/uuid.dart';
import '../domain/models.dart';

abstract class SecureKeyStore {
  Future<String?> readKey();
  Future<void> writeKey(String key);
  Future<void> deleteKey();
}

class FlutterSecureKeyStore implements SecureKeyStore {
  FlutterSecureKeyStore([FlutterSecureStorage? storage])
      : _storage = storage ?? const FlutterSecureStorage();

  static const _kScannerKey = 'invite_scanner_key';
  final FlutterSecureStorage _storage;

  @override
  Future<String?> readKey() => _storage.read(key: _kScannerKey);

  @override
  Future<void> writeKey(String key) => _storage.write(key: _kScannerKey, value: key);

  @override
  Future<void> deleteKey() => _storage.delete(key: _kScannerKey);
}

class AppPreferences {
  AppPreferences(this._prefs, this._keyStore);

  final SharedPreferences _prefs;
  final SecureKeyStore _keyStore;

  static const _kApiBase = 'api_base';
  static const _kEventId = 'event_id';
  static const _kEventTitle = 'event_title';
  static const _kSeatsPerInvitation = 'seats_per_invitation';
  static const _kDeviceName = 'device_name';
  static const _kDeviceId = 'device_id';
  static const _kLocale = 'locale_code';
  static const _kLastPreparedAt = 'last_prepared_at';
  static const _kSyncCursor = 'sync_cursor';
  static const _kRevoked = 'scanner_revoked';

  static Future<AppPreferences> create({SecureKeyStore? keyStore}) async {
    final prefs = await SharedPreferences.getInstance();
    return AppPreferences(prefs, keyStore ?? FlutterSecureKeyStore());
  }

  Future<PairingConfig?> loadPairing() async {
    final api = _prefs.getString(_kApiBase);
    final eventId = _prefs.getString(_kEventId);
    final key = await _keyStore.readKey();
    if (api == null || api.isEmpty || eventId == null || eventId.isEmpty || key == null || key.isEmpty) {
      return null;
    }
    return PairingConfig(apiBase: api, eventId: eventId, key: key);
  }

  Future<void> savePairing(PairingConfig config) async {
    await _prefs.setString(_kApiBase, config.normalizedApiBase);
    await _prefs.setString(_kEventId, config.eventId);
    await _prefs.setBool(_kRevoked, false);
    await _keyStore.writeKey(config.key);
  }

  String get eventTitle => _prefs.getString(_kEventTitle) ?? '';
  Future<void> setEventTitle(String title) => _prefs.setString(_kEventTitle, title);

  int get seatsPerInvitation => _prefs.getInt(_kSeatsPerInvitation) ?? 1;
  Future<void> setSeatsPerInvitation(int seats) => _prefs.setInt(_kSeatsPerInvitation, seats);

  String get deviceName => _prefs.getString(_kDeviceName) ?? 'Gate 1';
  Future<void> setDeviceName(String name) => _prefs.setString(_kDeviceName, name);

  String getOrCreateDeviceId() {
    final existing = _prefs.getString(_kDeviceId);
    if (existing != null && existing.isNotEmpty) return existing;
    final created = const Uuid().v4();
    _prefs.setString(_kDeviceId, created);
    return created;
  }

  String get localeCode => _prefs.getString(_kLocale) ?? 'ar';
  Future<void> setLocaleCode(String code) => _prefs.setString(_kLocale, code);

  String? get lastPreparedAt => _prefs.getString(_kLastPreparedAt);
  Future<void> setLastPreparedAt(String iso) => _prefs.setString(_kLastPreparedAt, iso);

  String? get syncCursor => _prefs.getString(_kSyncCursor);
  Future<void> setSyncCursor(String? cursor) async {
    if (cursor == null || cursor.isEmpty) {
      await _prefs.remove(_kSyncCursor);
    } else {
      await _prefs.setString(_kSyncCursor, cursor);
    }
  }

  bool get isRevoked => _prefs.getBool(_kRevoked) ?? false;
  Future<void> setRevoked(bool value) => _prefs.setBool(_kRevoked, value);

  Future<void> clearEventCache() async {
    await _prefs.remove(_kEventTitle);
    await _prefs.remove(_kSeatsPerInvitation);
    await _prefs.remove(_kLastPreparedAt);
    await _prefs.remove(_kSyncCursor);
    await _prefs.remove(_kRevoked);
  }

  Future<void> wipeAll() async {
    await _keyStore.deleteKey();
    await _prefs.remove(_kApiBase);
    await _prefs.remove(_kEventId);
    await clearEventCache();
  }
}

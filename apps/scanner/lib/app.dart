import 'dart:async';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'data/app_preferences.dart';
import 'data/scanner_api.dart';
import 'data/scanner_database.dart';
import 'domain/models.dart';
import 'domain/sync_service.dart';
import 'domain/verification_service.dart';
import 'l10n/app_strings.dart';
import 'services/feedback_service.dart';
import 'ui/screens/history_screen.dart';
import 'ui/screens/pairing_screen.dart';
import 'ui/screens/prepare_screen.dart';
import 'ui/screens/scan_screen.dart';
import 'ui/screens/settings_screen.dart';

class InviteScannerApp extends StatefulWidget {
  const InviteScannerApp({
    super.key,
    required this.db,
    required this.prefs,
    required this.api,
    required this.feedback,
  });

  final ScannerDatabase db;
  final AppPreferences prefs;
  final ScannerApiClient api;
  final FeedbackService feedback;

  @override
  State<InviteScannerApp> createState() => _InviteScannerAppState();
}

class _InviteScannerAppState extends State<InviteScannerApp> {
  late final VerificationService _verifier;
  late final SyncService _syncService;
  final _messengerKey = GlobalKey<ScaffoldMessengerState>();

  PairingConfig? _pairing;
  bool _loading = true;
  bool _forceRepair = false;
  int _tabIndex = 0;

  late String _localeCode;
  late String _deviceName;
  late String _deviceId;
  late bool _isRevoked;
  String _eventTitle = '';
  int _seatsPerInvitation = 1;
  String? _lastPreparedAt;

  bool _isOnline = true;
  bool _isSyncing = false;
  int _pendingCount = 0;
  List<TypeStats> _stats = const [];
  List<InvitationTypeModel> _types = const [];
  List<ScanHistoryItem> _history = const [];
  String _historySearch = '';
  String? _historyTypeId;
  VerificationOutcome? _lastOutcome;

  StreamSubscription<List<ConnectivityResult>>? _connSub;

  @override
  void initState() {
    super.initState();
    _verifier = VerificationService(db: widget.db);
    _syncService = SyncService(db: widget.db, api: widget.api);
    _init();
  }

  Future<void> _init() async {
    _localeCode = widget.prefs.localeCode;
    _deviceName = widget.prefs.deviceName;
    _deviceId = widget.prefs.getOrCreateDeviceId();
    _isRevoked = widget.prefs.isRevoked;
    _eventTitle = widget.prefs.eventTitle;
    _seatsPerInvitation = widget.prefs.seatsPerInvitation;
    _lastPreparedAt = widget.prefs.lastPreparedAt;

    _pairing = await widget.prefs.loadPairing();
    if (_lastPreparedAt == null) {
      _tabIndex = 1; // Direct staff to Prepare before first offline use
    }

    await _refreshLocalData();
    await _initConnectivity();
    if (mounted) {
      setState(() => _loading = false);
    }
    if (_isOnline && _pairing != null && !_isRevoked && _pendingCount > 0) {
      unawaited(_runSync(showToast: false));
    }
  }

  Future<void> _initConnectivity() async {
    try {
      final results = await Connectivity().checkConnectivity();
      _updateConnectivity(results);
      _connSub = Connectivity().onConnectivityChanged.listen(_updateConnectivity);
    } catch (_) {
      // Ignore in test environments
    }
  }

  void _updateConnectivity(List<ConnectivityResult> results) {
    final online = results.any((r) => r != ConnectivityResult.none);
    final becameOnline = !_isOnline && online;
    if (mounted) {
      setState(() => _isOnline = online);
    }
    if (becameOnline && _pairing != null && !_isRevoked && _pendingCount > 0) {
      _runSync(showToast: false);
    }
  }

  @override
  void dispose() {
    _connSub?.cancel();
    super.dispose();
  }

  Future<void> _refreshLocalData() async {
    final stats = await widget.db.getTypeStats();
    final types = await widget.db.getAllTypes();
    final pending = await widget.db.getPendingCount();
    final history = await widget.db.queryHistory(
      search: _historySearch,
      typeId: _historyTypeId,
    );
    if (mounted) {
      setState(() {
        _stats = stats;
        _types = types;
        _pendingCount = pending;
        _history = history;
      });
    }
  }

  Future<void> _handlePaired(PairingConfig config) async {
    final previousEventId = _pairing?.eventId;
    final eventChanged = previousEventId != null && previousEventId != config.eventId;

    await widget.prefs.savePairing(config);
    if (eventChanged) {
      await widget.db.wipeAll();
      await widget.prefs.clearEventCache();
      _verifier.resetDebounce();
    }

    setState(() {
      _pairing = config;
      _forceRepair = false;
      _isRevoked = false;
      _tabIndex = 1;
      if (eventChanged) {
        _eventTitle = '';
        _seatsPerInvitation = 1;
        _lastPreparedAt = null;
        _lastOutcome = null;
        _stats = const [];
        _types = const [];
        _history = const [];
        _pendingCount = 0;
      }
    });
  }

  Future<void> _handlePrepare(void Function(PrepareProgress) onProgress) async {
    final pairing = _pairing;
    if (pairing == null) return;

    final s = AppStrings(_localeCode);
    final firstPage = await _syncService.prepareFullManifest(
      apiBase: pairing.normalizedApiBase,
      scannerKey: pairing.key,
      expectedEventId: pairing.eventId,
      mismatchMessage: s.prepareEventMismatch,
      onProgress: onProgress,
    );
    final nowIso = DateTime.now().toUtc().toIso8601String();
    await widget.prefs.setEventTitle(firstPage.eventTitle);
    await widget.prefs.setSeatsPerInvitation(firstPage.seatsPerInvitation);
    await widget.prefs.setLastPreparedAt(nowIso);
    await widget.prefs.setSyncCursor(null);

    if (mounted) {
      setState(() {
        _eventTitle = firstPage.eventTitle;
        _seatsPerInvitation = firstPage.seatsPerInvitation;
        _lastPreparedAt = nowIso;
        _lastOutcome = null;
      });
    }
    await _refreshLocalData();
  }

  Future<void> _handleQrScanned(String payload) async {
    final outcome = await _verifier.verifyQrPayload(
      payload,
      deviceName: _deviceName,
      seatsPerInvitation: _seatsPerInvitation,
    );
    if (outcome.debounced) return;
    await widget.feedback.playForOutcome(outcome);
    if (mounted) {
      setState(() => _lastOutcome = outcome);
    }
    await _refreshLocalData();
  }

  Future<void> _handleManualCode(String code) async {
    final outcome = await _verifier.verifyManualCode(
      code,
      deviceName: _deviceName,
      seatsPerInvitation: _seatsPerInvitation,
    );
    await widget.feedback.playForOutcome(outcome);
    if (mounted) {
      setState(() => _lastOutcome = outcome);
    }
    await _refreshLocalData();
  }

  Future<void> _runSync({bool showToast = true}) async {
    final pairing = _pairing;
    if (pairing == null || _isSyncing || _isRevoked) return;

    setState(() => _isSyncing = true);
    try {
      final res = await _syncService.syncPending(
        apiBase: pairing.normalizedApiBase,
        scannerKey: pairing.key,
        deviceId: _deviceId,
        initialCursor: widget.prefs.syncCursor,
      );

      if (res.revoked) {
        await widget.prefs.setRevoked(true);
        if (mounted) {
          setState(() => _isRevoked = true);
        }
        return;
      }

      if (res.cursor != null) {
        await widget.prefs.setSyncCursor(res.cursor);
      }
      await _refreshLocalData();

      if (showToast && mounted) {
        final s = AppStrings(_localeCode);
        final msg = res.ok
            ? s.syncSummary(res.confirmedCount, res.deltaCount, res.duplicates.length)
            : (res.errorMessage ?? s.syncFailed);
        _messengerKey.currentState?.showSnackBar(SnackBar(content: Text(msg)));
      }
    } finally {
      if (mounted) {
        setState(() => _isSyncing = false);
      }
    }
  }

  Future<void> _handleWipeData() async {
    await widget.db.wipeAll();
    await widget.prefs.wipeAll();
    _verifier.resetDebounce();
    if (mounted) {
      setState(() {
        _pairing = null;
        _eventTitle = '';
        _lastPreparedAt = null;
        _lastOutcome = null;
        _isRevoked = false;
        _stats = const [];
        _types = const [];
        _history = const [];
        _pendingCount = 0;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const MaterialApp(
        home: Scaffold(body: Center(child: CircularProgressIndicator())),
      );
    }

    final locale = Locale(_localeCode);
    final s = AppStrings(_localeCode);

    return MaterialApp(
      scaffoldMessengerKey: _messengerKey,
      title: s.appTitle,
      locale: locale,
      supportedLocales: const [Locale('ar'), Locale('en')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      theme: ThemeData(
        colorSchemeSeed: const Color(0xFF1D4ED8),
        useMaterial3: true,
      ),
      home: (_pairing == null || _forceRepair)
          ? PairingScreen(onPaired: _handlePaired)
          : Scaffold(
              appBar: AppBar(
                title: Text(_eventTitle.isNotEmpty ? _eventTitle : s.appTitle),
              ),
              body: IndexedStack(
                index: _tabIndex,
                children: [
                  ScanScreen(
                    stats: _stats,
                    isOnline: _isOnline,
                    pendingCount: _pendingCount,
                    isSyncing: _isSyncing,
                    isRevoked: _isRevoked,
                    lastOutcome: _lastOutcome,
                    onQrScanned: _handleQrScanned,
                    onManualCode: _handleManualCode,
                    onSyncNow: () => _runSync(showToast: true),
                  ),
                  PrepareScreen(
                    eventTitle: _eventTitle,
                    lastPreparedAt: _lastPreparedAt,
                    pendingCount: _pendingCount,
                    stats: _stats,
                    onPrepare: _handlePrepare,
                  ),
                  HistoryScreen(
                    types: _types,
                    items: _history,
                    searchQuery: _historySearch,
                    selectedTypeId: _historyTypeId,
                    onSearchChanged: (q) async {
                      _historySearch = q;
                      await _refreshLocalData();
                    },
                    onTypeFilterChanged: (typeId) async {
                      _historyTypeId = typeId;
                      await _refreshLocalData();
                    },
                  ),
                  SettingsScreen(
                    localeCode: _localeCode,
                    deviceName: _deviceName,
                    isRevoked: _isRevoked,
                    onLocaleChanged: (code) async {
                      await widget.prefs.setLocaleCode(code);
                      if (mounted) setState(() => _localeCode = code);
                    },
                    onDeviceNameSaved: (name) async {
                      if (name.isEmpty) return;
                      await widget.prefs.setDeviceName(name);
                      if (mounted) setState(() => _deviceName = name);
                    },
                    onSyncNow: () => _runSync(showToast: true),
                    onRepair: () => setState(() => _forceRepair = true),
                    onWipeData: _handleWipeData,
                  ),
                ],
              ),
              bottomNavigationBar: NavigationBar(
                selectedIndex: _tabIndex,
                onDestinationSelected: (idx) {
                  setState(() => _tabIndex = idx);
                  _refreshLocalData();
                },
                destinations: [
                  NavigationDestination(icon: const Icon(Icons.qr_code_scanner), label: s.navScan),
                  NavigationDestination(icon: const Icon(Icons.cloud_download), label: s.navPrepare),
                  NavigationDestination(icon: const Icon(Icons.history), label: s.navHistory),
                  NavigationDestination(icon: const Icon(Icons.settings), label: s.navSettings),
                ],
              ),
            ),
    );
  }
}

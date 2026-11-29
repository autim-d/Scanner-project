import 'package:flutter/material.dart';
import 'app.dart';
import 'data/app_preferences.dart';
import 'data/scanner_api.dart';
import 'data/scanner_database.dart';
import 'services/feedback_service.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final db = await ScannerDatabase.open();
  final prefs = await AppPreferences.create();
  final api = HttpScannerApiClient();
  final feedback = AndroidFeedbackService();

  runApp(
    InviteScannerApp(
      db: db,
      prefs: prefs,
      api: api,
      feedback: feedback,
    ),
  );
}

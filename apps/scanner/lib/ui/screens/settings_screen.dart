import 'package:flutter/material.dart';
import '../../l10n/app_strings.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({
    super.key,
    required this.localeCode,
    required this.deviceName,
    required this.isRevoked,
    required this.onLocaleChanged,
    required this.onDeviceNameSaved,
    required this.onSyncNow,
    required this.onRepair,
    required this.onWipeData,
  });

  final String localeCode;
  final String deviceName;
  final bool isRevoked;
  final Future<void> Function(String code) onLocaleChanged;
  final Future<void> Function(String name) onDeviceNameSaved;
  final Future<void> Function() onSyncNow;
  final VoidCallback onRepair;
  final Future<void> Function() onWipeData;

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  late final TextEditingController _deviceController;

  @override
  void initState() {
    super.initState();
    _deviceController = TextEditingController(text: widget.deviceName);
  }

  @override
  void dispose() {
    _deviceController.dispose();
    super.dispose();
  }

  Future<void> _confirmWipe() async {
    final s = AppStrings.of(context);
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(s.settingsWipeConfirmTitle),
        content: Text(s.settingsWipeConfirmBody),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(s.cancel),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: const Color(0xFFB91C1C)),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(s.confirm),
          ),
        ],
      ),
    );
    if (confirmed == true) {
      await widget.onWipeData();
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = AppStrings.of(context);

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(s.settingsLanguage, style: const TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                SegmentedButton<String>(
                  segments: [
                    ButtonSegment(value: 'ar', label: Text(s.settingsArabic)),
                    ButtonSegment(value: 'en', label: Text(s.settingsEnglish)),
                  ],
                  selected: {widget.localeCode},
                  onSelectionChanged: (sel) => widget.onLocaleChanged(sel.first),
                ),
                const SizedBox(height: 20),
                TextField(
                  controller: _deviceController,
                  decoration: InputDecoration(
                    labelText: s.settingsDeviceName,
                    border: const OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 8),
                OutlinedButton(
                  onPressed: () => widget.onDeviceNameSaved(_deviceController.text.trim()),
                  child: Text(s.settingsSaveDeviceName),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        FilledButton.icon(
          onPressed: widget.isRevoked ? null : widget.onSyncNow,
          icon: const Icon(Icons.sync),
          label: Text(s.settingsSyncNow),
        ),
        const SizedBox(height: 10),
        OutlinedButton.icon(
          onPressed: widget.onRepair,
          icon: const Icon(Icons.qr_code),
          label: Text(s.settingsRepair),
        ),
        const SizedBox(height: 10),
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(foregroundColor: const Color(0xFFB91C1C)),
          onPressed: _confirmWipe,
          icon: const Icon(Icons.delete_forever),
          label: Text(s.settingsWipeData),
        ),
      ],
    );
  }
}

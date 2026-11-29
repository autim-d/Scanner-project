import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../../domain/models.dart';
import '../../l10n/app_strings.dart';

class PairingScreen extends StatefulWidget {
  const PairingScreen({
    super.key,
    required this.onPaired,
  });

  final Future<void> Function(PairingConfig config) onPaired;

  @override
  State<PairingScreen> createState() => _PairingScreenState();
}

class _PairingScreenState extends State<PairingScreen> {
  final _apiController = TextEditingController();
  final _eventIdController = TextEditingController();
  final _keyController = TextEditingController();
  bool _scanningQr = false;
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _apiController.dispose();
    _eventIdController.dispose();
    _keyController.dispose();
    super.dispose();
  }

  Future<void> _submitManual() async {
    final s = AppStrings.of(context);
    final api = _apiController.text.trim();
    final eventId = _eventIdController.text.trim();
    final key = _keyController.text.trim();
    if (api.isEmpty || eventId.isEmpty || key.isEmpty) {
      setState(() => _error = s.pairingRequiredFields);
      return;
    }
    final uri = Uri.tryParse(api);
    if (uri == null ||
        !uri.hasScheme ||
        (uri.scheme != 'http' && uri.scheme != 'https') ||
        uri.host.isEmpty) {
      setState(() => _error = s.pairingInvalidUrl);
      return;
    }
    await _save(PairingConfig(apiBase: api, eventId: eventId, key: key));
  }

  Future<void> _save(PairingConfig config) async {
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.onPaired(config);
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString());
      }
    } finally {
      if (mounted) {
        setState(() => _saving = false);
      }
    }
  }

  void _onQrDetected(BarcodeCapture capture) {
    if (_saving || !_scanningQr) return;
    final s = AppStrings.of(context);
    for (final barcode in capture.barcodes) {
      final raw = barcode.rawValue;
      if (raw == null) continue;
      final parsed = PairingConfig.tryParseQr(raw);
      if (parsed != null) {
        setState(() => _scanningQr = false);
        _apiController.text = parsed.normalizedApiBase;
        _eventIdController.text = parsed.eventId;
        _keyController.text = parsed.key;
        _save(parsed);
        return;
      }
    }
    setState(() => _error = s.pairingInvalidQr);
  }

  @override
  Widget build(BuildContext context) {
    final s = AppStrings.of(context);

    return Scaffold(
      appBar: AppBar(title: Text(s.pairingTitle)),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                s.pairingSubtitle,
                style: Theme.of(context).textTheme.bodyMedium,
              ),
              const SizedBox(height: 16),
              FilledButton.icon(
                onPressed: _saving ? null : () => setState(() => _scanningQr = !_scanningQr),
                icon: Icon(_scanningQr ? Icons.close : Icons.qr_code_scanner),
                label: Text(_scanningQr ? s.cancel : s.pairingScanQrButton),
              ),
              if (_scanningQr) ...[
                const SizedBox(height: 12),
                SizedBox(
                  height: 240,
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(12),
                    child: MobileScanner(onDetect: _onQrDetected),
                  ),
                ),
              ],
              const SizedBox(height: 20),
              if (_error != null) ...[
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFEE2E2),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(_error!, style: const TextStyle(color: Color(0xFF991B1B))),
                ),
                const SizedBox(height: 12),
              ],
              TextField(
                controller: _apiController,
                keyboardType: TextInputType.url,
                textDirection: TextDirection.ltr,
                decoration: InputDecoration(
                  labelText: s.pairingApiLabel,
                  hintText: 'https://invite-api.example.workers.dev',
                  border: const OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _eventIdController,
                textDirection: TextDirection.ltr,
                decoration: InputDecoration(
                  labelText: s.pairingEventIdLabel,
                  border: const OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _keyController,
                textDirection: TextDirection.ltr,
                obscureText: true,
                decoration: InputDecoration(
                  labelText: s.pairingKeyLabel,
                  border: const OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: _saving ? null : _submitManual,
                child: _saving
                    ? const SizedBox(
                        width: 20,
                        height: 20,
                        child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                      )
                    : Text(s.pairingConnectButton),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:wakelock_plus/wakelock_plus.dart';
import '../../domain/models.dart';
import '../../l10n/app_strings.dart';
import '../widgets/scan_result_panel.dart';
import '../widgets/type_chip.dart';

class ScanScreen extends StatefulWidget {
  const ScanScreen({
    super.key,
    required this.stats,
    required this.isOnline,
    required this.pendingCount,
    required this.isSyncing,
    required this.isRevoked,
    required this.lastOutcome,
    required this.onQrScanned,
    required this.onManualCode,
    required this.onSyncNow,
    this.cameraBuilder,
  });

  final List<TypeStats> stats;
  final bool isOnline;
  final int pendingCount;
  final bool isSyncing;
  final bool isRevoked;
  final VerificationOutcome? lastOutcome;
  final Future<void> Function(String payload) onQrScanned;
  final Future<void> Function(String manualCode) onManualCode;
  final Future<void> Function() onSyncNow;
  final Widget Function(BuildContext context)? cameraBuilder;

  @override
  State<ScanScreen> createState() => _ScanScreenState();
}

class _ScanScreenState extends State<ScanScreen> {
  MobileScannerController? _controller;
  bool _torchOn = false;

  @override
  void initState() {
    super.initState();
    if (widget.cameraBuilder == null) {
      _controller = MobileScannerController(
        detectionSpeed: DetectionSpeed.normal,
        formats: const [BarcodeFormat.qrCode],
      );
    }
    _setWakelock(true);
  }

  Future<void> _setWakelock(bool enable) async {
    try {
      if (enable) {
        await WakelockPlus.enable();
      } else {
        await WakelockPlus.disable();
      }
    } catch (_) {
      // Ignore in test/unsupported environments
    }
  }

  @override
  void dispose() {
    _setWakelock(false);
    _controller?.dispose();
    super.dispose();
  }

  Future<void> _toggleTorch() async {
    final controller = _controller;
    if (controller == null) return;
    try {
      await controller.toggleTorch();
      if (mounted) {
        setState(() => _torchOn = !_torchOn);
      }
    } catch (_) {
      // Ignore if device has no flash
    }
  }

  Future<void> _openManualDialog() async {
    final s = AppStrings.of(context);
    final controller = TextEditingController();
    final submitted = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(s.manualDialogTitle),
        content: TextField(
          controller: controller,
          autofocus: true,
          textDirection: TextDirection.ltr,
          textCapitalization: TextCapitalization.characters,
          decoration: InputDecoration(
            hintText: s.manualCodeHint,
            border: const OutlineInputBorder(),
          ),
          onSubmitted: (val) => Navigator.of(ctx).pop(val),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: Text(s.cancel),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(controller.text),
            child: Text(s.manualVerifyButton),
          ),
        ],
      ),
    );
    controller.dispose();
    if (submitted != null && submitted.trim().isNotEmpty) {
      await widget.onManualCode(submitted.trim());
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = AppStrings.of(context);
    final totalAll = widget.stats.fold<int>(0, (sum, st) => sum + st.total);
    final usedAll = widget.stats.fold<int>(0, (sum, st) => sum + st.used);

    return Column(
      children: [
        // Status & Counters Header
        Container(
          width: double.infinity,
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
          color: Theme.of(context).colorScheme.surfaceContainerHighest,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  _StatusPill(
                    isOnline: widget.isOnline,
                    label: widget.isOnline ? s.scanOnline : s.scanOffline,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      '${s.scanPendingCount(widget.pendingCount)}  •  $usedAll / $totalAll',
                      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  TextButton.icon(
                    onPressed: widget.isSyncing || widget.isRevoked ? null : widget.onSyncNow,
                    icon: widget.isSyncing
                        ? const SizedBox(
                            width: 14,
                            height: 14,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.sync, size: 18),
                    label: Text(s.scanSyncNow),
                  ),
                ],
              ),
              if (widget.stats.isNotEmpty) ...[
                const SizedBox(height: 6),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: widget.stats
                        .map(
                          (st) => Padding(
                            padding: const EdgeInsetsDirectional.only(end: 6),
                            child: TypeChip(
                              type: st.type,
                              label: '${st.type.name} ${st.used}/${st.total}',
                            ),
                          ),
                        )
                        .toList(),
                  ),
                ),
              ],
            ],
          ),
        ),

        if (widget.isRevoked)
          Container(
            width: double.infinity,
            color: const Color(0xFFFEE2E2),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            child: Text(
              s.scanRevokedBanner,
              style: const TextStyle(
                color: Color(0xFF991B1B),
                fontSize: 12,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),

        // Camera Viewport
        Expanded(
          child: Stack(
            fit: StackFit.expand,
            children: [
              if (widget.cameraBuilder != null)
                widget.cameraBuilder!(context)
              else
                MobileScanner(
                  controller: _controller,
                  onDetect: (capture) {
                    for (final barcode in capture.barcodes) {
                      final raw = barcode.rawValue;
                      if (raw != null && raw.isNotEmpty) {
                        widget.onQrScanned(raw);
                        break;
                      }
                    }
                  },
                  errorBuilder: (ctx, error) => Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(Icons.no_photography, size: 48, color: Colors.grey),
                          const SizedBox(height: 12),
                          Text(
                            s.scanPermissionDenied,
                            textAlign: TextAlign.center,
                            style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
                          ),
                          const SizedBox(height: 12),
                          FilledButton(
                            onPressed: () => _controller?.start(),
                            child: Text(s.scanRetryCamera),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              Positioned(
                top: 12,
                right: 12,
                child: Column(
                  children: [
                    FloatingActionButton.small(
                      heroTag: 'torch_fab',
                      tooltip: s.scanTorchTooltip,
                      onPressed: _toggleTorch,
                      child: Icon(_torchOn ? Icons.flash_on : Icons.flash_off),
                    ),
                    const SizedBox(height: 8),
                    FloatingActionButton.extended(
                      heroTag: 'manual_fab',
                      onPressed: _openManualDialog,
                      icon: const Icon(Icons.keyboard),
                      label: Text(s.scanManualButton),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),

        // Large Result Panel
        Padding(
          padding: const EdgeInsets.all(12),
          child: widget.lastOutcome != null
              ? ScanResultPanel(outcome: widget.lastOutcome!)
              : Card(
                  margin: EdgeInsets.zero,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 20),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        const Icon(Icons.qr_code_2, size: 28),
                        const SizedBox(width: 10),
                        Text(
                          s.scanReadyHint,
                          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
                        ),
                      ],
                    ),
                  ),
                ),
        ),
      ],
    );
  }
}

class _StatusPill extends StatelessWidget {
  const _StatusPill({required this.isOnline, required this.label});

  final bool isOnline;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: isOnline ? const Color(0xFFDCFCE7) : const Color(0xFFE2E8F0),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(
            isOnline ? Icons.wifi : Icons.wifi_off,
            size: 14,
            color: isOnline ? const Color(0xFF15803D) : const Color(0xFF475569),
          ),
          const SizedBox(width: 4),
          Text(
            label,
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w700,
              color: isOnline ? const Color(0xFF15803D) : const Color(0xFF475569),
            ),
          ),
        ],
      ),
    );
  }
}

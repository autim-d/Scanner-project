import 'package:flutter/material.dart';
import '../../domain/models.dart';
import '../../domain/sync_service.dart';
import '../../l10n/app_strings.dart';
import '../widgets/type_chip.dart';

class PrepareScreen extends StatefulWidget {
  const PrepareScreen({
    super.key,
    required this.eventTitle,
    required this.lastPreparedAt,
    required this.pendingCount,
    required this.stats,
    required this.onPrepare,
  });

  final String eventTitle;
  final String? lastPreparedAt;
  final int pendingCount;
  final List<TypeStats> stats;
  final Future<void> Function(void Function(PrepareProgress) onProgress) onPrepare;

  @override
  State<PrepareScreen> createState() => _PrepareScreenState();
}

class _PrepareScreenState extends State<PrepareScreen> {
  bool _downloading = false;
  PrepareProgress? _progress;
  String? _statusMessage;
  String? _error;

  Future<void> _startPrepare() async {
    final s = AppStrings.of(context);
    if (widget.pendingCount > 0) {
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(s.prepareOverwriteTitle),
          content: Text(s.prepareOverwriteBody(widget.pendingCount)),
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
      if (confirmed != true || !mounted) return;
    }

    setState(() {
      _downloading = true;
      _progress = null;
      _statusMessage = null;
      _error = null;
    });

    try {
      await widget.onPrepare((p) {
        if (mounted) {
          setState(() => _progress = p);
        }
      });
      if (mounted) {
        setState(() => _statusMessage = s.prepareSuccess);
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString());
      }
    } finally {
      if (mounted) {
        setState(() => _downloading = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = AppStrings.of(context);
    final total = widget.stats.fold<int>(0, (sum, item) => sum + item.total);

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  widget.eventTitle.isNotEmpty ? widget.eventTitle : s.prepareTitle,
                  style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 8),
                Text(
                  widget.lastPreparedAt == null
                      ? s.prepareNever
                      : s.prepareLastAt(_formatTimestamp(widget.lastPreparedAt!)),
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
                const SizedBox(height: 16),
                FilledButton.icon(
                  onPressed: _downloading ? null : _startPrepare,
                  icon: const Icon(Icons.download_for_offline),
                  label: Text(_downloading ? s.prepareDownloading : s.prepareButton),
                ),
                if (_downloading) ...[
                  const SizedBox(height: 12),
                  const LinearProgressIndicator(),
                  if (_progress != null) ...[
                    const SizedBox(height: 8),
                    Text(s.prepareProgress(_progress!.downloadedInvitations, _progress!.pages)),
                  ],
                ],
                if (_statusMessage != null) ...[
                  const SizedBox(height: 12),
                  Text(_statusMessage!, style: const TextStyle(color: Color(0xFF15803D), fontWeight: FontWeight.w600)),
                ],
                if (_error != null) ...[
                  const SizedBox(height: 12),
                  Text(_error!, style: const TextStyle(color: Color(0xFFB91C1C))),
                ],
              ],
            ),
          ),
        ),
        if (widget.stats.isNotEmpty) ...[
          const SizedBox(height: 16),
          Text(
            '${s.historyFilterAll}: $total',
            style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: widget.stats
                .map(
                  (st) => TypeChip(
                    type: st.type,
                    label: '${st.type.name}: ${st.used}/${st.total}',
                  ),
                )
                .toList(),
          ),
        ],
      ],
    );
  }

  String _formatTimestamp(String iso) {
    final dt = DateTime.tryParse(iso)?.toLocal();
    if (dt == null) return iso;
    return '${dt.year}-${dt.month.toString().padLeft(2, '0')}-${dt.day.toString().padLeft(2, '0')} '
        '${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}';
  }
}

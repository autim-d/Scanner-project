import 'package:flutter/material.dart';
import '../../domain/models.dart';
import '../../l10n/app_strings.dart';
import '../widgets/type_chip.dart';

class HistoryScreen extends StatelessWidget {
  const HistoryScreen({
    super.key,
    required this.types,
    required this.items,
    required this.searchQuery,
    required this.selectedTypeId,
    required this.onSearchChanged,
    required this.onTypeFilterChanged,
  });

  final List<InvitationTypeModel> types;
  final List<ScanHistoryItem> items;
  final String searchQuery;
  final String? selectedTypeId;
  final ValueChanged<String> onSearchChanged;
  final ValueChanged<String?> onTypeFilterChanged;

  @override
  Widget build(BuildContext context) {
    final s = AppStrings.of(context);

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
          child: TextField(
            decoration: InputDecoration(
              prefixIcon: const Icon(Icons.search),
              hintText: s.historySearchHint,
              border: const OutlineInputBorder(),
              isDense: true,
            ),
            onChanged: onSearchChanged,
          ),
        ),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
          child: Row(
            children: [
              FilterChip(
                label: Text(s.historyFilterAll),
                selected: selectedTypeId == null,
                onSelected: (_) => onTypeFilterChanged(null),
              ),
              const SizedBox(width: 8),
              ...types.map(
                (t) => Padding(
                  padding: const EdgeInsetsDirectional.only(end: 8),
                  child: TypeChip(
                    type: t,
                    label: t.name,
                    selected: selectedTypeId == t.id,
                    onTap: () => onTypeFilterChanged(selectedTypeId == t.id ? null : t.id),
                  ),
                ),
              ),
            ],
          ),
        ),
        const Divider(height: 1),
        Expanded(
          child: items.isEmpty
              ? Center(child: Text(s.historyEmpty))
              : ListView.separated(
                  itemCount: items.length,
                  separatorBuilder: (_, _) => const Divider(height: 1),
                  itemBuilder: (context, index) {
                    final item = items[index];
                    final typeModel = item.typeId != null && item.typeName != null
                        ? InvitationTypeModel(
                            id: item.typeId!,
                            name: item.typeName!,
                            color: item.typeColor ?? '#1D4ED8',
                            kind: item.typeKind ?? InvitationTypeKind.custom,
                            seatingHint: item.seatingHint,
                          )
                        : null;

                    return ListTile(
                      leading: _resultIcon(item.result),
                      title: Row(
                        children: [
                          Text(
                            item.number != null
                                ? '#${item.number!.toString().padLeft(4, '0')}'
                                : s.resultInvalid,
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                          const SizedBox(width: 8),
                          if (typeModel != null) TypeChip(type: typeModel, label: typeModel.name),
                        ],
                      ),
                      subtitle: Text('${item.result.apiValue} • ${_formatTime(item.scannedAt)}'),
                      trailing: Chip(
                        label: Text(
                          item.synced ? s.historySynced : s.historyPending,
                          style: const TextStyle(fontSize: 11),
                        ),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }

  Widget _resultIcon(ScanResultKind result) {
    switch (result) {
      case ScanResultKind.valid:
      case ScanResultKind.manualValid:
        return const Icon(Icons.check_circle, color: Color(0xFF15803D));
      case ScanResultKind.alreadyUsed:
        return const Icon(Icons.warning_amber, color: Color(0xFFB45309));
      case ScanResultKind.invalid:
        return const Icon(Icons.cancel, color: Color(0xFFB91C1C));
    }
  }

  String _formatTime(String iso) {
    final dt = DateTime.tryParse(iso)?.toLocal();
    if (dt == null) return iso;
    return '${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}:${dt.second.toString().padLeft(2, '0')}';
  }
}

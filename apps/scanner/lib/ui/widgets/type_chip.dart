import 'package:flutter/material.dart';
import '../../domain/color_utils.dart';
import '../../domain/models.dart';
import 'type_glyph.dart';

class TypeChip extends StatelessWidget {
  const TypeChip({
    super.key,
    required this.type,
    required this.label,
    this.selected = false,
    this.onTap,
  });

  final InvitationTypeModel type;
  final String label;
  final bool selected;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final bg = parseHexColor(type.color);
    final fg = pickTextColor(bg);

    final chip = Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(20),
        border: selected ? Border.all(color: Colors.black, width: 2.5) : null,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          TypeGlyph(kind: type.kind, color: fg, size: 14),
          const SizedBox(width: 6),
          Text(
            label,
            style: TextStyle(
              color: fg,
              fontSize: 13,
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );

    if (onTap == null) return chip;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(20),
      child: chip,
    );
  }
}

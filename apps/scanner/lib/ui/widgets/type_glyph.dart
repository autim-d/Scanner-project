import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../../domain/models.dart';

class TypeGlyph extends StatelessWidget {
  const TypeGlyph({
    super.key,
    required this.kind,
    required this.color,
    this.size = 24,
  });

  final InvitationTypeKind kind;
  final Color color;
  final double size;

  @override
  Widget build(BuildContext context) {
    return CustomPaint(
      size: Size.square(size),
      painter: _TypeGlyphPainter(kind: kind, color: color),
    );
  }
}

class _TypeGlyphPainter extends CustomPainter {
  const _TypeGlyphPainter({required this.kind, required this.color});

  final InvitationTypeKind kind;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.fill;

    final cx = size.width / 2;
    final cy = size.height / 2;
    final r = math.min(size.width, size.height) * 0.45;

    switch (kind) {
      case InvitationTypeKind.regular:
        canvas.drawCircle(Offset(cx, cy), r, paint);
      case InvitationTypeKind.vip:
        final path = Path();
        for (var i = 0; i < 10; i++) {
          final angle = (math.pi / 5) * i - math.pi / 2;
          final rad = i.isEven ? r : r * 0.46;
          final x = cx + math.cos(angle) * rad;
          final y = cy + math.sin(angle) * rad;
          if (i == 0) {
            path.moveTo(x, y);
          } else {
            path.lineTo(x, y);
          }
        }
        path.close();
        canvas.drawPath(path, paint);
      case InvitationTypeKind.custom:
        final path = Path()
          ..moveTo(cx, cy - r)
          ..lineTo(cx + r, cy)
          ..lineTo(cx, cy + r)
          ..lineTo(cx - r, cy)
          ..close();
        canvas.drawPath(path, paint);
    }
  }

  @override
  bool shouldRepaint(covariant _TypeGlyphPainter oldDelegate) =>
      oldDelegate.kind != kind || oldDelegate.color != color;
}

import 'dart:math' as math;
import 'package:flutter/material.dart';

const double kMinTextContrast = 4.5;

Color parseHexColor(String hex, {Color fallback = const Color(0xFF1D4ED8)}) {
  final cleaned = hex.trim().replaceFirst('#', '');
  if (cleaned.length != 6) return fallback;
  final value = int.tryParse(cleaned, radix: 16);
  if (value == null) return fallback;
  return Color(0xFF000000 | value);
}

double _linearizeChannel(double c) {
  return c <= 0.03928 ? c / 12.92 : math.pow((c + 0.055) / 1.055, 2.4).toDouble();
}

double relativeLuminance(Color color) {
  final r = _linearizeChannel(color.r);
  final g = _linearizeChannel(color.g);
  final b = _linearizeChannel(color.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

double contrastRatio(Color a, Color b) {
  final lumA = relativeLuminance(a);
  final lumB = relativeLuminance(b);
  final lighter = math.max(lumA, lumB);
  final darker = math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/// Automatically selects black or white label text to achieve >= 4.5:1 WCAG contrast.
Color pickTextColor(Color background) {
  const black = Color(0xFF000000);
  const white = Color(0xFFFFFFFF);
  return contrastRatio(background, black) >= contrastRatio(background, white) ? black : white;
}

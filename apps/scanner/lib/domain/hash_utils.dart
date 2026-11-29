import 'dart:convert';
import 'package:crypto/crypto.dart';

String sha256Hex(String input) {
  final bytes = utf8.encode(input);
  return sha256.convert(bytes).toString();
}

final RegExp _manualCodePattern = RegExp(r'^([0-9]{1,6})-([0-9A-HJKMNP-TV-Z]{4})$');

/// Normalizes manual entry ("0457-K9M2" or "457-k9m2") into canonical "0457-K9M2".
/// Returns null if the format does not match NNNN-XXXX Crockford base32.
String? normalizeManualCode(String raw) {
  final cleaned = raw.trim().toUpperCase().replaceAll(RegExp(r'\s+'), '');
  final match = _manualCodePattern.firstMatch(cleaned);
  if (match == null) return null;
  final numPart = match.group(1)!.padLeft(4, '0');
  final codePart = match.group(2)!;
  return '$numPart-$codePart';
}

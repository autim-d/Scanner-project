import 'package:flutter/material.dart';
import '../../domain/color_utils.dart';
import '../../domain/models.dart';
import '../../l10n/app_strings.dart';
import 'type_glyph.dart';

class ScanResultPanel extends StatelessWidget {
  const ScanResultPanel({
    super.key,
    required this.outcome,
  });

  final VerificationOutcome outcome;

  @override
  Widget build(BuildContext context) {
    final s = AppStrings.of(context);
    final isValid = outcome.result == ScanResultKind.valid ||
        outcome.result == ScanResultKind.manualValid;
    final isAlreadyUsed = outcome.result == ScanResultKind.alreadyUsed;

    final Color bannerBg;
    final IconData bannerIcon;
    final String bannerTitle;

    if (isValid) {
      bannerBg = const Color(0xFF15803D);
      bannerIcon = Icons.check_circle_rounded;
      bannerTitle = outcome.result == ScanResultKind.manualValid
          ? s.resultManualValid
          : s.resultValid;
    } else if (isAlreadyUsed) {
      bannerBg = const Color(0xFFB45309);
      bannerIcon = Icons.warning_amber_rounded;
      bannerTitle = s.resultAlreadyUsed;
    } else {
      bannerBg = const Color(0xFFB91C1C);
      bannerIcon = Icons.cancel_rounded;
      bannerTitle = s.resultInvalid;
    }

    final type = outcome.type;
    final inv = outcome.invitation;
    final showTypePanel = (isValid || isAlreadyUsed) && inv != null;

    return Card(
      margin: EdgeInsets.zero,
      clipBehavior: Clip.antiAlias,
      elevation: 4,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            color: bannerBg,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            child: Row(
              children: [
                Icon(bannerIcon, color: Colors.white, size: 28),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    bannerTitle,
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 22,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
                if (inv != null)
                  Text(
                    '#${inv.number.toString().padLeft(4, '0')}',
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 20,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
              ],
            ),
          ),
          if (showTypePanel) ...[
            _LargeTypeBand(
              typeName: type?.name ?? s.unknownType,
              typeColorHex: type?.color ?? '#1D4ED8',
              typeKind: type?.kind ?? InvitationTypeKind.custom,
              seatingHint: type?.seatingHint,
              seatsPerInvitation: outcome.seatsPerInvitation,
            ),
          ],
          if (isAlreadyUsed && outcome.firstUsedAt != null)
            Container(
              color: const Color(0xFFFEF3C7),
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
              child: Text(
                s.resultFirstScanned(
                  _formatTime(outcome.firstUsedAt!),
                  s.formatUsedBy(outcome.firstUsedBy),
                ),
                style: const TextStyle(
                  color: Color(0xFF78350F),
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
        ],
      ),
    );
  }

  String _formatTime(String iso) {
    final dt = DateTime.tryParse(iso)?.toLocal();
    if (dt == null) return iso;
    final hh = dt.hour.toString().padLeft(2, '0');
    final mm = dt.minute.toString().padLeft(2, '0');
    final ss = dt.second.toString().padLeft(2, '0');
    return '$hh:$mm:$ss';
  }
}

class _LargeTypeBand extends StatelessWidget {
  const _LargeTypeBand({
    required this.typeName,
    required this.typeColorHex,
    required this.typeKind,
    required this.seatingHint,
    required this.seatsPerInvitation,
  });

  final String typeName;
  final String typeColorHex;
  final InvitationTypeKind typeKind;
  final String? seatingHint;
  final int seatsPerInvitation;

  @override
  Widget build(BuildContext context) {
    final s = AppStrings.of(context);
    final bgColor = parseHexColor(typeColorHex);
    final fgColor = pickTextColor(bgColor);

    return Container(
      width: double.infinity,
      color: bgColor,
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              TypeGlyph(kind: typeKind, color: fgColor, size: 32),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  typeName,
                  style: TextStyle(
                    color: fgColor,
                    fontSize: 30,
                    fontWeight: FontWeight.w900,
                    height: 1.15,
                  ),
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: fgColor.withValues(alpha: 0.16),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Text(
                  s.resultSeats(seatsPerInvitation),
                  style: TextStyle(
                    color: fgColor,
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
          if (seatingHint != null && seatingHint!.trim().isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              seatingHint!,
              style: TextStyle(
                color: fgColor,
                fontSize: 18,
                fontWeight: FontWeight.w700,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

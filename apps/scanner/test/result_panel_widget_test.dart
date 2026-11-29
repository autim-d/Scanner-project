import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:invite/domain/color_utils.dart';
import 'package:invite/domain/models.dart';
import 'package:invite/ui/widgets/scan_result_panel.dart';
import 'package:invite/ui/widgets/type_glyph.dart';

void main() {
  Widget wrap(Widget child) {
    return MaterialApp(
      locale: const Locale('en'),
      supportedLocales: const [Locale('ar'), Locale('en')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      home: Scaffold(body: Center(child: child)),
    );
  }

  test('all palette and default colors achieve >= 4.5:1 contrast with pickTextColor', () {
    const palette = [
      '#1D4ED8',
      '#EAB308',
      '#059669',
      '#DC2626',
      '#7C3AED',
      '#0891B2',
      '#EA580C',
      '#BE185D',
      '#4F46E5',
      '#0D9488',
    ];
    for (final hex in palette) {
      final bg = parseHexColor(hex);
      final fg = pickTextColor(bg);
      expect(contrastRatio(bg, fg), greaterThanOrEqualTo(kMinTextContrast));
    }
  });

  testWidgets('ScanResultPanel renders type name, color, glyph, seating hint, and status for VALID and ALREADY_USED', (tester) async {
    const vipType = InvitationTypeModel(
      id: 'vip-1',
      name: 'VIP Lounge',
      color: '#EAB308',
      kind: InvitationTypeKind.vip,
      seatingHint: 'Front rows, left',
    );
    const inv = InvitationRecord(
      number: 42,
      typeId: 'vip-1',
      tokenHash: 'a',
      manualHash: 'b',
      usedAt: '2026-11-29T12:00:00.000Z',
      usedBy: 'Gate 2',
    );

    // 1. VALID
    await tester.pumpWidget(
      wrap(
        const ScanResultPanel(
          outcome: VerificationOutcome(
            result: ScanResultKind.valid,
            invitation: inv,
            type: vipType,
            seatsPerInvitation: 2,
          ),
        ),
      ),
    );

    expect(find.text('VALID'), findsOneWidget);
    expect(find.text('VIP Lounge'), findsOneWidget);
    expect(find.text('Front rows, left'), findsOneWidget);
    expect(find.text('#0042'), findsOneWidget);
    expect(find.text('Seats: 2'), findsOneWidget);
    expect(find.byType(TypeGlyph), findsOneWidget);

    // 2. ALREADY_USED
    await tester.pumpWidget(
      wrap(
        const ScanResultPanel(
          outcome: VerificationOutcome(
            result: ScanResultKind.alreadyUsed,
            invitation: inv,
            type: vipType,
            firstUsedAt: '2026-11-29T12:00:00.000Z',
            firstUsedBy: 'Gate 2',
          ),
        ),
      ),
    );
    expect(find.text('ALREADY USED'), findsOneWidget);
    expect(find.text('VIP Lounge'), findsOneWidget);
    expect(find.textContaining('Gate 2'), findsOneWidget);

    // 3. INVALID
    await tester.pumpWidget(
      wrap(
        const ScanResultPanel(
          outcome: VerificationOutcome(result: ScanResultKind.invalid),
        ),
      ),
    );
    expect(find.text('INVALID'), findsOneWidget);
    expect(find.byType(TypeGlyph), findsNothing);
  });
}

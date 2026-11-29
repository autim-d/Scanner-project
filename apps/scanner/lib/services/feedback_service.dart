import 'package:flutter/services.dart';
import '../domain/models.dart';

abstract class FeedbackService {
  Future<void> playForOutcome(VerificationOutcome outcome);
}

class AndroidFeedbackService implements FeedbackService {
  static const _channel = MethodChannel('app.invite/feedback');

  @override
  Future<void> playForOutcome(VerificationOutcome outcome) async {
    String pattern;
    if (outcome.result == ScanResultKind.valid || outcome.result == ScanResultKind.manualValid) {
      pattern = outcome.type?.kind == InvitationTypeKind.vip ? 'vip' : 'valid';
    } else if (outcome.result == ScanResultKind.alreadyUsed) {
      pattern = 'already_used';
    } else {
      pattern = 'invalid';
    }

    try {
      await _channel.invokeMethod<void>('play', {'pattern': pattern});
    } catch (_) {
      // Fallback to Flutter HapticFeedback when running on non-Android/test hosts
      if (pattern == 'invalid') {
        await HapticFeedback.heavyImpact();
      } else {
        await HapticFeedback.mediumImpact();
      }
    }
  }
}

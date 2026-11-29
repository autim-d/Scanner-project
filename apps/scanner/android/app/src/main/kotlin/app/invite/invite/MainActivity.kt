package app.invite.invite

import android.content.Context
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private val channelName = "app.invite/feedback"
    private var toneGenerator: ToneGenerator? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, channelName)
            .setMethodCallHandler { call, result ->
                if (call.method == "play") {
                    val pattern = call.argument<String>("pattern") ?: "valid"
                    playFeedback(pattern)
                    result.success(null)
                } else {
                    result.notImplemented()
                }
            }
    }

    private fun playFeedback(pattern: String) {
        try {
            if (toneGenerator == null) {
                toneGenerator = ToneGenerator(AudioManager.STREAM_NOTIFICATION, 90)
            }
            val tg = toneGenerator
            when (pattern) {
                "vip" -> {
                    tg?.startTone(ToneGenerator.TONE_PROP_ACK, 180)
                    vibratePattern(longArrayOf(0, 70, 60, 120))
                }
                "valid" -> {
                    tg?.startTone(ToneGenerator.TONE_PROP_BEEP, 130)
                    vibratePattern(longArrayOf(0, 80))
                }
                "already_used" -> {
                    tg?.startTone(ToneGenerator.TONE_PROP_BEEP2, 220)
                    vibratePattern(longArrayOf(0, 90, 70, 90))
                }
                "invalid" -> {
                    tg?.startTone(ToneGenerator.TONE_SUP_ERROR, 260)
                    vibratePattern(longArrayOf(0, 220))
                }
            }
        } catch (_: Exception) {
            // Audio/haptic failures must never block scanning
        }
    }

    private fun vibratePattern(timings: LongArray) {
        val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val manager = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
            manager?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
        if (vibrator == null || !vibrator.hasVibrator()) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vibrator.vibrate(VibrationEffect.createWaveform(timings, -1))
        } else {
            @Suppress("DEPRECATION")
            vibrator.vibrate(timings, -1)
        }
    }

    override fun onDestroy() {
        toneGenerator?.release()
        toneGenerator = null
        super.onDestroy()
    }
}

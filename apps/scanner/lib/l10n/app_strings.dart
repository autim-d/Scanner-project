import 'package:flutter/material.dart';

class AppStrings {
  const AppStrings(this.localeCode);

  final String localeCode;
  bool get isArabic => localeCode == 'ar';

  static AppStrings of(BuildContext context) {
    final code = Localizations.localeOf(context).languageCode;
    return AppStrings(code == 'en' ? 'en' : 'ar');
  }

  String _t(String ar, String en) => isArabic ? ar : en;

  String get appTitle => 'دعوة-Invite';
  String get navScan => _t('المسح', 'Scan');
  String get navPrepare => _t('التحضير', 'Prepare');
  String get navHistory => _t('السجل', 'History');
  String get navSettings => _t('الإعدادات', 'Settings');

  // Pairing
  String get pairingTitle => _t('ربط الماسح الضوئي', 'Pair Gate Scanner');
  String get pairingSubtitle => _t(
        'امسح رمز QR الخاص بالربط من لوحة التحكم أو أدخل البيانات يدوياً',
        'Scan the pairing QR from the dashboard or enter details manually',
      );
  String get pairingScanQrButton => _t('مسح رمز الربط', 'Scan Pairing QR');
  String get pairingApiLabel => _t('رابط الخادم (API)', 'API Base URL');
  String get pairingEventIdLabel => _t('معرّف الفعالية', 'Event ID');
  String get pairingKeyLabel => _t('مفتاح الماسح', 'Scanner Key');
  String get pairingConnectButton => _t('حفظ والاتصال', 'Save & Connect');
  String get pairingInvalidQr => _t('رمز الربط غير صالح', 'Invalid pairing QR code');
  String get pairingInvalidUrl =>
      _t('يجب أن يبدأ رابط الخادم بـ http:// أو https://', 'API URL must start with http:// or https://');
  String get pairingRequiredFields =>
      _t('جميع الحقول مطلوبة', 'All pairing fields are required');

  // Prepare
  String get prepareTitle => _t('تحضير البيانات للعمل دون إنترنت', 'Prepare Offline Manifest');
  String get prepareButton => _t('تحميل القائمة الآن', 'Download Manifest');
  String get prepareDownloading => _t('جاري التحميل...', 'Downloading...');
  String prepareProgress(int count, int pages) => _t(
        'تم تحميل $count دعوة ($pages صفحة)',
        'Downloaded $count invitations ($pages page(s))',
      );
  String get prepareNever => _t('لم يتم التحضير بعد', 'Not prepared yet');
  String prepareLastAt(String time) => _t('آخر تحضير: $time', 'Last prepared: $time');
  String get prepareSuccess => _t('تم تجهيز الماسح للعمل دون إنترنت', 'Ready for offline scanning');
  String get prepareEventMismatch => _t(
        'معرّف الفعالية لا يطابق مفتاح الماسح',
        'Event ID does not match the scanner key',
      );
  String get prepareOverwriteTitle => _t('توجد عمليات مسح غير متزامنة', 'Unsynced Scans Found');
  String prepareOverwriteBody(int count) => _t(
        'يوجد $count عملية مسح لم تتم مزامنتها بعد. إعادة تحميل القائمة ستحذفها نهائياً. هل تريد المتابعة؟',
        'You have $count unsynced scan(s). Re-downloading the manifest will permanently delete them. Continue?',
      );

  // Scan screen
  String get scanOnline => _t('متصل', 'Online');
  String get scanOffline => _t('غير متصل', 'Offline');
  String scanPendingCount(int count) => _t('بانتظار المزامنة: $count', 'Pending: $count');
  String get scanSyncNow => _t('مزامنة', 'Sync');
  String get scanManualButton => _t('إدخال يدوي', 'Manual');
  String get scanTorchTooltip => _t('تشغيل/إطفاء الكشاف', 'Toggle Torch');
  String get scanPermissionDenied => _t(
        'يرجى السماح بصلاحية الكاميرا لمسح رموز QR',
        'Camera permission is required to scan QR codes',
      );
  String get scanOpenSettings => _t('فتح الإعدادات', 'Open Settings');
  String get scanRetryCamera => _t('إعادة المحاولة', 'Retry');
  String get scanReadyHint => _t('وجّه الكاميرا نحو رمز QR', 'Point camera at QR code');
  String get scanRevokedBanner => _t(
        'تم إيقاف مفتاح هذا الماسح من لوحة التحكم. توقفت المزامنة، لكن يمكنك متابعة المسح محلياً.',
        'This scanner key was revoked. Syncing is stopped, but local scanning continues.',
      );

  // Result banners & panel
  String get resultValid => _t('دعوة صالحة', 'VALID');
  String get resultManualValid => _t('دعوة صالحة (إدخال يدوي)', 'MANUAL VALID');
  String get resultAlreadyUsed => _t('مستخدمة مسبقاً', 'ALREADY USED');
  String get resultInvalid => _t('دعوة غير صالحة', 'INVALID');
  String resultFirstScanned(String time, String device) =>
      _t('أول مسح: $time ($device)', 'First scan: $time ($device)');
  String resultSeats(int seats) => _t('عدد المقاعد: $seats', 'Seats: $seats');
  String get unknownType => _t('نوع غير معروف', 'Unknown Type');

  // Manual entry
  String get manualDialogTitle => _t('إدخال الرمز اليدوي', 'Manual Code Entry');
  String get manualCodeHint => '0457-K9M2';
  String get manualVerifyButton => _t('تحقق', 'Verify');
  String get cancel => _t('إلغاء', 'Cancel');
  String get confirm => _t('تأكيد', 'Confirm');

  // History
  String get historyTitle => _t('سجل المسح', 'Scan History');
  String get historySearchHint => _t('بحث بالرقم (#0457) أو النوع...', 'Search #number or type...');
  String get historyFilterAll => _t('الكل', 'All');
  String get historyEmpty => _t('لا توجد عمليات مسح بعد', 'No scans recorded yet');
  String get historySynced => _t('متزامن', 'Synced');
  String get historyPending => _t('معلق', 'Pending');

  // Settings
  String get settingsTitle => _t('الإعدادات', 'Settings');
  String get settingsLanguage => _t('اللغة', 'Language');
  String get settingsArabic => 'العربية';
  String get settingsEnglish => 'English';
  String get settingsDeviceName => _t('اسم البوابة / الجهاز', 'Gate / Device Name');
  String get settingsSaveDeviceName => _t('حفظ الاسم', 'Save Name');
  String get settingsSyncNow => _t('مزامنة الآن', 'Sync Now');
  String get settingsRepair => _t('إعادة ربط الماسح', 'Re-pair Scanner');
  String get settingsWipeData => _t('مسح البيانات المحلية', 'Wipe Local Data');
  String get settingsWipeConfirmTitle => _t('تأكيد مسح البيانات', 'Confirm Data Wipe');
  String get settingsWipeConfirmBody => _t(
        'سيتم حذف المفتاح وجميع الدعوات وسجل المسح المعلق محلياً. هل أنت متأكد؟',
        'This will delete the scanner key, manifest, and any unsynced scan history. Continue?',
      );
  String syncSummary(int confirmed, int delta, int dupes) => _t(
        'تمت المزامنة: $confirmed مؤكد، $delta تحديث، $dupes مكرر',
        'Synced: $confirmed confirmed, $delta updates, $dupes duplicate(s)',
      );
  String get syncFailed => _t('فشلت المزامنة', 'Sync failed');
  String get unknownDevice => _t('غير معروف', 'Unknown');
  String get usedByServer => _t('الخادم', 'Server');
  String get usedByRemote => _t('جهاز آخر', 'Remote');

  String formatUsedBy(String? raw) {
    if (raw == null || raw.isEmpty) return unknownDevice;
    if (raw == '__SERVER__') return usedByServer;
    if (raw == '__REMOTE__') return usedByRemote;
    return raw;
  }
}

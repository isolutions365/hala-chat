import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  checkAllPermissions,
  requestAllEssentialPermissions,
  requestSinglePermission,
  type MobilePermissionKind,
  type PermissionStatusMap,
} from '../features/permissionService';
import {
  canUseAndroidFullScreenCalls,
  openAndroidFullScreenCallSettings,
} from '../notifications/nativeNotificationBridge';
import { useHalaTheme } from '../theme/halaTheme';

interface PermissionOnboardingModalProps {
  visible: boolean;
  isRtl: boolean;
  onComplete: () => void;
}

const PERMISSION_ROWS: Array<{
  id: MobilePermissionKind;
  icon: string;
  titleEn: string;
  titleAr: string;
  descEn: string;
  descAr: string;
}> = [
  {
    id: 'notifications',
    icon: '🔔',
    titleEn: 'Notifications & Incoming Calls',
    titleAr: 'الإشعارات والمكالمات الواردة',
    descEn: 'Instant message alerts and full-screen ringtone for voice & video calls.',
    descAr: 'تنبيهات فورية للرسائل ورنين شاشة كاملة للمكالمات الصوتية والفيديو.',
  },
  {
    id: 'camera',
    icon: '📷',
    titleEn: 'Camera (Hala Glimpse & Video)',
    titleAr: 'الكاميرا (لمحات هلا والفيديو)',
    descEn: 'Capture encrypted Glimpse snaps, stories, and HD video calls.',
    descAr: 'التقاط لمحات مشفرة، قصص، ومكالمات فيديو عالية الجودة.',
  },
  {
    id: 'microphone',
    icon: '🎙️',
    titleEn: 'Microphone (Voice & Calls)',
    titleAr: 'الميكروفون (الصوت والمكالمات)',
    descEn: 'Crystal-clear HD voice calls and quick voice messages.',
    descAr: 'مكالمات صوتية نقية ورسائل صوتية سريعة.',
  },
  {
    id: 'location',
    icon: '📍',
    titleEn: 'Location (Live Pins & Qibla)',
    titleAr: 'الموقع (المشاركة المباشرة والقبلة)',
    descEn: 'Share your real encrypted location pin and accurate prayer times.',
    descAr: 'مشاركة موقعك المشفر بدقة وحساب مواقيت الصلاة والقبلة.',
  },
];

export function PermissionOnboardingModal({
  visible,
  isRtl,
  onComplete,
}: PermissionOnboardingModalProps): React.JSX.Element {
  const { palette } = useHalaTheme();
  const [status, setStatus] = useState<PermissionStatusMap>({
    notifications: false,
    camera: false,
    microphone: false,
    location: false,
  });
  const [fullScreenAllowed, setFullScreenAllowed] = useState<boolean>(true);
  const [busy, setBusy] = useState(false);

  const refreshPermissionState = useCallback(async () => {
    const [res, canFullScreen] = await Promise.all([
      checkAllPermissions(),
      canUseAndroidFullScreenCalls(),
    ]);
    setStatus(res);
    setFullScreenAllowed(canFullScreen);
  }, []);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    void Promise.all([checkAllPermissions(), canUseAndroidFullScreenCalls()]).then(
      ([res, canFullScreen]) => {
        if (active) {
          setStatus(res);
          setFullScreenAllowed(canFullScreen);
        }
      }
    );
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && active) {
        void refreshPermissionState();
      }
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, [visible, refreshPermissionState]);

  const handleToggleSingle = useCallback(async (kind: MobilePermissionKind) => {
    setBusy(true);
    try {
      const granted = await requestSinglePermission(kind);
      setStatus((prev) => ({ ...prev, [kind]: granted }));
    } finally {
      setBusy(false);
    }
  }, []);

  const handleAllowAll = useCallback(async () => {
    setBusy(true);
    try {
      const updated = await requestAllEssentialPermissions();
      setStatus(updated);
      onComplete();
    } finally {
      setBusy(false);
    }
  }, [onComplete]);

  const allGranted =
    status.notifications && status.camera && status.microphone && status.location;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onComplete}>
      <View style={[styles.backdrop, { backgroundColor: palette.overlayBg }]}>
        <View
          style={[
            styles.card,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: palette.border }]} />

          <View style={[styles.heroIconWrap, { backgroundColor: palette.primarySoft }]}>
            <Text style={styles.heroIcon}>🛡️</Text>
          </View>

          <Text style={[styles.title, { color: palette.inkPrimary }]}>
            {isRtl ? 'فعّل أذونات هلا شات' : 'Enable Hala Chat Permissions'}
          </Text>
          <Text style={[styles.subtitle, { color: palette.inkSecondary }]}>
            {isRtl
              ? 'مثل واتساب وتيليجرام، يحتاج هلا لهذه الأذونات لتصلك المكالمات والرسائل وتعمل الكاميرا والموقع بسلاسة.'
              : 'Just like WhatsApp & Telegram, Hala needs these permissions for instant calls, notifications, Hala Glimpse camera, and live location.'}
          </Text>

          <View style={styles.list}>
            {PERMISSION_ROWS.map((row) => {
              const granted = status[row.id];
              return (
                <TouchableOpacity
                  key={row.id}
                  style={[
                    styles.permRow,
                    {
                      backgroundColor: granted ? palette.surfaceTinted : palette.inputBg,
                      borderColor: granted ? palette.primary : palette.border,
                    },
                  ]}
                  onPress={() => void handleToggleSingle(row.id)}
                  disabled={busy || granted}
                  activeOpacity={0.82}
                >
                  <View style={[styles.permIconCircle, { backgroundColor: palette.surface }]}>
                    <Text style={styles.permIcon}>{row.icon}</Text>
                  </View>
                  <View style={styles.permTextWrap}>
                    <Text
                      style={[
                        styles.permTitle,
                        { color: palette.inkPrimary, textAlign: isRtl ? 'right' : 'left' },
                      ]}
                    >
                      {isRtl ? row.titleAr : row.titleEn}
                    </Text>
                    <Text
                      style={[
                        styles.permDesc,
                        { color: palette.inkSecondary, textAlign: isRtl ? 'right' : 'left' },
                      ]}
                    >
                      {isRtl ? row.descAr : row.descEn}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.statusPill,
                      { backgroundColor: granted ? palette.primary : palette.surface },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusPillText,
                        { color: granted ? '#FFFFFF' : palette.primaryTintText },
                      ]}
                    >
                      {granted
                        ? isRtl
                          ? 'مفعّل ✓'
                          : 'On ✓'
                        : isRtl
                          ? 'سماح'
                          : 'Allow'}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}

            {!fullScreenAllowed && (
              <TouchableOpacity
                style={[
                  styles.permRow,
                  {
                    backgroundColor: palette.goldSoft,
                    borderColor: palette.gold,
                  },
                ]}
                onPress={() => {
                  openAndroidFullScreenCallSettings();
                }}
                activeOpacity={0.82}
              >
                <View style={[styles.permIconCircle, { backgroundColor: palette.surface }]}>
                  <Text style={styles.permIcon}>📞</Text>
                </View>
                <View style={styles.permTextWrap}>
                  <Text
                    style={[
                      styles.permTitle,
                      { color: palette.inkPrimary, textAlign: isRtl ? 'right' : 'left' },
                    ]}
                  >
                    {isRtl ? 'إيقاظ الشاشة للمكالمات' : 'Lockscreen Call Wake-Up'}
                  </Text>
                  <Text
                    style={[
                      styles.permDesc,
                      { color: palette.inkSecondary, textAlign: isRtl ? 'right' : 'left' },
                    ]}
                  >
                    {isRtl
                      ? 'اسمح بظهور المكالمات على شاشة القفل وإيقاظ الشاشة تلقائياً (Android 14+).'
                      : 'Allow incoming calls to wake your locked screen full-screen (Android 14+).'}
                  </Text>
                </View>
                <View style={[styles.statusPill, { backgroundColor: palette.gold }]}>
                  <Text style={[styles.statusPillText, { color: '#04472B' }]}>
                    {isRtl ? 'تفعيل' : 'Enable'}
                  </Text>
                </View>
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={[styles.primaryBtn, { backgroundColor: palette.primary }]}
            onPress={() => (allGranted ? onComplete() : void handleAllowAll())}
            disabled={busy}
            activeOpacity={0.88}
          >
            {busy ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryBtnText}>
                {allGranted
                  ? isRtl
                    ? 'متابعة إلى هلا شات'
                    : 'Continue to Hala Chat'
                  : isRtl
                    ? 'السماح للكل والمتابعة'
                    : 'Allow All & Continue'}
              </Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.skipBtn}
            onPress={onComplete}
            disabled={busy}
            activeOpacity={0.75}
          >
            <Text style={[styles.skipText, { color: palette.inkMuted }]}>
              {isRtl ? 'لاحقاً من الإعدادات' : 'Not now (manage in Settings)'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  card: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 24,
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 14,
  },
  heroIconWrap: {
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 10,
  },
  heroIcon: {
    fontSize: 28,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 16,
  },
  list: {
    gap: 9,
    marginBottom: 16,
  },
  permRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    padding: 11,
    gap: 10,
  },
  permIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permIcon: {
    fontSize: 19,
  },
  permTextWrap: {
    flex: 1,
  },
  permTitle: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  permDesc: {
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 2,
  },
  statusPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
  },
  statusPillText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  primaryBtn: {
    borderRadius: 16,
    paddingVertical: 15,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  skipBtn: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  skipText: {
    fontSize: 13,
    fontWeight: '600',
  },
});

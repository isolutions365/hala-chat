import React, { useEffect, useState } from 'react';
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useHalaTheme } from '../theme/halaTheme';
import {
  HALA_CALL_TONES,
  HALA_GROUP_TONES,
  HALA_MESSAGE_TONES,
  HALA_RINGBACK_TONES,
  type GroupNotifyMode,
  type NotificationPreferences,
  type TonePresetItem,
} from '../notifications/notificationPreferences';
import {
  openAndroidFullScreenCallSettings,
  previewNativeTone,
  stopNativePreviewTone,
} from '../notifications/nativeNotificationBridge';

interface NotificationsSettingsSheetProps {
  visible: boolean;
  isRtl: boolean;
  prefs: NotificationPreferences;
  onUpdatePrefs: (patch: Partial<NotificationPreferences>) => void;
  onResetPrefs: () => void;
  onClose: () => void;
}

export function NotificationsSettingsSheet({
  visible,
  isRtl,
  prefs,
  onUpdatePrefs,
  onResetPrefs,
  onClose,
}: NotificationsSettingsSheetProps): React.JSX.Element {
  const { palette } = useHalaTheme();
  const [playingTone, setPlayingTone] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) {
      stopNativePreviewTone();
      setPlayingTone(null);
    }
    return () => {
      stopNativePreviewTone();
    };
  }, [visible]);

  const handlePreview = (rawName: string) => {
    if (playingTone === rawName) {
      stopNativePreviewTone();
      setPlayingTone(null);
      return;
    }
    setPlayingTone(rawName);
    previewNativeTone(rawName);
  };

  const renderToneList = (
    items: TonePresetItem[],
    selectedId: string,
    onSelect: (id: string) => void
  ) => (
    <View style={styles.toneList}>
      {items.map((item) => {
        const active = item.id === selectedId;
        const previewing = playingTone === item.rawName;
        return (
          <View
            key={`${item.id}_${item.rawName}`}
            style={[
              styles.toneRow,
              {
                backgroundColor: active ? palette.primarySoft : palette.inputBg,
                borderColor: active ? palette.primary : palette.border,
              },
            ]}
          >
            <TouchableOpacity
              style={styles.toneSelectTouch}
              onPress={() => {
                onSelect(item.id);
                handlePreview(item.rawName);
              }}
              activeOpacity={0.8}
            >
              <View
                style={[
                  styles.radioOuter,
                  { borderColor: active ? palette.primary : palette.inkMuted },
                ]}
              >
                {active && (
                  <View style={[styles.radioInner, { backgroundColor: palette.primary }]} />
                )}
              </View>
              <Text
                style={[
                  styles.toneTitle,
                  { color: active ? palette.primaryTintText : palette.inkPrimary },
                ]}
                numberOfLines={1}
              >
                {isRtl ? item.nameAr : item.nameEn}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.previewBtn,
                {
                  backgroundColor: previewing ? palette.primary : palette.surface,
                  borderColor: palette.border,
                },
              ]}
              onPress={() => handlePreview(item.rawName)}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.previewBtnText,
                  { color: previewing ? '#FFFFFF' : palette.primaryTintText },
                ]}
              >
                {previewing ? '■' : '▶'}
              </Text>
            </TouchableOpacity>
          </View>
        );
      })}
    </View>
  );

  const renderToggleRow = (
    icon: string,
    title: string,
    subtitle: string,
    value: boolean,
    onChange: (next: boolean) => void
  ) => (
    <View
      style={[
        styles.toggleRow,
        { backgroundColor: palette.inputBg, borderColor: palette.border },
      ]}
    >
      <Text style={styles.rowIcon}>{icon}</Text>
      <View style={styles.rowTextCol}>
        <Text style={[styles.rowTitle, { color: palette.inkPrimary }]}>{title}</Text>
        <Text style={[styles.rowSub, { color: palette.inkSecondary }]}>{subtitle}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: palette.border, true: palette.primary }}
        thumbColor="#FFFFFF"
      />
    </View>
  );

  const groupModes: Array<{ id: GroupNotifyMode; en: string; ar: string }> = [
    { id: 'all', en: 'All', ar: 'الكل' },
    { id: 'mentions', en: 'Mentions', ar: 'الإشارات' },
    { id: 'off', en: 'Muted', ar: 'مكتوم' },
  ];

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <TouchableOpacity
        style={[styles.backdrop, { backgroundColor: palette.overlayBg }]}
        activeOpacity={1}
        onPress={onClose}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={[
            styles.sheet,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
          onPress={() => {}}
        >
          <View style={[styles.handle, { backgroundColor: palette.border }]} />

          <View style={[styles.header, { borderBottomColor: palette.borderSubtle }]}>
            <Text style={[styles.title, { color: palette.inkPrimary }]}>
              {isRtl ? 'الإشعارات والنغمات' : 'Notifications & Sounds'}
            </Text>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Text style={[styles.closeText, { color: palette.inkSecondary }]}>✕</Text>
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
            {/* Copyright-free badge */}
            <View
              style={[
                styles.bannerCard,
                { backgroundColor: palette.primarySoft, borderColor: palette.primary },
              ]}
            >
              <Text style={styles.bannerEmoji}>🎵</Text>
              <View style={{ flex: 1 }}>
                <Text style={[styles.bannerTitle, { color: palette.primaryTintText }]}>
                  {isRtl ? 'نغمات هلا الأصلية المدمجة' : 'Original Hala Tones Included'}
                </Text>
                <Text style={[styles.bannerSub, { color: palette.inkSecondary }]}>
                  {isRtl
                    ? 'جميع النغمات حصرية لهلا وخالية من حقوق النشر. اضغط للاستماع الفوري.'
                    : 'Copyright-free custom Hala chimes built right in. Tap any tone to preview.'}
                </Text>
              </View>
            </View>

            {/* Messages Section */}
            <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
              {isRtl ? 'الرسائل الخاصة' : 'Private Messages'}
            </Text>
            {renderToggleRow(
              '💬',
              isRtl ? 'إشعارات الرسائل' : 'Message Notifications',
              isRtl ? 'تنبيه عند وصول رسالة جديدة' : 'Alert when a new chat arrives',
              prefs.messagesEnabled,
              (v) => onUpdatePrefs({ messagesEnabled: v })
            )}
            {renderToneList(HALA_MESSAGE_TONES, prefs.messageToneId, (id) =>
              onUpdatePrefs({ messageToneId: id })
            )}

            {/* Group Alerts Section */}
            <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
              {isRtl ? 'المجموعات' : 'Group Chats'}
            </Text>
            <View
              style={[
                styles.segmentBar,
                { backgroundColor: palette.inputBg, borderColor: palette.border },
              ]}
            >
              {groupModes.map((m) => {
                const selected = prefs.groupMode === m.id;
                return (
                  <TouchableOpacity
                    key={m.id}
                    style={[
                      styles.segItem,
                      selected && {
                        backgroundColor: palette.surface,
                        borderColor: palette.primary,
                        borderWidth: 1,
                      },
                    ]}
                    onPress={() => onUpdatePrefs({ groupMode: m.id })}
                  >
                    <Text
                      style={[
                        styles.segText,
                        { color: selected ? palette.primaryTintText : palette.inkSecondary },
                      ]}
                    >
                      {isRtl ? m.ar : m.en}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {renderToneList(HALA_GROUP_TONES, prefs.groupToneId, (id) =>
              onUpdatePrefs({ groupToneId: id })
            )}

            {/* Voice & Video Calls */}
            <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
              {isRtl ? 'المكالمات الصوتية والفيديو' : 'Voice & Video Calls'}
            </Text>
            {renderToggleRow(
              '📞',
              isRtl ? 'رنين المكالمات الواردة' : 'Incoming Call Ringtone',
              isRtl ? 'تشغيل النغمة وإيقاظ الشاشة للمكالمات' : 'Play ringtone and wake screen for calls',
              prefs.callsEnabled,
              (v) => onUpdatePrefs({ callsEnabled: v })
            )}
            {renderToneList(HALA_CALL_TONES, prefs.callToneId, (id) =>
              onUpdatePrefs({ callToneId: id })
            )}

            <Text style={[styles.subFieldLabel, { color: palette.inkSecondary }]}>
              {isRtl ? 'نغمة انتظار الاتصال الصادر (Calling / Ringing)' : 'Outgoing Calling / Ringback Tone'}
            </Text>
            {renderToneList(HALA_RINGBACK_TONES, prefs.ringbackToneId, (id) =>
              onUpdatePrefs({ ringbackToneId: id })
            )}

            {/* Stories & Reels */}
            <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
              {isRtl ? 'القصص والمقاطع (Stories & Reels)' : 'Stories & Reels'}
            </Text>
            {renderToggleRow(
              '✨',
              isRtl ? 'تنبيهات القصص واللحظات' : 'Story & Moment Alerts',
              isRtl ? 'إشعار عند نشر صديق لقصة جديدة' : 'Notify when friends post new stories',
              prefs.storiesEnabled,
              (v) => onUpdatePrefs({ storiesEnabled: v })
            )}
            {renderToggleRow(
              '🎬',
              isRtl ? 'تنبيهات الريلز (Hala Stage)' : 'Hala Stage & Reels Alerts',
              isRtl ? 'إشعارات التفاعل والمقاطع الجديدة' : 'Activity and new reel notifications',
              prefs.reelsEnabled,
              (v) => onUpdatePrefs({ reelsEnabled: v })
            )}

            {/* Delivery & Lockscreen Privacy */}
            <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
              {isRtl ? 'إيقاظ الشاشة والخصوصية' : 'Screen Wake, Banners & Privacy'}
            </Text>
            {renderToggleRow(
              '📳',
              isRtl ? 'الاهتزاز (Vibrate)' : 'Vibration',
              isRtl ? 'اهتزاز مع المكالمات والرسائل' : 'Vibrate on incoming calls and messages',
              prefs.vibrationEnabled,
              (v) => onUpdatePrefs({ vibrationEnabled: v })
            )}
            {renderToggleRow(
              '⚡',
              isRtl ? 'إيقاظ الشاشة والظهور الكامل' : 'High-Priority Wake & Popups',
              isRtl ? 'إظهار التنبيهات فوق القفل وإيقاظ الجهاز' : 'Wake locked screen for calls & urgent messages',
              prefs.highPriorityWake,
              (v) => onUpdatePrefs({ highPriorityWake: v })
            )}
            {renderToggleRow(
              '🔔',
              isRtl ? 'لافتات الإشعارات داخل التطبيق' : 'In-App Floating Banners',
              isRtl ? 'إظهار شريط علوي لطيف أثناء التصفح' : 'Show top banner & chime while using Hala',
              prefs.inAppBannerEnabled,
              (v) => onUpdatePrefs({ inAppBannerEnabled: v })
            )}
            {renderToggleRow(
              '🔒',
              isRtl ? 'إخفاء نص الرسالة على شاشة القفل' : 'Hide Content on Lock Screen',
              isRtl
                ? 'عرض "رسالة جديدة" فقط بدلاً من المعاينة'
                : 'Show sender & generic alert instead of preview',
              prefs.lockscreenPrivacy === 'private',
              (priv) => onUpdatePrefs({ lockscreenPrivacy: priv ? 'private' : 'public' })
            )}

            {/* Android System Notification / FullScreen Shortcut */}
            {Platform.OS === 'android' && (
              <TouchableOpacity
                style={[
                  styles.systemBtn,
                  { backgroundColor: palette.surfaceTinted, borderColor: palette.border },
                ]}
                onPress={openAndroidFullScreenCallSettings}
              >
                <Text style={[styles.systemBtnText, { color: palette.primaryTintText }]}>
                  ⚙️{' '}
                  {isRtl
                    ? 'إعدادات النظام للإشعارات والشاشة الكاملة'
                    : 'Android Full-Screen & Channel Settings'}
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.resetBtn, { backgroundColor: palette.dangerSoft }]}
              onPress={onResetPrefs}
            >
              <Text style={[styles.resetBtnText, { color: palette.danger }]}>
                {isRtl ? 'استعادة إعدادات الإشعارات الافتراضية' : 'Reset Notification Defaults'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 24,
    maxHeight: '90%',
  },
  handle: {
    width: 42,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
    marginBottom: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    marginBottom: 12,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    fontSize: 16,
    fontWeight: '700',
  },
  body: {
    gap: 10,
    paddingBottom: 18,
  },
  bannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: 16,
    borderWidth: 1,
  },
  bannerEmoji: {
    fontSize: 22,
  },
  bannerTitle: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  bannerSub: {
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 2,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '800',
    marginTop: 6,
  },
  subFieldLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    marginTop: 2,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 16,
    borderWidth: 1,
  },
  rowIcon: {
    fontSize: 19,
  },
  rowTextCol: {
    flex: 1,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  rowSub: {
    fontSize: 11.5,
    marginTop: 2,
  },
  segmentBar: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 14,
    borderWidth: 1,
    gap: 4,
  },
  segItem: {
    flex: 1,
    minHeight: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  toneList: {
    gap: 6,
  },
  toneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    minHeight: 46,
    gap: 10,
  },
  toneSelectTouch: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  radioOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioInner: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  toneTitle: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '700',
  },
  previewBtn: {
    width: 34,
    height: 30,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewBtnText: {
    fontSize: 12,
    fontWeight: '800',
  },
  systemBtn: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    marginTop: 4,
  },
  systemBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  resetBtn: {
    minHeight: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  resetBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
  },
});

import React from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import type { RegionPreset } from '../features/featureRegistry';
import { useHalaTheme } from '../theme/halaTheme';
import {
  HalaCompassIcon,
  HalaPaletteIcon,
  HalaPinIcon,
  HalaSettingsIcon,
} from './HalaIcons';

interface SettingsSheetProps {
  visible: boolean;
  isRtl: boolean;
  senderName: string;
  userPhone?: string;
  twoFactorEnabled?: boolean;
  regionPreset: RegionPreset;
  onClose: () => void;
  onToggleRtl: () => void;
  onChangeRegion: (preset: RegionPreset) => void;
  onOpenPersonalize: () => void;
  onOpenNotifications?: () => void;
  onOpenTwoStep?: () => void;
  onOpenMyQr?: () => void;
  onOpenSnapMap: () => void;
  onOpenPrayer: () => void;
  onOpenPermissions?: () => void;
  onLogout: () => void;
}

export function SettingsSheet({
  visible,
  isRtl,
  senderName,
  userPhone = '',
  twoFactorEnabled = false,
  regionPreset,
  onClose,
  onToggleRtl,
  onChangeRegion,
  onOpenPersonalize,
  onOpenNotifications,
  onOpenTwoStep,
  onOpenMyQr,
  onOpenSnapMap,
  onOpenPrayer,
  onOpenPermissions,
  onLogout,
}: SettingsSheetProps): React.JSX.Element {
  const { mode, palette, setMode } = useHalaTheme();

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

          <View style={[styles.sheetHeader, { borderBottomColor: palette.borderSubtle }]}>
            <Text style={[styles.sheetTitle, { color: palette.inkPrimary }]}>
              {isRtl ? 'الإعدادات والحساب' : 'Settings & Account'}
            </Text>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Text style={[styles.closeBtnText, { color: palette.inkSecondary }]}>✕</Text>
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
            {/* Profile Banner */}
            <View
              style={[
                styles.profileCard,
                { backgroundColor: palette.surfaceTinted, borderColor: palette.border },
              ]}
            >
              <View style={[styles.profileAvatar, { backgroundColor: palette.primary }]}>
                <Text style={styles.profileAvatarText}>
                  {(senderName || 'H').slice(0, 1).toUpperCase()}
                </Text>
              </View>
              <View style={styles.profileInfo}>
                <Text style={[styles.profileName, { color: palette.inkPrimary }]} numberOfLines={1}>
                  {senderName}
                </Text>
                <Text style={[styles.profileSub, { color: palette.primaryTintText }]} numberOfLines={1}>
                  {userPhone || (isRtl ? 'حساب هلا الخاص' : 'Hala Private Account')}
                </Text>
              </View>
              {onOpenMyQr && (
                <TouchableOpacity
                  style={[
                    styles.qrPillBtn,
                    { backgroundColor: palette.primarySoft, borderColor: palette.primary },
                  ]}
                  onPress={() => {
                    onClose();
                    onOpenMyQr();
                  }}
                >
                  <Text style={[styles.qrPillText, { color: palette.primaryTintText }]}>
                    QR ▣
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Notifications & Sounds Hub Card */}
            {onOpenNotifications && (
              <TouchableOpacity
                style={[
                  styles.personalizeCard,
                  { backgroundColor: palette.surfaceTinted, borderColor: palette.border },
                ]}
                onPress={() => {
                  onClose();
                  onOpenNotifications();
                }}
                activeOpacity={0.85}
              >
                <View style={[styles.personalizeIconBox, { backgroundColor: '#0F766E' }]}>
                  <Text style={{ fontSize: 18 }}>🔔</Text>
                </View>
                <View style={styles.personalizeInfo}>
                  <Text style={[styles.personalizeTitle, { color: palette.inkPrimary }]}>
                    {isRtl ? 'الإشعارات والنغمات (هلا الأصلية)' : 'Notifications & Hala Tones'}
                  </Text>
                  <Text style={[styles.personalizeSub, { color: palette.inkSecondary }]}>
                    {isRtl
                      ? 'نغمات المكالمات والرسائل، القصص، الخصوصية، وإيقاظ الشاشة'
                      : 'Custom ringtones, message chimes, stories & lockscreen privacy'}
                  </Text>
                </View>
                <Text style={[styles.actionChevron, { color: palette.primaryTintText }]}>›</Text>
              </TouchableOpacity>
            )}

            {/* Two-Step Verification PIN Card */}
            {onOpenTwoStep && (
              <TouchableOpacity
                style={[
                  styles.actionRow,
                  { backgroundColor: palette.inputBg, borderColor: palette.border },
                ]}
                onPress={() => {
                  onClose();
                  onOpenTwoStep();
                }}
                activeOpacity={0.85}
              >
                <Text style={styles.actionIcon}>🔐</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.actionLabel, { color: palette.inkPrimary }]}>
                    {isRtl ? 'التحقق بخطوتين (رمز PIN)' : 'Two-Step PIN & Recovery Email'}
                  </Text>
                </View>
                <View
                  style={[
                    styles.statusTag,
                    {
                      backgroundColor: twoFactorEnabled ? palette.primarySoft : palette.goldSoft,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusTagText,
                      {
                        color: twoFactorEnabled ? palette.primaryTintText : palette.goldInk,
                      },
                    ]}
                  >
                    {twoFactorEnabled
                      ? isRtl
                        ? 'مفعّل'
                        : 'On'
                      : isRtl
                        ? 'غير معيّن'
                        : 'Set Up'}
                  </Text>
                </View>
              </TouchableOpacity>
            )}

            {/* Personalization Studio Launch Card */}
            <TouchableOpacity
              style={[
                styles.personalizeCard,
                { backgroundColor: palette.primarySoft, borderColor: palette.primary },
              ]}
              onPress={() => {
                onClose();
                onOpenPersonalize();
              }}
              activeOpacity={0.85}
            >
              <View style={[styles.personalizeIconBox, { backgroundColor: palette.primary }]}>
                <HalaPaletteIcon size={20} color="#FFFFFF" accentColor={palette.gold} />
              </View>
              <View style={styles.personalizeInfo}>
                <Text style={[styles.personalizeTitle, { color: palette.primaryTintText }]}>
                  {isRtl ? 'تخصيص الإيموجي والشاشات والتخطيط' : 'Customize Emojis, Screens & Layout'}
                </Text>
                <Text style={[styles.personalizeSub, { color: palette.inkSecondary }]}>
                  {isRtl
                    ? 'الألوان، خلفيات الدردشة، باقة التفاعل، وشكل الشريط'
                    : 'Colors, chat wallpaper, reaction bar & dock layout'}
                </Text>
              </View>
              <Text style={[styles.actionChevron, { color: palette.primaryTintText }]}>›</Text>
            </TouchableOpacity>

            {/* Theme Switcher */}
            <View style={styles.section}>
              <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                {isRtl ? 'المظهر (الوضع الفاتح / الداكن)' : 'Appearance'}
              </Text>
              <View
                style={[
                  styles.segmentBar,
                  { backgroundColor: palette.inputBg, borderColor: palette.border },
                ]}
              >
                <TouchableOpacity
                  style={[
                    styles.segItem,
                    mode === 'light' && {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                      borderWidth: 1,
                    },
                  ]}
                  onPress={() => setMode('light')}
                >
                  <Text
                    style={[
                      styles.segText,
                      { color: mode === 'light' ? palette.primaryTintText : palette.inkSecondary },
                    ]}
                  >
                    {isRtl ? '☀️ فاتح' : '☀️ Light'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.segItem,
                    mode === 'dark' && {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                      borderWidth: 1,
                    },
                  ]}
                  onPress={() => setMode('dark')}
                >
                  <Text
                    style={[
                      styles.segText,
                      { color: mode === 'dark' ? palette.primaryTintText : palette.inkSecondary },
                    ]}
                  >
                    {isRtl ? '🌙 داكن' : '🌙 Dark'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Language Switcher */}
            <View style={styles.section}>
              <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                {isRtl ? 'اللغة' : 'Language'}
              </Text>
              <TouchableOpacity
                style={[
                  styles.actionRow,
                  { backgroundColor: palette.inputBg, borderColor: palette.border },
                ]}
                onPress={onToggleRtl}
              >
                <Text style={styles.actionIcon}>🌐</Text>
                <Text style={[styles.actionLabel, { color: palette.inkPrimary }]}>
                  {isRtl ? 'العربية (التبديل إلى English)' : 'English (Switch to العربية)'}
                </Text>
                <Text style={[styles.actionChevron, { color: palette.primaryTintText }]}>
                  {isRtl ? 'EN' : 'AR'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Region Preset */}
            <View style={styles.section}>
              <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                {isRtl ? 'تجربة المنطقة' : 'Regional Experience'}
              </Text>
              <View
                style={[
                  styles.segmentBar,
                  { backgroundColor: palette.inputBg, borderColor: palette.border },
                ]}
              >
                <TouchableOpacity
                  style={[
                    styles.segItem,
                    regionPreset === 'saudi_gcc' && {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                      borderWidth: 1,
                    },
                  ]}
                  onPress={() => onChangeRegion('saudi_gcc')}
                >
                  <Text
                    style={[
                      styles.segText,
                      {
                        color:
                          regionPreset === 'saudi_gcc'
                            ? palette.primaryTintText
                            : palette.inkSecondary,
                      },
                    ]}
                  >
                    {isRtl ? 'السعودية والخليج' : 'Saudi & GCC'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.segItem,
                    regionPreset === 'global' && {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                      borderWidth: 1,
                    },
                  ]}
                  onPress={() => onChangeRegion('global')}
                >
                  <Text
                    style={[
                      styles.segText,
                      {
                        color:
                          regionPreset === 'global'
                            ? palette.primaryTintText
                            : palette.inkSecondary,
                      },
                    ]}
                  >
                    {isRtl ? 'عالمي' : 'Global'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Utility Shortcuts */}
            <View style={styles.section}>
              <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                {isRtl ? 'أدوات هلا' : 'Hala Tools'}
              </Text>
              <TouchableOpacity
                style={[
                  styles.actionRow,
                  { backgroundColor: palette.inputBg, borderColor: palette.border },
                ]}
                onPress={() => {
                  onClose();
                  onOpenSnapMap();
                }}
              >
                <HalaPinIcon size={20} color={palette.primaryTintText} accentColor={palette.gold} />
                <Text style={[styles.actionLabel, { color: palette.inkPrimary }]}>
                  {isRtl ? 'خريطة المواقع والخصوصية' : 'Location Map & Privacy'}
                </Text>
                <Text style={[styles.actionChevron, { color: palette.inkMuted }]}>›</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.actionRow,
                  { backgroundColor: palette.inputBg, borderColor: palette.border },
                ]}
                onPress={() => {
                  onClose();
                  onOpenPrayer();
                }}
              >
                <HalaCompassIcon
                  size={20}
                  color={palette.primaryTintText}
                  accentColor={palette.gold}
                />
                <Text style={[styles.actionLabel, { color: palette.inkPrimary }]}>
                  {isRtl ? 'مواقيت الصلاة والقبلة' : 'Prayer Times & Qibla'}
                </Text>
                <Text style={[styles.actionChevron, { color: palette.inkMuted }]}>›</Text>
              </TouchableOpacity>

              {onOpenPermissions && (
                <TouchableOpacity
                  style={[
                    styles.actionRow,
                    { backgroundColor: palette.inputBg, borderColor: palette.border },
                  ]}
                  onPress={() => {
                    onClose();
                    onOpenPermissions();
                  }}
                >
                  <Text style={styles.actionIcon}>🔔</Text>
                  <Text style={[styles.actionLabel, { color: palette.inkPrimary }]}>
                    {isRtl
                      ? 'الأذونات والإشعارات وإيقاظ الشاشة'
                      : 'Permissions, Alerts & Call Wake-Up'}
                  </Text>
                  <Text style={[styles.actionChevron, { color: palette.inkMuted }]}>›</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Sign Out */}
            <TouchableOpacity
              style={[styles.logoutBtn, { backgroundColor: palette.dangerSoft }]}
              onPress={() => {
                onClose();
                onLogout();
              }}
              activeOpacity={0.85}
            >
              <Text style={[styles.logoutText, { color: palette.danger }]}>
                {isRtl ? 'تسجيل الخروج' : 'Sign Out'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

interface MoreToolsSheetProps {
  visible: boolean;
  isRtl: boolean;
  onClose: () => void;
  onOpenSnapMap: () => void;
  onOpenPrayer: () => void;
  onOpenPersonalize: () => void;
  onOpenSettings: () => void;
}

export function MoreToolsSheet({
  visible,
  isRtl,
  onClose,
  onOpenSnapMap,
  onOpenPrayer,
  onOpenPersonalize,
  onOpenSettings,
}: MoreToolsSheetProps): React.JSX.Element {
  const { palette } = useHalaTheme();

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
          <View style={[styles.sheetHeader, { borderBottomColor: palette.borderSubtle }]}>
            <Text style={[styles.sheetTitle, { color: palette.inkPrimary }]}>
              {isRtl ? 'أدوات هلا' : 'Hala Tools'}
            </Text>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Text style={[styles.closeBtnText, { color: palette.inkSecondary }]}>✕</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.toolsGrid}>
            <TouchableOpacity
              style={[
                styles.toolCard,
                { backgroundColor: palette.surfaceTinted, borderColor: palette.border },
              ]}
              onPress={() => {
                onClose();
                onOpenSnapMap();
              }}
              activeOpacity={0.8}
            >
              <HalaPinIcon size={28} color={palette.primaryTintText} accentColor={palette.gold} />
              <Text style={[styles.toolTitle, { color: palette.inkPrimary }]}>
                {isRtl ? 'خريطة المواقع' : 'Location Map'}
              </Text>
              <Text style={[styles.toolSub, { color: palette.inkSecondary }]}>
                {isRtl ? 'وضع الخصوصية ومشاركة الموقع' : 'Privacy Mode & Pin Share'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.toolCard,
                { backgroundColor: palette.surfaceTinted, borderColor: palette.border },
              ]}
              onPress={() => {
                onClose();
                onOpenPrayer();
              }}
              activeOpacity={0.8}
            >
              <HalaCompassIcon
                size={28}
                color={palette.primaryTintText}
                accentColor={palette.gold}
              />
              <Text style={[styles.toolTitle, { color: palette.inkPrimary }]}>
                {isRtl ? 'الصلاة والقبلة' : 'Prayer & Qibla'}
              </Text>
              <Text style={[styles.toolSub, { color: palette.inkSecondary }]}>
                {isRtl ? 'مواقيت الصلاة والبوصلة' : 'Daily Times & Compass'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.body}>
            <TouchableOpacity
              style={[
                styles.actionRow,
                { backgroundColor: palette.primarySoft, borderColor: palette.primary },
              ]}
              onPress={() => {
                onClose();
                onOpenPersonalize();
              }}
            >
              <HalaPaletteIcon
                size={20}
                color={palette.primaryTintText}
                accentColor={palette.gold}
              />
              <Text style={[styles.actionLabel, { color: palette.primaryTintText }]}>
                {isRtl ? 'تخصيص الإيموجي والشاشات والتخطيط' : 'Customize Emojis, Screens & Layout'}
              </Text>
              <Text style={[styles.actionChevron, { color: palette.primaryTintText }]}>›</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.actionRow,
                { backgroundColor: palette.inputBg, borderColor: palette.border },
              ]}
              onPress={() => {
                onClose();
                onOpenSettings();
              }}
            >
              <HalaSettingsIcon
                size={20}
                color={palette.primaryTintText}
                accentColor={palette.gold}
              />
              <Text style={[styles.actionLabel, { color: palette.inkPrimary }]}>
                {isRtl ? 'المظهر واللغة والإعدادات' : 'Theme, Language & Settings'}
              </Text>
              <Text style={[styles.actionChevron, { color: palette.inkMuted }]}>›</Text>
            </TouchableOpacity>
          </View>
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
    paddingBottom: 26,
    maxHeight: '85%',
  },
  handle: {
    width: 42,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
    marginBottom: 12,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    marginBottom: 14,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: {
    fontSize: 16,
    fontWeight: '700',
  },
  body: {
    gap: 14,
    paddingBottom: 6,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  profileAvatar: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarText: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
  },
  profileInfo: {
    flex: 1,
  },
  profileName: {
    fontSize: 16,
    fontWeight: '800',
  },
  profileSub: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  personalizeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: 18,
    borderWidth: 1,
  },
  personalizeIconBox: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  personalizeInfo: {
    flex: 1,
  },
  personalizeTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  personalizeSub: {
    fontSize: 11.5,
    marginTop: 2,
  },
  section: {
    gap: 8,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  segmentBar: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 999,
    borderWidth: 1,
    gap: 4,
  },
  segItem: {
    flex: 1,
    minHeight: 42,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    minHeight: 50,
    borderRadius: 16,
    borderWidth: 1,
  },
  actionIcon: {
    fontSize: 18,
  },
  actionLabel: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
  },
  actionChevron: {
    fontSize: 15,
    fontWeight: '800',
  },
  logoutBtn: {
    minHeight: 50,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  logoutText: {
    fontSize: 15,
    fontWeight: '800',
  },
  toolsGrid: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 14,
  },
  toolCard: {
    flex: 1,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    alignItems: 'center',
    gap: 8,
  },
  toolTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  toolSub: {
    fontSize: 11.5,
    textAlign: 'center',
    lineHeight: 16,
  },
  qrPillBtn: {
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrPillText: {
    fontSize: 12,
    fontWeight: '900',
  },
  statusTag: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  statusTagText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
});

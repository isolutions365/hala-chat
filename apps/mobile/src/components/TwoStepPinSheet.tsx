import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import type { MobileAuthService } from '../auth/authService';
import { useHalaTheme } from '../theme/halaTheme';

interface TwoStepPinSheetProps {
  visible: boolean;
  isRtl: boolean;
  uid: string;
  twoFactorEnabled: boolean;
  recoveryEmail?: string;
  authService: MobileAuthService;
  onClose: () => void;
  onStatusChanged: (enabled: boolean, nextRecoveryEmail?: string) => void;
}

export function TwoStepPinSheet({
  visible,
  isRtl,
  uid,
  twoFactorEnabled,
  recoveryEmail = '',
  authService,
  onClose,
  onStatusChanged,
}: TwoStepPinSheetProps): React.JSX.Element {
  const { palette } = useHalaTheme();

  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [emailInput, setEmailInput] = useState(recoveryEmail);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) {
      setPin('');
      setConfirmPin('');
      setErrorMsg(null);
      setSuccessMsg(null);
      return;
    }
    setEmailInput(recoveryEmail);
  }, [visible, recoveryEmail]);

  const handleSavePin = async () => {
    if (busy) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!/^\d{6}$/.test(pin)) {
      setErrorMsg(isRtl ? 'أدخل رمزاً مكوناً من 6 أرقام.' : 'Please enter a 6-digit PIN.');
      return;
    }
    if (pin !== confirmPin) {
      setErrorMsg(isRtl ? 'الرمزان غير متطابقين.' : 'PINs do not match.');
      return;
    }
    setBusy(true);
    try {
      await authService.setupTwoStepPin(uid, pin);
      setPin('');
      setConfirmPin('');
      setSuccessMsg(
        isRtl
          ? 'تم حفظ رمز الحماية السحابي وتفعيل التحقق بخطوتين.'
          : 'Your 6-digit security PIN and key backup are now saved!'
      );
      onStatusChanged(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save PIN.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRecoveryEmail = async () => {
    if (busy) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const saved = await authService.setRecoveryEmail(emailInput);
      setSuccessMsg(
        isRtl
          ? `تم حفظ بريد الاسترداد: ${saved}`
          : `Recovery email saved: ${saved}`
      );
      onStatusChanged(twoFactorEnabled, saved);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save recovery email.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisablePin = async () => {
    if (busy) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      await authService.disableTwoStepPin(uid);
      setSuccessMsg(isRtl ? 'تم إيقاف التحقق بخطوتين.' : 'Two-step PIN verification disabled.');
      onStatusChanged(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to disable two-step PIN.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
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
                {isRtl ? 'التحقق بخطوتين (رمز PIN)' : 'Two-Step PIN & Backup'}
              </Text>
              <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
                <Text style={[styles.closeText, { color: palette.inkSecondary }]}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.body}
            >
              {/* Status Card */}
              <View
                style={[
                  styles.statusCard,
                  {
                    backgroundColor: twoFactorEnabled ? palette.primarySoft : palette.goldSoft,
                    borderColor: twoFactorEnabled ? palette.primary : palette.gold,
                  },
                ]}
              >
                <Text style={styles.statusIcon}>{twoFactorEnabled ? '🛡️' : '🔐'}</Text>
                <View style={{ flex: 1 }}>
                  <Text
                    style={[
                      styles.statusTitle,
                      { color: twoFactorEnabled ? palette.primaryTintText : palette.goldInk },
                    ]}
                  >
                    {twoFactorEnabled
                      ? isRtl
                        ? 'الحماية برمز PIN مفعلة'
                        : 'Two-Step PIN Enabled'
                      : isRtl
                        ? 'لم يتم تعيين رمز PIN بعد'
                        : 'Two-Step PIN Not Configured'}
                  </Text>
                  <Text style={[styles.statusSub, { color: palette.inkSecondary }]}>
                    {twoFactorEnabled
                      ? isRtl
                        ? 'يمكنك تغيير الرمز أو تحديث بريد الاسترداد أدناه.'
                        : 'Your encrypted key backup is protected. Change PIN or recovery email below.'
                      : isRtl
                        ? 'أنشئ رمزاً من 6 أرقام لحماية محادثاتك عند تغيير الجهاز.'
                        : 'Create a 6-digit PIN to protect and restore your chats on new devices.'}
                  </Text>
                </View>
              </View>

              {Boolean(errorMsg) && (
                <View style={[styles.banner, { backgroundColor: palette.dangerSoft }]}>
                  <Text style={[styles.bannerText, { color: palette.danger }]}>{errorMsg}</Text>
                </View>
              )}
              {Boolean(successMsg) && (
                <View style={[styles.banner, { backgroundColor: palette.primarySoft }]}>
                  <Text style={[styles.bannerText, { color: palette.primaryTintText }]}>
                    {successMsg}
                  </Text>
                </View>
              )}

              {/* Create / Change PIN */}
              <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                {twoFactorEnabled
                  ? isRtl
                    ? 'تغيير رمز PIN (6 أرقام)'
                    : 'Change 6-Digit PIN'
                  : isRtl
                    ? 'إنشاء رمز PIN جديد (6 أرقام)'
                    : 'Create 6-Digit PIN'}
              </Text>
              <TextInput
                style={[
                  styles.pinInput,
                  {
                    backgroundColor: palette.inputBg,
                    borderColor: palette.border,
                    color: palette.inkPrimary,
                  },
                ]}
                value={pin}
                onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                secureTextEntry
                maxLength={6}
                placeholder={isRtl ? 'رمز PIN من 6 أرقام' : 'Enter 6-digit PIN'}
                placeholderTextColor={palette.inkMuted}
              />
              <TextInput
                style={[
                  styles.pinInput,
                  {
                    backgroundColor: palette.inputBg,
                    borderColor: palette.border,
                    color: palette.inkPrimary,
                  },
                ]}
                value={confirmPin}
                onChangeText={(v) => setConfirmPin(v.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                secureTextEntry
                maxLength={6}
                placeholder={isRtl ? 'تأكيد رمز PIN' : 'Confirm 6-digit PIN'}
                placeholderTextColor={palette.inkMuted}
              />

              <TouchableOpacity
                style={[
                  styles.primaryBtn,
                  { backgroundColor: palette.primary },
                  (busy || pin.length !== 6 || confirmPin.length !== 6) && { opacity: 0.55 },
                ]}
                onPress={() => void handleSavePin()}
                disabled={busy || pin.length !== 6 || confirmPin.length !== 6}
              >
                {busy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>
                    {twoFactorEnabled
                      ? isRtl
                        ? 'تحديث رمز PIN'
                        : 'Update PIN & Key Backup'
                      : isRtl
                        ? 'تفعيل رمز PIN الآن'
                        : 'Create PIN & Enable'}
                  </Text>
                )}
              </TouchableOpacity>

              {/* Recovery Email */}
              <Text style={[styles.sectionLabel, { color: palette.inkSecondary, marginTop: 8 }]}>
                {isRtl ? 'بريد استرداد الرمز (اختياري)' : 'Recovery Email (For Forgot PIN)'}
              </Text>
              <TextInput
                style={[
                  styles.emailInput,
                  {
                    backgroundColor: palette.inputBg,
                    borderColor: palette.border,
                    color: palette.inkPrimary,
                  },
                ]}
                value={emailInput}
                onChangeText={setEmailInput}
                keyboardType="email-address"
                autoCapitalize="none"
                placeholder="name@example.com"
                placeholderTextColor={palette.inkMuted}
              />
              <TouchableOpacity
                style={[
                  styles.secondaryBtn,
                  { backgroundColor: palette.surfaceTinted, borderColor: palette.border },
                ]}
                onPress={() => void handleSaveRecoveryEmail()}
                disabled={busy || !emailInput.trim()}
              >
                <Text style={[styles.secondaryBtnText, { color: palette.primaryTintText }]}>
                  {isRtl ? 'حفظ بريد الاسترداد' : 'Save Recovery Email'}
                </Text>
              </TouchableOpacity>

              {twoFactorEnabled && (
                <TouchableOpacity
                  style={[styles.dangerBtn, { backgroundColor: palette.dangerSoft }]}
                  onPress={() => void handleDisablePin()}
                  disabled={busy}
                >
                  <Text style={[styles.dangerBtnText, { color: palette.danger }]}>
                    {isRtl ? 'إيقاف رمز PIN' : 'Disable Two-Step PIN'}
                  </Text>
                </TouchableOpacity>
              )}
            </ScrollView>
          </TouchableOpacity>
        </TouchableOpacity>
      </KeyboardAvoidingView>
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
    maxHeight: '88%',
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
    width: 36,
    height: 36,
    borderRadius: 18,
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
  statusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  statusIcon: {
    fontSize: 24,
  },
  statusTitle: {
    fontSize: 14.5,
    fontWeight: '800',
  },
  statusSub: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  banner: {
    borderRadius: 12,
    padding: 12,
  },
  bannerText: {
    fontSize: 12.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  sectionLabel: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  pinInput: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 18,
    textAlign: 'center',
    letterSpacing: 6,
    fontWeight: '800',
  },
  emailInput: {
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 14,
  },
  primaryBtn: {
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '800',
  },
  secondaryBtn: {
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '800',
  },
  dangerBtn: {
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  dangerBtnText: {
    fontSize: 14,
    fontWeight: '800',
  },
});

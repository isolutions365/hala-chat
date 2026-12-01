import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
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
import type { MobileAuthService, MobileAuthUser, PhoneConfirmationHandle } from '../auth/authService';
import { useHalaTheme } from '../theme/halaTheme';

interface AuthScreenProps {
  isRtl: boolean;
  initialMode?: 'phone' | 'email';
  authService: MobileAuthService;
  onToggleRtl: () => void;
  onBack?: () => void;
  onAuthenticated: (user: MobileAuthUser) => void;
}

interface CountryDialItem {
  code: string;
  dial: string;
  flag: string;
  nameEn: string;
  nameAr: string;
}

const DIAL_COUNTRIES: CountryDialItem[] = [
  { code: 'SA', dial: '+966', flag: '🇸🇦', nameEn: 'Saudi Arabia', nameAr: 'السعودية' },
  { code: 'AE', dial: '+971', flag: '🇦🇪', nameEn: 'UAE', nameAr: 'الإمارات' },
  { code: 'KW', dial: '+965', flag: '🇰🇼', nameEn: 'Kuwait', nameAr: 'الكويت' },
  { code: 'QA', dial: '+974', flag: '🇶🇦', nameEn: 'Qatar', nameAr: 'قطر' },
  { code: 'BH', dial: '+973', flag: '🇧🇭', nameEn: 'Bahrain', nameAr: 'البحرين' },
  { code: 'OM', dial: '+968', flag: '🇴🇲', nameEn: 'Oman', nameAr: 'عُمان' },
  { code: 'EG', dial: '+20', flag: '🇪🇬', nameEn: 'Egypt', nameAr: 'مصر' },
  { code: 'PK', dial: '+92', flag: '🇵🇰', nameEn: 'Pakistan', nameAr: 'باكستان' },
  { code: 'IN', dial: '+91', flag: '🇮🇳', nameEn: 'India', nameAr: 'الهند' },
  { code: 'GB', dial: '+44', flag: '🇬🇧', nameEn: 'United Kingdom', nameAr: 'بريطانيا' },
  { code: 'US', dial: '+1', flag: '🇺🇸', nameEn: 'United States', nameAr: 'أمريكا' },
];

// eslint-disable-next-line @typescript-eslint/no-require-imports
const HALA_ICON = require('../../assets/icon.png');

export function AuthScreen({
  isRtl,
  initialMode = 'phone',
  authService,
  onToggleRtl,
  onBack,
  onAuthenticated,
}: AuthScreenProps): React.JSX.Element {
  const { palette } = useHalaTheme();
  const [authMode, setAuthMode] = useState<'phone' | 'email'>(initialMode);
  const [selectedCountry, setSelectedCountry] = useState<CountryDialItem>(DIAL_COUNTRIES[0]);
  const [countryModalOpen, setCountryModalOpen] = useState(false);
  const [phoneInput, setPhoneInput] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [confirmation, setConfirmation] = useState<PhoneConfirmationHandle | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const otpInputRef = useRef<TextInput | null>(null);

  const cleanAuthError = (err: unknown, fallback: string): string => {
    const raw = err instanceof Error ? err.message : '';
    const cleaned = raw
      .replace(/^\[[a-z0-9_-]+\/[a-z0-9_-]+\]\s*/i, '')
      .replace(/\b(firebase|firestore|sqlite|sql)\b[:\s-]*/gi, '')
      .trim();
    return cleaned || fallback;
  };

  const handleSendOtp = async () => {
    setErrorMsg('');
    setLoading(true);
    try {
      const handle = await authService.sendPhoneOtp(phoneInput, selectedCountry.dial);
      setConfirmation(handle);
    } catch (err: unknown) {
      setErrorMsg(
        cleanAuthError(err, isRtl ? 'تعذر إرسال رمز التحقق.' : 'Failed to send verification code.')
      );
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!confirmation) return;
    setErrorMsg('');
    setLoading(true);
    try {
      const user = await authService.confirmPhoneOtp(confirmation, otpCode);
      onAuthenticated(user);
    } catch (err: unknown) {
      setErrorMsg(
        cleanAuthError(err, isRtl ? 'رمز التحقق غير صحيح.' : 'Invalid verification code.')
      );
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSignIn = async () => {
    setErrorMsg('');
    setLoading(true);
    try {
      const user = await authService.signInEmail(email, password);
      onAuthenticated(user);
    } catch (err: unknown) {
      setErrorMsg(
        cleanAuthError(err, isRtl ? 'فشل تسجيل الدخول بالبريد الإلكتروني.' : 'Email sign-in failed.')
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: palette.canvas }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Top Bar */}
      <View style={styles.topRow}>
        {onBack ? (
          <TouchableOpacity
            style={[
              styles.topBtn,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
            onPress={onBack}
            activeOpacity={0.8}
          >
            <Text style={[styles.topBtnText, { color: palette.inkPrimary }]}>
              {isRtl ? '→ رجوع' : '← Back'}
            </Text>
          </TouchableOpacity>
        ) : (
          <View />
        )}
        <TouchableOpacity
          style={[
            styles.topBtn,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
          onPress={onToggleRtl}
          activeOpacity={0.8}
        >
          <Text style={[styles.topBtnText, { color: palette.primaryTintText }]}>
            {isRtl ? '🌐 English' : '🌐 العربية'}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.brandHeader}>
          <View style={styles.logoHalo}>
            <Image source={HALA_ICON} style={styles.brandLogo} />
          </View>
          <Text style={[styles.title, { color: palette.inkPrimary }]}>
            {confirmation
              ? isRtl
                ? 'أدخل رمز التحقق'
                : 'Verify Your Number'
              : authMode === 'phone'
                ? isRtl
                  ? 'أدخل رقم هاتفك'
                  : 'Enter Your Phone'
                : isRtl
                  ? 'تسجيل الدخول بالبريد'
                  : 'Sign In with Email'}
          </Text>
          <Text style={[styles.subtitle, { color: palette.inkSecondary }]}>
            {confirmation
              ? isRtl
                ? `تم إرسال رمز من 6 أرقام إلى ${selectedCountry.dial} ${phoneInput}`
                : `We sent a 6-digit code to ${selectedCountry.dial} ${phoneInput}`
              : isRtl
                ? 'مساحة آمنة ومشفرة تجمع أحاديثك ومكالماتك'
                : 'Encrypted messaging, snaps, and HD calls'}
          </Text>
        </View>

        {/* Main Capacitor Auth Card */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
            },
          ]}
        >
          {!confirmation && (
            <View
              style={[
                styles.segmentedWrap,
                { backgroundColor: palette.inputBg, borderColor: palette.border },
              ]}
            >
              <TouchableOpacity
                style={[
                  styles.segBtn,
                  authMode === 'phone' && {
                    backgroundColor: palette.surface,
                    borderColor: palette.border,
                    borderWidth: 1,
                  },
                ]}
                onPress={() => {
                  setAuthMode('phone');
                  setErrorMsg('');
                }}
              >
                <Text
                  style={[
                    styles.segText,
                    {
                      color:
                        authMode === 'phone' ? palette.primaryTintText : palette.inkSecondary,
                    },
                  ]}
                >
                  {isRtl ? 'رقم الهاتف' : 'Phone OTP'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.segBtn,
                  authMode === 'email' && {
                    backgroundColor: palette.surface,
                    borderColor: palette.border,
                    borderWidth: 1,
                  },
                ]}
                onPress={() => {
                  setAuthMode('email');
                  setErrorMsg('');
                }}
              >
                <Text
                  style={[
                    styles.segText,
                    {
                      color:
                        authMode === 'email' ? palette.primaryTintText : palette.inkSecondary,
                    },
                  ]}
                >
                  {isRtl ? 'البريد الإلكتروني' : 'Email'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {authMode === 'phone' ? (
            !confirmation ? (
              <View style={styles.form}>
                <Text style={[styles.fieldLabel, { color: palette.inkSecondary }]}>
                  {isRtl ? 'الدولة ورقم الجوال' : 'Country & Mobile Number'}
                </Text>
                <View style={styles.phoneRow}>
                  <TouchableOpacity
                    style={[
                      styles.countryBtn,
                      {
                        backgroundColor: palette.inputBg,
                        borderColor: palette.border,
                      },
                    ]}
                    onPress={() => setCountryModalOpen(true)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.countryFlag}>{selectedCountry.flag}</Text>
                    <Text style={[styles.countryDial, { color: palette.inkPrimary }]}>
                      {selectedCountry.dial}
                    </Text>
                    <Text style={[styles.countryCaret, { color: palette.inkMuted }]}>▾</Text>
                  </TouchableOpacity>

                  <TextInput
                    value={phoneInput}
                    onChangeText={(t) => setPhoneInput(t.replace(/[^\d\s-]/g, ''))}
                    style={[
                      styles.input,
                      styles.phoneField,
                      {
                        backgroundColor: palette.inputBg,
                        borderColor: palette.border,
                        color: palette.inkPrimary,
                      },
                    ]}
                    keyboardType="phone-pad"
                    placeholder={isRtl ? '5xxxxxxxx' : '501 234 567'}
                    placeholderTextColor={palette.inkMuted}
                  />
                </View>

                <TouchableOpacity
                  style={[styles.primaryBtn, loading && styles.btnDisabled]}
                  onPress={() => void handleSendOtp()}
                  disabled={loading}
                  activeOpacity={0.85}
                >
                  {loading ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>
                      {isRtl ? 'إرسال رمز التحقق  ←' : 'Send Verification Code  →'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.form}>
                <TouchableOpacity
                  activeOpacity={1}
                  style={styles.otpBoxesWrap}
                  onPress={() => otpInputRef.current?.focus()}
                >
                  <TextInput
                    ref={otpInputRef}
                    value={otpCode}
                    onChangeText={(v) => setOtpCode(v.replace(/\D/g, '').slice(0, 6))}
                    style={styles.hiddenOtpInput}
                    keyboardType="number-pad"
                    maxLength={6}
                    autoFocus
                    caretHidden
                  />
                  <View style={styles.otpGrid}>
                    {[0, 1, 2, 3, 4, 5].map((idx) => {
                      const ch = otpCode[idx] || '';
                      const isActive = idx === otpCode.length;
                      return (
                        <View
                          key={idx}
                          style={[
                            styles.otpCell,
                            {
                              backgroundColor: palette.inputBg,
                              borderColor: isActive
                                ? palette.primary
                                : ch
                                  ? palette.primaryTintText
                                  : palette.border,
                            },
                          ]}
                        >
                          <Text style={[styles.otpDigit, { color: palette.inkPrimary }]}>{ch}</Text>
                        </View>
                      );
                    })}
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.primaryBtn,
                    (loading || otpCode.length < 6) && styles.btnDisabled,
                  ]}
                  onPress={() => void handleVerifyOtp()}
                  disabled={loading || otpCode.length < 6}
                  activeOpacity={0.85}
                >
                  {loading ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>
                      {isRtl ? 'تأكيد الرمز والمتابعة' : 'Verify & Continue'}
                    </Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.linkTouch}
                  onPress={() => {
                    setConfirmation(null);
                    setOtpCode('');
                    setErrorMsg('');
                  }}
                >
                  <Text style={[styles.linkText, { color: palette.primaryTintText }]}>
                    {isRtl ? 'تغيير رقم الهاتف' : 'Change phone number'}
                  </Text>
                </TouchableOpacity>
              </View>
            )
          ) : (
            <View style={styles.form}>
              <Text style={[styles.fieldLabel, { color: palette.inkSecondary }]}>
                {isRtl ? 'البريد الإلكتروني' : 'Email Address'}
              </Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                style={[
                  styles.input,
                  {
                    backgroundColor: palette.inputBg,
                    borderColor: palette.border,
                    color: palette.inkPrimary,
                  },
                ]}
                autoCapitalize="none"
                keyboardType="email-address"
                placeholder={isRtl ? 'name@example.com' : 'you@example.com'}
                placeholderTextColor={palette.inkMuted}
              />

              <Text style={[styles.fieldLabel, { color: palette.inkSecondary }]}>
                {isRtl ? 'كلمة المرور' : 'Password'}
              </Text>
              <TextInput
                value={password}
                onChangeText={setPassword}
                style={[
                  styles.input,
                  {
                    backgroundColor: palette.inputBg,
                    borderColor: palette.border,
                    color: palette.inkPrimary,
                  },
                ]}
                secureTextEntry
                placeholder={isRtl ? '••••••••' : 'Password'}
                placeholderTextColor={palette.inkMuted}
              />

              <TouchableOpacity
                style={[styles.primaryBtn, loading && styles.btnDisabled]}
                onPress={() => void handleEmailSignIn()}
                disabled={loading}
                activeOpacity={0.85}
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>
                    {isRtl ? 'تسجيل الدخول  ←' : 'Sign In  →'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          {Boolean(errorMsg) && (
            <View style={[styles.errorBanner, { backgroundColor: palette.dangerSoft }]}>
              <Text style={[styles.errorText, { color: palette.danger }]}>{errorMsg}</Text>
            </View>
          )}
        </View>
      </ScrollView>

      {/* Country Picker Bottom Sheet */}
      <Modal
        visible={countryModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setCountryModalOpen(false)}
      >
        <TouchableOpacity
          style={[styles.modalBackdrop, { backgroundColor: palette.overlayBg }]}
          activeOpacity={1}
          onPress={() => setCountryModalOpen(false)}
        >
          <View
            style={[
              styles.countrySheet,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <View style={[styles.dragHandle, { backgroundColor: palette.border }]} />
            <Text style={[styles.sheetTitle, { color: palette.inkPrimary }]}>
              {isRtl ? 'اختر رمز الدولة' : 'Select Country Code'}
            </Text>
            <ScrollView style={styles.countryList}>
              {DIAL_COUNTRIES.map((c) => {
                const active = c.code === selectedCountry.code;
                return (
                  <TouchableOpacity
                    key={c.code}
                    style={[
                      styles.countryOption,
                      active && { backgroundColor: palette.surfaceTinted },
                    ]}
                    onPress={() => {
                      setSelectedCountry(c);
                      setCountryModalOpen(false);
                    }}
                  >
                    <Text style={styles.countryOptionFlag}>{c.flag}</Text>
                    <Text style={[styles.countryOptionName, { color: palette.inkPrimary }]}>
                      {isRtl ? c.nameAr : c.nameEn}
                    </Text>
                    <Text style={[styles.countryOptionDial, { color: palette.primaryTintText }]}>
                      {c.dial}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 6,
  },
  topBtn: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingBottom: 28,
    justifyContent: 'center',
  },
  brandHeader: {
    alignItems: 'center',
    marginBottom: 22,
  },
  logoHalo: {
    padding: 5,
    borderRadius: 26,
    backgroundColor: 'rgba(8,127,117,0.14)',
    marginBottom: 14,
  },
  brandLogo: {
    width: 72,
    height: 72,
    borderRadius: 21,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    marginBottom: 6,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 300,
  },
  card: {
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    gap: 16,
  },
  segmentedWrap: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 16,
    borderWidth: 1,
    gap: 4,
  },
  segBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  form: {
    gap: 12,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: -4,
  },
  phoneRow: {
    flexDirection: 'row',
    gap: 10,
  },
  countryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
  },
  countryFlag: {
    fontSize: 18,
  },
  countryDial: {
    fontSize: 15,
    fontWeight: '700',
  },
  countryCaret: {
    fontSize: 12,
  },
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 52,
    fontSize: 15.5,
  },
  phoneField: {
    flex: 1,
  },
  otpBoxesWrap: {
    position: 'relative',
    marginVertical: 4,
  },
  hiddenOtpInput: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.02,
    zIndex: 10,
  },
  otpGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  otpCell: {
    flex: 1,
    height: 52,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpDigit: {
    fontSize: 22,
    fontWeight: '800',
  },
  primaryBtn: {
    backgroundColor: '#087F75',
    borderRadius: 16,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  btnDisabled: {
    opacity: 0.55,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '800',
  },
  linkTouch: {
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  errorBanner: {
    borderRadius: 12,
    padding: 12,
  },
  errorText: {
    fontSize: 12.5,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 18,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  countrySheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 24,
    maxHeight: '68%',
  },
  dragHandle: {
    width: 40,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
    marginBottom: 14,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 12,
  },
  countryList: {
    maxHeight: 340,
  },
  countryOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 13,
    paddingHorizontal: 12,
    borderRadius: 14,
  },
  countryOptionFlag: {
    fontSize: 22,
  },
  countryOptionName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
  },
  countryOptionDial: {
    fontSize: 14,
    fontWeight: '800',
  },
});

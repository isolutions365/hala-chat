import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import type { MobileAuthService } from '../auth/authService';

interface RestorePinScreenProps {
  uid: string;
  isRtl: boolean;
  mode: 'restore_required' | 'pin_gate' | 'key_mismatch';
  twoFactorEnabled?: boolean;
  authService: MobileAuthService;
  onToggleRtl: () => void;
  onUnlocked: () => void;
  onLogout: () => void;
}

type Step = 'pin' | 'no_pin_notice' | 'forgot_code' | 'no_recovery_options' | 'fresh_confirm';

function isMissingPinOrBackupError(err: unknown): boolean {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    code.includes('not-found') ||
    /pin not set|backup not found|backup was not found|no encrypted key backup/i.test(msg)
  );
}

function isMissingRecoveryError(err: unknown): boolean {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    code.includes('failed-precondition') ||
    /recovery email not set|recovery email service|not configured/i.test(msg)
  );
}

/**
 * Matches the original Capacitor APK dark obsidian-teal E2EE Vault (RestoreChatsScreen):
 * Deep #03070A canvas, glowing emerald shield emblem, glass vault card, and 6 discrete
 * rounded PIN digit cells backed by native hardware PBKDF2 decryption.
 */
export function RestorePinScreen({
  uid,
  isRtl,
  mode,
  twoFactorEnabled = true,
  authService,
  onToggleRtl,
  onUnlocked,
  onLogout,
}: RestorePinScreenProps): React.JSX.Element {
  const [step, setStep] = useState<Step>(twoFactorEnabled ? 'pin' : 'no_pin_notice');
  const [pin, setPin] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPin, setNewPin] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [statusLabel, setStatusLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const pinInputRef = useRef<TextInput | null>(null);

  const handleUnlock = async (overridePin?: string) => {
    const cleanPin = (overridePin ?? pin).trim();
    if (cleanPin.length !== 6 || loading) {
      if (cleanPin.length !== 6) {
        setErrorMsg(isRtl ? 'أدخل رمزاً مكوناً من 6 أرقام.' : 'Please enter your 6-digit PIN.');
      }
      return;
    }
    setErrorMsg('');
    setLoading(true);
    setStatusLabel(isRtl ? 'جارٍ التحقق من الرمز...' : 'Verifying PIN...');
    try {
      const result = await Promise.race([
        authService.verifyPinAndRestoreKeys(uid, cleanPin, (stage) => {
          if (stage === 'verifying') {
            setStatusLabel(isRtl ? 'جارٍ التحقق من الرمز...' : 'Verifying PIN...');
          } else if (stage === 'downloading') {
            setStatusLabel(isRtl ? 'جارٍ جلب النسخة الاحتياطية...' : 'Fetching encrypted backup...');
          } else {
            setStatusLabel(isRtl ? 'جارٍ فك تشفير المفاتيح...' : 'Unlocking encrypted vault...');
          }
        }),
        new Promise<never>((_, reject) =>
          setTimeout(
            () =>
              reject(
                new Error(
                  isRtl
                    ? 'استغرق التحقق وقتاً طويلاً. حاول مرة أخرى أو اختر البدء من جديد.'
                    : 'Verification timed out. Please retry or choose Start Fresh.'
                )
              ),
            20000
          )
        ),
      ]);

      if (!result.restored && mode === 'restore_required') {
        setErrorMsg(
          isRtl
            ? 'تعذر فك تشفير النسخة الاحتياطية بهذا الرمز. تأكد من الرمز أو ابدأ من جديد.'
            : 'Could not unlock your encrypted backup with this PIN. Check your PIN or start fresh.'
        );
        return;
      }
      onUnlocked();
    } catch (err: unknown) {
      if (isMissingPinOrBackupError(err)) {
        setPin('');
        setErrorMsg(
          isRtl
            ? 'لا يوجد رمز PIN أو نسخة مفاتيح محفوظة لهذا الحساب بعد. يمكنك المتابعة بمفاتيح جديدة الآن.'
            : 'No 2FA PIN or key backup is configured on this account yet. You can continue with fresh keys right now.'
        );
        setStep('no_pin_notice');
        return;
      }
      const raw = err instanceof Error ? err.message : '';
      const clean = raw
        .replace(/^\[[a-z0-9_-]+\/[a-z0-9_-]+\]\s*/i, '')
        .replace(/\b(firebase|firestore|sqlite|sql)\b[:\s-]*/gi, '')
        .trim();
      setErrorMsg(
        clean ||
          (isRtl ? 'فشل التحقق من الرمز.' : 'PIN verification failed.')
      );
    } finally {
      setLoading(false);
      setStatusLabel('');
    }
  };

  const handleStartForgot = async () => {
    setErrorMsg('');
    setLoading(true);
    try {
      const res = await authService.startPinReset();
      setMaskedEmail(res.email || '');
      setStep('forgot_code');
    } catch (err: unknown) {
      if (isMissingRecoveryError(err)) {
        setStep('no_recovery_options');
        return;
      }
      const raw = err instanceof Error ? err.message : '';
      const clean = raw
        .replace(/^\[[a-z0-9_-]+\/[a-z0-9_-]+\]\s*/i, '')
        .replace(/\b(firebase|firestore|sqlite|sql)\b[:\s-]*/gi, '')
        .trim();
      setErrorMsg(
        clean ||
          (isRtl
            ? 'لم يتم تعيين بريد استرداد لهذا الحساب.'
            : 'No recovery email is configured for this account.')
      );
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmReset = async () => {
    setErrorMsg('');
    setLoading(true);
    try {
      await authService.resetPinWithCode(resetCode, newPin);
      await authService.startFreshIdentityKeys(uid);
      await authService.createAndUploadKeyBackup(uid, newPin).catch(() => {});
      onUnlocked();
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : '';
      const clean = raw
        .replace(/^\[[a-z0-9_-]+\/[a-z0-9_-]+\]\s*/i, '')
        .replace(/\b(firebase|firestore|sqlite|sql)\b[:\s-]*/gi, '')
        .trim();
      setErrorMsg(clean || (isRtl ? 'تعذر إعادة تعيين الرمز.' : 'Could not reset PIN.'));
    } finally {
      setLoading(false);
    }
  };

  const handleStartFresh = async () => {
    setErrorMsg('');
    setLoading(true);
    setStatusLabel(isRtl ? 'جارٍ إنشاء مفاتيح جديدة...' : 'Setting up fresh security keys...');
    try {
      await authService.startFreshIdentityKeys(uid);
      await authService.disableTwoStepPin(uid).catch(() => {});
      onUnlocked();
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : '';
      const clean = raw
        .replace(/^\[[a-z0-9_-]+\/[a-z0-9_-]+\]\s*/i, '')
        .replace(/\b(firebase|firestore|sqlite|sql)\b[:\s-]*/gi, '')
        .trim();
      setErrorMsg(clean || (isRtl ? 'تعذر إنشاء المفاتيح الجديدة.' : 'Could not initialize new keys.'));
    } finally {
      setLoading(false);
      setStatusLabel('');
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <StatusBar barStyle="light-content" backgroundColor="#03070A" />

      {/* Top Bar */}
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <View style={styles.shieldBox}>
            <Text style={styles.shieldEmoji}>🛡️</Text>
          </View>
          <View>
            <Text style={styles.brandTitle}>Hala Secure</Text>
            <Text style={styles.brandSub}>{isRtl ? 'تشفير خاص وآمن' : 'Private Encryption'}</Text>
          </View>
        </View>

        <View style={styles.headerActions}>
          <TouchableOpacity style={styles.headerPill} onPress={onToggleRtl} activeOpacity={0.8}>
            <Text style={styles.headerPillText}>{isRtl ? '🌐 EN' : '🌐 عربي'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerPill} onPress={onLogout} activeOpacity={0.8}>
            <Text style={styles.signOutText}>{isRtl ? 'خروج' : 'Sign Out'}</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollBody}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Center Emblem */}
        <View style={styles.heroCenter}>
          <View style={styles.emblemGlow}>
            <View style={styles.emblemBox}>
              <Text style={styles.emblemIcon}>
                {step === 'forgot_code'
                  ? '✉️'
                  : step === 'fresh_confirm'
                    ? '⚠️'
                    : '🔐'}
              </Text>
            </View>
          </View>

          <Text style={styles.heroTitle}>
            {step === 'pin'
              ? mode === 'key_mismatch'
                ? isRtl
                  ? 'تعارض مفتاح التشفير'
                  : 'Security Key Mismatch'
                : isRtl
                  ? 'استعادة المحادثات'
                  : 'Restore Your Chats'
              : step === 'no_pin_notice'
                ? isRtl
                  ? 'إعداد التشفير للجهاز الجديد'
                  : 'New Device Encryption'
                : step === 'forgot_code'
                  ? isRtl
                    ? 'رمز التحقق الأمني'
                    : 'Reset Security PIN'
                  : step === 'no_recovery_options'
                    ? isRtl
                      ? 'لا يوجد بريد استرداد'
                      : 'No Recovery Email Linked'
                    : isRtl
                      ? 'البدء من جديد؟'
                      : 'Start Fresh?'}
          </Text>

          <Text style={styles.heroSubtitle}>
            {step === 'pin'
              ? isRtl
                ? 'أدخل رمز PIN السحابي المكون من 6 أرقام لفك تشفير محادثاتك فوراً.'
                : 'Enter your 6-digit cloud PIN to unlock your encrypted chats immediately.'
              : step === 'no_pin_notice'
                ? isRtl
                  ? 'لا توجد نسخة PIN مفعلة لهذا الحساب. يمكنك المتابعة بمفاتيح تشفير جديدة الآن وتعيين رمز PIN لاحقاً من الإعدادات.'
                  : 'No 2FA PIN backup is active on this account. Continue with fresh encryption keys now, and create a PIN anytime in Settings.'
                : step === 'forgot_code'
                  ? isRtl
                    ? `تم إرسال رمز التحقق إلى ${maskedEmail || 'بريد الاسترداد'}.`
                    : `A 6-digit verification code was sent to ${maskedEmail || 'your recovery email'}.`
                  : step === 'no_recovery_options'
                    ? isRtl
                      ? 'لم يتم ربط بريد استرداد لهذا الحساب. يمكنك المتابعة بإنشاء مفاتيح جديدة ثم تعيين رمز PIN وبريد استرداد من الإعدادات.'
                      : 'No recovery email is linked to this account yet. You can continue immediately with fresh security keys and set a new PIN in Settings.'
                    : isRtl
                      ? 'سيتم إنشاء مفاتيح تشفير جديدة للدخول فوراً. قد تبقى الرسائل القديمة مشفرة.'
                      : 'Fresh encryption keys will be generated so you can enter immediately. Older messages remain encrypted.'}
          </Text>
        </View>

        {/* Glass Vault Card */}
        <View style={styles.vaultCard}>
          {step === 'pin' && (
            <>
              <View style={styles.pinLabelRow}>
                <Text style={styles.pinLabel}>
                  {isRtl ? 'رمز الحماية السحابي' : 'Cloud Security PIN'}
                </Text>
                <Text style={styles.pinCounter}>{pin.length}/6</Text>
              </View>

              {/* 6 Discrete PIN Boxes matching Capacitor RestoreChatsScreen */}
              <TouchableOpacity
                activeOpacity={1}
                style={styles.pinBoxesWrap}
                onPress={() => pinInputRef.current?.focus()}
              >
                <TextInput
                  ref={pinInputRef}
                  value={pin}
                  onChangeText={(val) => {
                    const digits = val.replace(/\D/g, '').slice(0, 6);
                    setPin(digits);
                    setErrorMsg('');
                    if (digits.length === 6 && !loading) {
                      setTimeout(() => {
                        void handleUnlock(digits);
                      }, 40);
                    }
                  }}
                  style={styles.hiddenPinInput}
                  keyboardType="number-pad"
                  maxLength={6}
                  editable={!loading}
                  autoFocus
                  caretHidden
                  returnKeyType="done"
                  onSubmitEditing={() => void handleUnlock()}
                />
                <View style={styles.pinGrid}>
                  {[0, 1, 2, 3, 4, 5].map((idx) => {
                    const isFilled = idx < pin.length;
                    const isActive = idx === pin.length;
                    return (
                      <View
                        key={idx}
                        style={[
                          styles.pinCell,
                          isFilled && styles.pinCellFilled,
                          isActive && !loading && styles.pinCellActive,
                        ]}
                      >
                        <Text style={[styles.pinDotText, isFilled && styles.pinDotTextFilled]}>
                          {isFilled ? '•' : ''}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </TouchableOpacity>

              {Boolean(errorMsg) && (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{errorMsg}</Text>
                </View>
              )}

              <TouchableOpacity
                style={[
                  styles.unlockBtn,
                  (loading || pin.length !== 6) && styles.unlockBtnDisabled,
                ]}
                onPress={() => void handleUnlock()}
                disabled={loading || pin.length !== 6}
                activeOpacity={0.85}
              >
                {loading ? (
                  <View style={styles.loadingRow}>
                    <ActivityIndicator color="#FFFFFF" size="small" />
                    <Text style={styles.unlockBtnText}>
                      {statusLabel || (isRtl ? 'جارٍ فك التشفير...' : 'Unlocking Vault...')}
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.unlockBtnText}>
                    {isRtl ? 'فك تشفير المحادثات  ←' : 'Unlock Vault  →'}
                  </Text>
                )}
              </TouchableOpacity>

              <View style={styles.cardDivider} />

              <View style={styles.linksRow}>
                <TouchableOpacity
                  style={styles.textActionBtn}
                  onPress={() => void handleStartForgot()}
                  disabled={loading}
                >
                  <Text style={styles.tealLinkText}>
                    {isRtl ? 'نسيت رمز الأمان؟' : 'Forgot PIN?'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.textActionBtn}
                  onPress={() => {
                    setErrorMsg('');
                    setStep('fresh_confirm');
                  }}
                  disabled={loading}
                >
                  <Text style={styles.goldLinkText}>
                    {isRtl ? 'البدء بمفاتيح جديدة' : 'Start Fresh'}
                  </Text>
                </TouchableOpacity>
              </View>
            </>
          )}

          {step === 'no_pin_notice' && (
            <>
              {Boolean(errorMsg) && (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{errorMsg}</Text>
                </View>
              )}
              <TouchableOpacity
                style={[styles.unlockBtn, loading && styles.unlockBtnDisabled]}
                onPress={() => void handleStartFresh()}
                disabled={loading}
                activeOpacity={0.85}
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.unlockBtnText}>
                    {isRtl ? 'متابعة بمفاتيح جديدة' : 'Continue with Fresh Keys'}
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.secondaryDarkBtn}
                onPress={() => {
                  setErrorMsg('');
                  setStep('pin');
                }}
                disabled={loading}
              >
                <Text style={styles.secondaryDarkBtnText}>
                  {isRtl ? 'لدي رمز PIN مكون من 6 أرقام' : 'I have a 6-digit PIN'}
                </Text>
              </TouchableOpacity>
            </>
          )}

          {step === 'forgot_code' && (
            <>
              <TextInput
                value={resetCode}
                onChangeText={(v) => setResetCode(v.replace(/\D/g, '').slice(0, 6))}
                style={styles.darkField}
                keyboardType="number-pad"
                maxLength={6}
                placeholder={isRtl ? 'رمز البريد (6 أرقام)' : 'Email Code (6 digits)'}
                placeholderTextColor="#64748B"
              />
              <TextInput
                value={newPin}
                onChangeText={(v) => setNewPin(v.replace(/\D/g, '').slice(0, 6))}
                style={styles.darkField}
                keyboardType="number-pad"
                secureTextEntry
                maxLength={6}
                placeholder={isRtl ? 'رمز PIN الجديد (6 أرقام)' : 'New 6-digit PIN'}
                placeholderTextColor="#64748B"
              />
              {Boolean(errorMsg) && (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{errorMsg}</Text>
                </View>
              )}
              <TouchableOpacity
                style={[styles.unlockBtn, loading && styles.unlockBtnDisabled]}
                onPress={() => void handleConfirmReset()}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.unlockBtnText}>
                    {isRtl ? 'تأكيد وإكمال الدخول' : 'Confirm Reset & Continue'}
                  </Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondaryDarkBtn} onPress={() => setStep('pin')}>
                <Text style={styles.secondaryDarkBtnText}>{isRtl ? 'رجوع' : 'Back'}</Text>
              </TouchableOpacity>
            </>
          )}

          {step === 'fresh_confirm' && (
            <>
              {Boolean(errorMsg) && (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{errorMsg}</Text>
                </View>
              )}
              <TouchableOpacity
                style={[styles.dangerBtn, loading && styles.unlockBtnDisabled]}
                onPress={() => void handleStartFresh()}
                disabled={loading}
                activeOpacity={0.85}
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.unlockBtnText}>
                    {isRtl ? 'نعم، ابدأ من جديد الآن' : 'Yes, Start Fresh Now'}
                  </Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.secondaryDarkBtn}
                onPress={() => setStep('pin')}
                disabled={loading}
              >
                <Text style={styles.secondaryDarkBtnText}>{isRtl ? 'إلغاء' : 'Cancel'}</Text>
              </TouchableOpacity>
            </>
          )}

          {step === 'no_recovery_options' && (
            <>
              <TouchableOpacity
                style={[styles.unlockBtn, loading && styles.unlockBtnDisabled]}
                onPress={() => void handleStartFresh()}
                disabled={loading}
                activeOpacity={0.85}
              >
                {loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.unlockBtnText}>
                    {isRtl ? 'البدء بمفاتيح جديدة ودخول' : 'Start Fresh & Enter App'}
                  </Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.secondaryDarkBtn}
                onPress={() => {
                  setErrorMsg('');
                  setStep('pin');
                }}
                disabled={loading}
              >
                <Text style={styles.secondaryDarkBtnText}>
                  {isRtl ? 'العودة لإدخال الرمز' : 'Back to PIN Entry'}
                </Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#03070A',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 10,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  shieldBox: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: '#087F75',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(45,212,191,0.35)',
  },
  shieldEmoji: {
    fontSize: 18,
  },
  brandTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  brandSub: {
    color: 'rgba(94,234,212,0.7)',
    fontSize: 10.5,
    fontWeight: '600',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerPill: {
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerPillText: {
    color: '#5EEAD4',
    fontSize: 12,
    fontWeight: '700',
  },
  signOutText: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '700',
  },
  scrollBody: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingVertical: 18,
    justifyContent: 'center',
  },
  heroCenter: {
    alignItems: 'center',
    marginBottom: 24,
  },
  emblemGlow: {
    padding: 8,
    borderRadius: 32,
    backgroundColor: 'rgba(8,127,117,0.22)',
    marginBottom: 16,
  },
  emblemBox: {
    width: 82,
    height: 82,
    borderRadius: 24,
    backgroundColor: '#0A1E22',
    borderWidth: 1.5,
    borderColor: 'rgba(45,212,191,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemIcon: {
    fontSize: 34,
  },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 25,
    fontWeight: '900',
    textAlign: 'center',
    marginBottom: 8,
  },
  heroSubtitle: {
    color: 'rgba(204,251,241,0.68)',
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 310,
  },
  vaultCard: {
    backgroundColor: 'rgba(15,23,42,0.84)',
    borderRadius: 28,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(20,184,166,0.25)',
    gap: 14,
  },
  pinLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 2,
  },
  pinLabel: {
    color: '#5EEAD4',
    fontSize: 12,
    fontWeight: '700',
  },
  pinCounter: {
    color: '#2DD4BF',
    fontSize: 12,
    fontWeight: '800',
  },
  pinBoxesWrap: {
    position: 'relative',
  },
  hiddenPinInput: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.02,
    zIndex: 10,
  },
  pinGrid: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#040B11',
    borderRadius: 18,
    padding: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(20,184,166,0.28)',
  },
  pinCell: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinCellActive: {
    borderColor: '#2DD4BF',
  },
  pinCellFilled: {
    backgroundColor: '#087F75',
    borderColor: '#5EEAD4',
  },
  pinDotText: {
    color: '#475569',
    fontSize: 24,
    fontWeight: '900',
  },
  pinDotTextFilled: {
    color: '#FFFFFF',
  },
  darkField: {
    backgroundColor: '#040B11',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#1E293B',
    paddingHorizontal: 14,
    paddingVertical: 14,
    color: '#FFFFFF',
    fontSize: 18,
    textAlign: 'center',
    letterSpacing: 4,
  },
  errorBox: {
    backgroundColor: 'rgba(225,29,72,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.35)',
    borderRadius: 14,
    padding: 12,
  },
  errorText: {
    color: '#FDA4AF',
    fontSize: 12.5,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 18,
  },
  unlockBtn: {
    height: 54,
    borderRadius: 16,
    backgroundColor: '#087F75',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unlockBtnDisabled: {
    opacity: 0.45,
  },
  dangerBtn: {
    height: 54,
    borderRadius: 16,
    backgroundColor: '#E11D48',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  unlockBtnText: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '800',
  },
  secondaryDarkBtn: {
    height: 48,
    borderRadius: 14,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryDarkBtnText: {
    color: '#E2E8F0',
    fontSize: 14,
    fontWeight: '700',
  },
  cardDivider: {
    height: 1,
    backgroundColor: '#1E293B',
    marginTop: 2,
  },
  linksRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  textActionBtn: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  tealLinkText: {
    color: '#5EEAD4',
    fontSize: 13,
    fontWeight: '700',
  },
  goldLinkText: {
    color: '#F5C451',
    fontSize: 13,
    fontWeight: '700',
  },
});

import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import type { MobileContactItem } from '../firebase/rnFirebaseAdapters';
import type { LocalChatRow } from '../storage/sqliteRepo';
import { useHalaTheme } from '../theme/halaTheme';
import {
  encodeQrMatrix,
  generateMobileContactQrPayload,
  parseMobileContactQrPayload,
} from '../utils/qrContact';

interface QrMatrixViewProps {
  value: string;
  sizePx?: number;
}

export function QrMatrixView({ value, sizePx = 220 }: QrMatrixViewProps): React.JSX.Element {
  const matrix = useMemo(() => encodeQrMatrix(value), [value]);
  const count = matrix.length;
  const quiet = 12;
  const cellSize = Math.floor((sizePx - quiet * 2) / count);
  const innerSize = cellSize * count;

  return (
    <View
      style={[
        styles.qrOuterCard,
        {
          width: innerSize + quiet * 2,
          height: innerSize + quiet * 2,
          padding: quiet,
        },
      ]}
    >
      <View style={{ width: innerSize, height: innerSize }}>
        {matrix.map((row, rIdx) => (
          <View key={`r_${rIdx}`} style={styles.qrRow}>
            {row.map((dark, cIdx) => (
              <View
                key={`c_${cIdx}`}
                style={{
                  width: cellSize,
                  height: cellSize,
                  backgroundColor: dark ? '#041A15' : '#FFFFFF',
                }}
              />
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

interface MyQrModalProps {
  visible: boolean;
  isRtl: boolean;
  uid: string;
  senderName: string;
  userPhone?: string;
  onClose: () => void;
  onOpenScanner: () => void;
}

export function MyQrModal({
  visible,
  isRtl,
  uid,
  senderName,
  userPhone = '',
  onClose,
  onOpenScanner,
}: MyQrModalProps): React.JSX.Element {
  const { palette } = useHalaTheme();
  const [copiedNotice, setCopiedNotice] = useState(false);

  const qrPayload = useMemo(
    () =>
      generateMobileContactQrPayload({
        id: uid,
        name: senderName || 'Hala User',
        phone: userPhone,
      }),
    [uid, senderName, userPhone]
  );

  const handleShare = () => {
    void Share.share({
      message: isRtl
        ? `امسح رمز هلا الخاص بي أو أضفني عبر المعرف: ${uid}`
        : `Add me on Hala Chat! My Hala ID: ${uid}`,
    }).catch(() => {});
  };

  const handleCopyId = () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const clip = require('@react-native-clipboard/clipboard');
      clip?.default?.setString?.(uid);
      clip?.setString?.(uid);
    } catch {}
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 2000);
  };

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <TouchableOpacity
        style={[styles.backdrop, { backgroundColor: palette.overlayBg }]}
        activeOpacity={1}
        onPress={onClose}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={[
            styles.cardSheet,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
          onPress={() => {}}
        >
          <View style={[styles.header, { borderBottomColor: palette.borderSubtle }]}>
            <Text style={[styles.title, { color: palette.inkPrimary }]}>
              {isRtl ? 'رمز QR الخاص بي' : 'My Hala QR Code'}
            </Text>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Text style={[styles.closeText, { color: palette.inkSecondary }]}>✕</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.qrCenterStage}>
            <View style={[styles.qrEmeraldFrame, { backgroundColor: '#066355' }]}>
              <Text style={styles.qrUserBadgeName} numberOfLines={1}>
                {senderName || 'Hala User'}
              </Text>
              {Boolean(userPhone) && (
                <Text style={styles.qrUserBadgeSub}>{userPhone}</Text>
              )}
              <QrMatrixView value={qrPayload} sizePx={220} />
              <Text style={styles.qrScanHint}>
                {isRtl
                  ? 'امسح الرمز لإضافة جهة الاتصال فوراً'
                  : 'Scan this code with Hala to connect'}
              </Text>
            </View>

            <View
              style={[
                styles.idBox,
                { backgroundColor: palette.inputBg, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.idBoxLabel, { color: palette.inkSecondary }]}>Hala ID</Text>
              <Text style={[styles.idBoxValue, { color: palette.inkPrimary }]} selectable numberOfLines={1}>
                {uid}
              </Text>
            </View>
          </View>

          <View style={styles.actionsRow}>
            <TouchableOpacity
              style={[styles.secondaryBtn, { backgroundColor: palette.inputBg, borderColor: palette.border }]}
              onPress={handleCopyId}
            >
              <Text style={[styles.secondaryBtnText, { color: palette.inkPrimary }]}>
                {copiedNotice
                  ? isRtl
                    ? '✓ تم النسخ'
                    : '✓ Copied ID'
                  : isRtl
                    ? 'نسخ المعرف'
                    : 'Copy ID'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: palette.primary }]}
              onPress={handleShare}
            >
              <Text style={styles.primaryBtnText}>
                {isRtl ? 'مشاركة الرمز' : 'Share QR'}
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[
              styles.scanSwitchBtn,
              { backgroundColor: palette.primarySoft, borderColor: palette.primary },
            ]}
            onPress={() => {
              onClose();
              onOpenScanner();
            }}
          >
            <Text style={[styles.scanSwitchText, { color: palette.primaryTintText }]}>
              📷 {isRtl ? 'مسح رمز QR لشخص آخر' : "Scan Someone's QR Code"}
            </Text>
          </TouchableOpacity>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

interface QrScannerModalProps {
  visible: boolean;
  isRtl: boolean;
  selfUid: string;
  senderName: string;
  onClose: () => void;
  onLookupById: (halaId: string) => Promise<MobileContactItem | null>;
  onSaveContact: (
    uid: string,
    input: { id?: string; name: string; phone?: string }
  ) => Promise<MobileContactItem>;
  onCreateDirectChat: (
    uid: string,
    selfName: string,
    contact: MobileContactItem
  ) => Promise<LocalChatRow>;
  onOpenChatRow: (chat: LocalChatRow) => void;
}

export function QrScannerModal({
  visible,
  isRtl,
  selfUid,
  senderName,
  onClose,
  onLookupById,
  onSaveContact,
  onCreateDirectChat,
  onOpenChatRow,
}: QrScannerModalProps): React.JSX.Element {
  const { palette } = useHalaTheme();

  const [manualInput, setManualInput] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [savingChat, setSavingChat] = useState(false);
  const [scannedError, setScannedError] = useState<string | null>(null);
  const [matchedContact, setMatchedContact] = useState<MobileContactItem | null>(null);
  const [scanLocked, setScanLocked] = useState(false);

  const cameraMod = useMemo(() => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require('expo-camera') as {
        CameraView?: React.ComponentType<any>;
        useCameraPermissions?: () => [{ granted?: boolean } | null, () => Promise<{ granted?: boolean }>];
      };
    } catch {
      return null;
    }
  }, []);

  const CameraViewComp = cameraMod?.CameraView ?? null;
  const permHookResult = cameraMod?.useCameraPermissions?.();
  const permission = permHookResult?.[0] ?? null;
  const requestPermission = permHookResult?.[1];

  useEffect(() => {
    if (!visible) {
      setManualInput('');
      setScannedError(null);
      setMatchedContact(null);
      setScanLocked(false);
      setLookingUp(false);
      setSavingChat(false);
      return;
    }
    if (permission && !permission.granted && requestPermission) {
      void requestPermission().catch(() => {});
    }
  }, [visible, permission, requestPermission]);

  const handleResolveScannedText = async (rawData: string) => {
    if (lookingUp || scanLocked) return;
    const parsed = parseMobileContactQrPayload(rawData);
    if (!parsed) {
      setScannedError(
        isRtl ? 'رمز QR غير صالح لجهة اتصال هلا.' : 'This QR code is not a valid Hala contact.'
      );
      return;
    }
    if (parsed.id && parsed.id === selfUid) {
      setScannedError(
        isRtl ? 'هذا هو رمز QR الخاص بك أنت.' : 'This is your own Hala QR code.'
      );
      return;
    }

    setScanLocked(true);
    setLookingUp(true);
    setScannedError(null);
    try {
      const lookupKey = parsed.id || parsed.phone || '';
      const serverUser = lookupKey ? await onLookupById(lookupKey) : null;
      if (serverUser && serverUser.id === selfUid) {
        setScannedError(isRtl ? 'هذا حسابك الحالي.' : 'This QR belongs to your own account.');
        setScanLocked(false);
        return;
      }

      if (serverUser) {
        setMatchedContact(serverUser);
      } else {
        setMatchedContact({
          id: parsed.id || `contact_${Date.now()}`,
          name: parsed.name || parsed.phone || 'Hala Contact',
          phone: parsed.phone || '',
          avatar_url: parsed.avatarUrl ?? null,
          status: parsed.status || '',
          registered: Boolean(parsed.id),
        });
      }
    } catch (err) {
      setScannedError(err instanceof Error ? err.message : 'Unable to resolve QR contact.');
      setScanLocked(false);
    } finally {
      setLookingUp(false);
    }
  };

  const handleSaveAndChat = async () => {
    if (!matchedContact || savingChat) return;
    setSavingChat(true);
    setScannedError(null);
    try {
      const saved = await onSaveContact(selfUid, {
        id: matchedContact.id.startsWith('contact_') ? undefined : matchedContact.id,
        name: matchedContact.name,
        phone: matchedContact.phone,
      });
      if (saved.registered !== false) {
        const chatRow = await onCreateDirectChat(selfUid, senderName, saved);
        onClose();
        onOpenChatRow(chatRow);
      } else {
        onClose();
      }
    } catch (err) {
      setScannedError(err instanceof Error ? err.message : 'Could not save contact');
    } finally {
      setSavingChat(false);
    }
  };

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
            styles.scannerSheet,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
          onPress={() => {}}
        >
          <View style={[styles.header, { borderBottomColor: palette.borderSubtle }]}>
            <Text style={[styles.title, { color: palette.inkPrimary }]}>
              {isRtl ? 'مسح رمز QR' : 'Scan Hala QR Code'}
            </Text>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <Text style={[styles.closeText, { color: palette.inkSecondary }]}>✕</Text>
            </TouchableOpacity>
          </View>

          {matchedContact ? (
            <View
              style={[
                styles.matchedCard,
                { backgroundColor: palette.surfaceTinted, borderColor: palette.primary },
              ]}
            >
              <View style={[styles.matchedAvatar, { backgroundColor: palette.primary }]}>
                <Text style={styles.matchedAvatarText}>
                  {(matchedContact.name || 'H').slice(0, 1).toUpperCase()}
                </Text>
              </View>
              <Text style={[styles.matchedName, { color: palette.inkPrimary }]}>
                {matchedContact.name}
              </Text>
              {Boolean(matchedContact.phone) && (
                <Text style={[styles.matchedPhone, { color: palette.inkSecondary }]}>
                  {matchedContact.phone}
                </Text>
              )}
              <Text style={[styles.matchedBadge, { color: palette.primaryTintText }]}>
                {matchedContact.registered !== false
                  ? isRtl
                    ? '✓ حساب هلا موثق'
                    : '✓ Verified on Hala'
                  : isRtl
                    ? 'جهة اتصال جديدة'
                    : 'New Contact'}
              </Text>

              {Boolean(scannedError) && (
                <Text style={[styles.errInline, { color: palette.danger }]}>{scannedError}</Text>
              )}

              <TouchableOpacity
                style={[styles.fullCta, { backgroundColor: palette.primary }]}
                onPress={() => void handleSaveAndChat()}
                disabled={savingChat}
              >
                {savingChat ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>
                    {matchedContact.registered !== false
                      ? isRtl
                        ? 'حفظ وبدء المحادثة الآن'
                        : 'Save Contact & Message Now'
                      : isRtl
                        ? 'حفظ جهة الاتصال'
                        : 'Save Contact'}
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.secondaryFullBtn,
                  { backgroundColor: palette.inputBg, borderColor: palette.border },
                ]}
                onPress={() => {
                  setMatchedContact(null);
                  setScanLocked(false);
                  setScannedError(null);
                }}
              >
                <Text style={[styles.secondaryBtnText, { color: palette.inkPrimary }]}>
                  {isRtl ? 'مسح رمز آخر' : 'Scan Another QR'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.scannerBody}>
              <View style={styles.cameraContainer}>
                {CameraViewComp && permission?.granted ? (
                  <CameraViewComp
                    style={StyleSheet.absoluteFillObject}
                    facing="back"
                    barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                    onBarcodeScanned={({ data }: { data?: string }) => {
                      if (data && !scanLocked) {
                        void handleResolveScannedText(data);
                      }
                    }}
                  />
                ) : (
                  <View style={styles.cameraFallback}>
                    <Text style={styles.camFallbackIcon}>📷</Text>
                    <Text style={styles.camFallbackText}>
                      {isRtl
                        ? 'اسمح بالوصول للكاميرا لمسح رمز QR فوراً'
                        : 'Allow camera access to scan a Hala QR code'}
                    </Text>
                    {requestPermission && (
                      <TouchableOpacity
                        style={[styles.permBtn, { backgroundColor: palette.primary }]}
                        onPress={() => void requestPermission()}
                      >
                        <Text style={styles.primaryBtnText}>
                          {isRtl ? 'تفعيل الكاميرا' : 'Enable Camera'}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
                <View pointerEvents="none" style={styles.reticleBox} />
              </View>

              {lookingUp && (
                <View style={styles.lookupRow}>
                  <ActivityIndicator size="small" color={palette.primary} />
                  <Text style={[styles.lookupText, { color: palette.inkSecondary }]}>
                    {isRtl ? 'جارٍ البحث عن جهة الاتصال...' : 'Looking up Hala contact...'}
                  </Text>
                </View>
              )}

              {Boolean(scannedError) && (
                <View style={[styles.errBanner, { backgroundColor: palette.dangerSoft }]}>
                  <Text style={[styles.errInline, { color: palette.danger }]}>{scannedError}</Text>
                </View>
              )}

              {/* Quick manual ID / scanned text lookup */}
              <Text style={[styles.manualLabel, { color: palette.inkSecondary }]}>
                {isRtl ? 'أو أدخل معرف هلا / نص QR يدوياً:' : 'Or enter Hala ID / QR payload:'}
              </Text>
              <View style={styles.manualRow}>
                <TextInput
                  style={[
                    styles.manualInput,
                    {
                      backgroundColor: palette.inputBg,
                      borderColor: palette.border,
                      color: palette.inkPrimary,
                    },
                  ]}
                  value={manualInput}
                  onChangeText={setManualInput}
                  placeholder={isRtl ? 'معرف هلا أو رقم الجوال...' : 'Hala ID or phone...'}
                  placeholderTextColor={palette.inkMuted}
                />
                <TouchableOpacity
                  style={[styles.manualFindBtn, { backgroundColor: palette.primary }]}
                  onPress={() => {
                    setScanLocked(false);
                    void handleResolveScannedText(manualInput);
                  }}
                  disabled={!manualInput.trim() || lookingUp}
                >
                  <Text style={styles.primaryBtnText}>{isRtl ? 'بحث' : 'Find'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: 18,
  },
  cardSheet: {
    borderRadius: 26,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 20,
    gap: 14,
  },
  scannerSheet: {
    borderRadius: 26,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 22,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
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
  qrCenterStage: {
    alignItems: 'center',
    gap: 12,
  },
  qrEmeraldFrame: {
    borderRadius: 22,
    padding: 18,
    alignItems: 'center',
    gap: 8,
    width: '100%',
  },
  qrUserBadgeName: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '900',
  },
  qrUserBadgeSub: {
    color: '#F5C451',
    fontSize: 12.5,
    fontWeight: '700',
  },
  qrOuterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  qrRow: {
    flexDirection: 'row',
  },
  qrScanHint: {
    color: '#CCFBF1',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
  },
  idBox: {
    width: '100%',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  idBoxLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  idBoxValue: {
    flex: 1,
    textAlign: 'right',
    fontSize: 12.5,
    fontWeight: '800',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  primaryBtn: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  secondaryBtn: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  scanSwitchBtn: {
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanSwitchText: {
    fontSize: 14,
    fontWeight: '800',
  },
  scannerBody: {
    gap: 10,
  },
  cameraContainer: {
    height: 250,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#041A15',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  cameraFallback: {
    padding: 20,
    alignItems: 'center',
    gap: 10,
  },
  camFallbackIcon: {
    fontSize: 34,
  },
  camFallbackText: {
    color: '#E2E8F0',
    fontSize: 13,
    textAlign: 'center',
  },
  permBtn: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
  },
  reticleBox: {
    width: 170,
    height: 170,
    borderWidth: 3,
    borderColor: '#2DD4BF',
    borderRadius: 20,
  },
  lookupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  lookupText: {
    fontSize: 13,
    fontWeight: '600',
  },
  errBanner: {
    borderRadius: 12,
    padding: 10,
  },
  errInline: {
    fontSize: 12.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  manualLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  manualRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  manualInput: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13.5,
  },
  manualFindBtn: {
    height: 44,
    borderRadius: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  matchedCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    alignItems: 'center',
    gap: 8,
  },
  matchedAvatar: {
    width: 60,
    height: 60,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  matchedAvatarText: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '900',
  },
  matchedName: {
    fontSize: 18,
    fontWeight: '800',
  },
  matchedPhone: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  matchedBadge: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  fullCta: {
    width: '100%',
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  secondaryFullBtn: {
    width: '100%',
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

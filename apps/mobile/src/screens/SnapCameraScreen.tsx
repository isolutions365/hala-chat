import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { base64ToBytes, bytesToBase64, resolveCryptoProvider } from '../crypto/e2eeProtocol';
import type { LocalChatRow } from '../storage/sqliteRepo';
import type {
  ChatContextInfo,
  MobileChatMessagingService,
} from '../messaging/chatMessagingService';
import type { ResumableMediaService } from '../media/resumableMediaService';
import type { SnapFilterId } from '../messaging/snapEnvelope';
import {
  checkAllPermissions,
  requestSinglePermission,
} from '../features/permissionService';

interface SnapCameraScreenProps {
  uid: string;
  senderName: string;
  isRtl: boolean;
  chat: LocalChatRow;
  chatContext: ChatContextInfo;
  messagingService: MobileChatMessagingService;
  mediaService: ResumableMediaService;
  onCancel: () => void;
  onSnapSent: () => void;
}

interface HalaLensPreset {
  id: SnapFilterId;
  labelEn: string;
  labelAr: string;
  swatch: string;
  overlayColor: string;
  borderGlow: string;
}

const HALA_LENSES: readonly HalaLensPreset[] = [
  {
    id: 'normal',
    labelEn: 'Pure',
    labelAr: 'نقي',
    swatch: '#E2E8F0',
    overlayColor: 'transparent',
    borderGlow: 'rgba(255,255,255,0.22)',
  },
  {
    id: 'riyadh_gold',
    labelEn: 'AlUla Gold',
    labelAr: 'ذهبي العلا',
    swatch: '#F5C451',
    overlayColor: 'rgba(245, 196, 81, 0.14)',
    borderGlow: 'rgba(245, 196, 81, 0.55)',
  },
  {
    id: 'emerald_glow',
    labelEn: 'Emerald Noor',
    labelAr: 'نور الزمرد',
    swatch: '#10B981',
    overlayColor: 'rgba(8, 127, 117, 0.18)',
    borderGlow: 'rgba(45, 212, 191, 0.55)',
  },
  {
    id: 'jeddah_sunset',
    labelEn: 'Jeddah Dusk',
    labelAr: 'غروب جدة',
    swatch: '#F43F5E',
    overlayColor: 'rgba(225, 29, 72, 0.14)',
    borderGlow: 'rgba(251, 113, 133, 0.52)',
  },
  {
    id: 'desert_noir',
    labelEn: 'Desert Noir',
    labelAr: 'ليل الصحراء',
    swatch: '#475569',
    overlayColor: 'rgba(15, 23, 42, 0.30)',
    borderGlow: 'rgba(148, 163, 184, 0.45)',
  },
];

type GlimpseMode = 'view_once' | 'timer_10s' | 'keep';

async function generatePreviewSessionAesKey(): Promise<CryptoKey> {
  const cryptoApi = resolveCryptoProvider();
  return cryptoApi.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

export function SnapCameraScreen({
  uid,
  senderName,
  isRtl,
  chat,
  chatContext,
  messagingService,
  mediaService,
  onCancel,
  onSnapSent,
}: SnapCameraScreenProps): React.JSX.Element {
  const cameraRef = useRef<any>(null);
  const [selectedLens, setSelectedLens] = useState<SnapFilterId>('riyadh_gold');
  const [glimpseMode, setGlimpseMode] = useState<GlimpseMode>('view_once');
  const [caption, setCaption] = useState('');
  const [facing, setFacing] = useState<'front' | 'back'>('back');
  const [flashMode, setFlashMode] = useState<'off' | 'on'>('off');
  const [cameraGranted, setCameraGranted] = useState<boolean | null>(null);
  const [uploadingPct, setUploadingPct] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cameraMod = useMemo(() => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require('expo-camera') as {
        CameraView?: React.ComponentType<any>;
      };
    } catch {
      return null;
    }
  }, []);

  const CameraViewComp = cameraMod?.CameraView;

  const ensureCameraPermission = useCallback(async () => {
    const status = await checkAllPermissions();
    if (status.camera) {
      setCameraGranted(true);
      return;
    }
    const granted = await requestSinglePermission('camera');
    setCameraGranted(granted);
  }, []);

  useEffect(() => {
    void ensureCameraPermission();
  }, [ensureCameraPermission]);

  const handleCaptureAndSend = useCallback(async () => {
    if (uploadingPct !== null) return;
    setErrorMsg(null);
    setUploadingPct(0);

    try {
      let localUri = `glimpse://capture_${Date.now()}.jpg`;
      let rawBytes: Uint8Array;

      if (cameraRef.current?.takePictureAsync && cameraGranted) {
        const photo = await cameraRef.current.takePictureAsync({
          quality: 0.78,
          base64: true,
        });
        if (photo?.uri) {
          localUri = String(photo.uri);
        }
        if (photo?.base64) {
          rawBytes = base64ToBytes(String(photo.base64));
        } else if (photo?.uri) {
          const resp = await fetch(String(photo.uri));
          rawBytes = new Uint8Array(await resp.arrayBuffer());
        } else {
          throw new Error('Camera capture returned empty payload.');
        }
      } else {
        throw new Error(
          isRtl
            ? 'يرجى منح إذن الكاميرا أولاً لالتقاط لمحة مشفرة.'
            : 'Please grant Camera permission first to capture an encrypted Glimpse.'
        );
      }

      let aesKey = await messagingService.resolveChatAesKey(uid, chatContext);
      if (!aesKey) {
        if (uid === 'preview_user' || chatContext.type === 'channel') {
          aesKey = await generatePreviewSessionAesKey();
        } else {
          throw new Error(
            isRtl
              ? 'جاري تجهيز حماية المحادثة، يرجى المحاولة بعد لحظة.'
              : 'Chat encryption is still setting up. Please try again in a moment.'
          );
        }
      }

      const messageId = `snap_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const uploaded = await mediaService.uploadEncryptedMedia({
        uid,
        messageId,
        localUri,
        rawBytes,
        aesKey,
        onProgress: (pct) => setUploadingPct(pct),
      });

      const viewOnce = glimpseMode === 'view_once';
      const ttlSec =
        glimpseMode === 'view_once' ? 10 : glimpseMode === 'timer_10s' ? 10 : 0;

      await messagingService.sendEncryptedSnap({
        uid,
        senderName,
        ctx: chatContext,
        mediaType: 'image',
        downloadUrl: uploaded.downloadUrl,
        mediaIvB64: uploaded.mediaIvB64 || bytesToBase64(new Uint8Array(12)),
        viewOnce,
        ttlSec,
        filter: selectedLens,
        captionText: caption.trim(),
        messageId,
      });

      onSnapSent();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send encrypted Glimpse.');
      setUploadingPct(null);
    }
  }, [
    uploadingPct,
    cameraGranted,
    isRtl,
    messagingService,
    uid,
    chatContext,
    mediaService,
    glimpseMode,
    senderName,
    selectedLens,
    caption,
    onSnapSent,
  ]);

  const activeLens =
    HALA_LENSES.find((f) => f.id === selectedLens) ?? HALA_LENSES[0];

  return (
    <View style={styles.container}>
      {/* Full-bleed Hala Lens Viewfinder */}
      <View style={[styles.viewfinderWrap, { borderColor: activeLens.borderGlow }]}>
        {CameraViewComp && cameraGranted ? (
          <View style={styles.cameraLayer}>
            <CameraViewComp
              ref={cameraRef}
              style={styles.cameraView}
              facing={facing}
              flash={flashMode}
            />
            {activeLens.overlayColor !== 'transparent' && (
              <View
                pointerEvents="none"
                style={[styles.liveFilterTint, { backgroundColor: activeLens.overlayColor }]}
              />
            )}
          </View>
        ) : cameraGranted === false ? (
          <View style={styles.permCard}>
            <View style={styles.permIconCircle}>
              <Text style={styles.permIcon}>📷</Text>
            </View>
            <Text style={styles.permTitle}>
              {isRtl ? 'استوديو لمحة هلا يحتاج الكاميرا' : 'Hala Glimpse Studio Needs Camera'}
            </Text>
            <Text style={styles.permSub}>
              {isRtl
                ? 'اسمح بالوصول للكاميرا لالتقاط صور ولمحات مشفرة بفلاتر هلا الحصرية.'
                : 'Allow camera access to capture encrypted Glimpse moments with exclusive Hala lenses.'}
            </Text>
            <TouchableOpacity
              style={styles.permAllowBtn}
              onPress={() => void ensureCameraPermission()}
              activeOpacity={0.88}
            >
              <Text style={styles.permAllowText}>
                {isRtl ? 'السماح بالكاميرا الآن' : 'Enable Camera Now'}
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.permCard}>
            <ActivityIndicator size="large" color="#F5C451" />
            <Text style={styles.permSub}>
              {isRtl ? 'جاري تجهيز عدسة هلا...' : 'Preparing Hala Lens...'}
            </Text>
          </View>
        )}

        {/* Top Floating Glass Controls */}
        <View style={styles.topOverlay}>
          <TouchableOpacity style={styles.glassBtn} onPress={onCancel} activeOpacity={0.8}>
            <Text style={styles.glassBtnText}>✕</Text>
          </TouchableOpacity>

          <View style={styles.recipientPill}>
            <Text style={styles.recipientGlyph}>✦</Text>
            <Text style={styles.recipientText} numberOfLines={1}>
              {isRtl ? `لمحة إلى ${chat.title}` : `Glimpse · ${chat.title}`}
            </Text>
          </View>

          <View style={styles.topRightGroup}>
            <TouchableOpacity
              style={[styles.glassBtn, flashMode === 'on' && styles.glassBtnGold]}
              onPress={() => setFlashMode((f) => (f === 'off' ? 'on' : 'off'))}
              activeOpacity={0.8}
            >
              <Text style={styles.glassBtnText}>{flashMode === 'on' ? '⚡' : '⚡'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.glassBtn}
              onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))}
              activeOpacity={0.8}
            >
              <Text style={styles.glassBtnText}>🔄</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Active Lens Floating Watermark */}
        <View style={styles.lensWatermark} pointerEvents="none">
          <View style={[styles.lensDot, { backgroundColor: activeLens.swatch }]} />
          <Text style={styles.lensWatermarkText}>
            {isRtl ? activeLens.labelAr : activeLens.labelEn}
          </Text>
        </View>
      </View>

      {/* Bottom Hala Studio Deck */}
      <View style={styles.studioDeck}>
        {/* Hala Signature Ephemeral Mode Selector */}
        <View style={styles.modeTrack}>
          {(
            [
              { id: 'view_once', icon: '✦', en: 'Glimpse 1x', ar: 'لمحة مرة واحدة' },
              { id: 'timer_10s', icon: '⏳', en: '10s Echo', ar: 'صدى ١٠ث' },
              { id: 'keep', icon: '❖', en: 'Keep Vault', ar: 'حفظ مشفر' },
            ] as const
          ).map((modeItem) => {
            const active = glimpseMode === modeItem.id;
            return (
              <TouchableOpacity
                key={modeItem.id}
                style={[styles.modePill, active && styles.modePillActive]}
                onPress={() => setGlimpseMode(modeItem.id)}
                activeOpacity={0.85}
              >
                <Text style={[styles.modeText, active && styles.modeTextActive]}>
                  {modeItem.icon} {isRtl ? modeItem.ar : modeItem.en}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Swipeable Arabian Lens Strip */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.lensStrip}
        >
          {HALA_LENSES.map((lens) => {
            const active = lens.id === selectedLens;
            return (
              <TouchableOpacity
                key={lens.id}
                style={[styles.lensChip, active && styles.lensChipActive]}
                onPress={() => setSelectedLens(lens.id)}
                activeOpacity={0.85}
              >
                <View style={[styles.lensSwatch, { backgroundColor: lens.swatch }]} />
                <Text style={[styles.lensChipText, active && styles.lensChipTextActive]}>
                  {isRtl ? lens.labelAr : lens.labelEn}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Floating Caption + Concentric Emerald-Gold Shutter */}
        <View style={styles.captureRow}>
          <TextInput
            style={[styles.captionInput, isRtl && styles.captionInputRtl]}
            value={caption}
            onChangeText={setCaption}
            placeholder={isRtl ? 'أضف كلمة على اللمحة...' : 'Add a caption to your Glimpse...'}
            placeholderTextColor="#7C949E"
            maxLength={240}
          />

          <TouchableOpacity
            style={[
              styles.shutterOuter,
              uploadingPct !== null && styles.shutterOuterBusy,
            ]}
            onPress={() => void handleCaptureAndSend()}
            disabled={uploadingPct !== null || !cameraGranted}
            activeOpacity={0.85}
          >
            <View style={styles.shutterInner}>
              {uploadingPct !== null ? (
                <Text style={styles.shutterPctText}>{uploadingPct}%</Text>
              ) : (
                <Text style={styles.shutterGlyph}>✦</Text>
              )}
            </View>
          </TouchableOpacity>
        </View>

        {errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#040B0F',
  },
  viewfinderWrap: {
    flex: 1,
    marginHorizontal: 10,
    marginTop: 8,
    borderRadius: 28,
    overflow: 'hidden',
    borderWidth: 1.5,
    backgroundColor: '#0A171D',
    position: 'relative',
  },
  cameraLayer: {
    flex: 1,
  },
  cameraView: {
    flex: 1,
  },
  liveFilterTint: {
    ...StyleSheet.absoluteFillObject,
  },
  topOverlay: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  glassBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(4, 15, 20, 0.58)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  glassBtnGold: {
    backgroundColor: 'rgba(245, 196, 81, 0.28)',
    borderColor: '#F5C451',
  },
  glassBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  recipientPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(4, 15, 20, 0.62)',
    borderWidth: 1,
    borderColor: 'rgba(245, 196, 81, 0.35)',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  recipientGlyph: {
    color: '#F5C451',
    fontSize: 12,
    fontWeight: '800',
  },
  recipientText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '800',
    flexShrink: 1,
  },
  topRightGroup: {
    flexDirection: 'row',
    gap: 6,
  },
  lensWatermark: {
    position: 'absolute',
    bottom: 14,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(4, 15, 20, 0.62)',
    borderRadius: 14,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  lensDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  lensWatermarkText: {
    color: '#E2E8F0',
    fontSize: 11.5,
    fontWeight: '700',
  },
  permCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 10,
  },
  permIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 24,
    backgroundColor: 'rgba(8, 127, 117, 0.24)',
    borderWidth: 1,
    borderColor: 'rgba(45, 212, 191, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  permIcon: {
    fontSize: 32,
  },
  permTitle: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  permSub: {
    color: '#94A3B8',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
  },
  permAllowBtn: {
    marginTop: 8,
    backgroundColor: '#087F75',
    borderRadius: 16,
    paddingHorizontal: 22,
    paddingVertical: 13,
  },
  permAllowText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  studioDeck: {
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 14,
    gap: 10,
  },
  modeTrack: {
    flexDirection: 'row',
    backgroundColor: '#0C1A21',
    borderRadius: 16,
    padding: 4,
    gap: 4,
    borderWidth: 1,
    borderColor: '#162C37',
  },
  modePill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 12,
    alignItems: 'center',
  },
  modePillActive: {
    backgroundColor: '#087F75',
  },
  modeText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '700',
  },
  modeTextActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  lensStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  lensChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: '#0C1A21',
    borderWidth: 1,
    borderColor: '#1A313D',
  },
  lensChipActive: {
    borderColor: '#F5C451',
    backgroundColor: 'rgba(245, 196, 81, 0.14)',
  },
  lensSwatch: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  lensChipText: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '700',
  },
  lensChipTextActive: {
    color: '#F5C451',
  },
  captureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  captionInput: {
    flex: 1,
    height: 50,
    backgroundColor: '#0D1D25',
    borderRadius: 25,
    borderWidth: 1,
    borderColor: '#1B333F',
    paddingHorizontal: 16,
    color: '#F8FAFC',
    fontSize: 14,
  },
  captionInputRtl: {
    textAlign: 'right',
  },
  shutterOuter: {
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 3,
    borderColor: '#F5C451',
    backgroundColor: 'rgba(8, 127, 117, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterOuterBusy: {
    borderColor: '#2DD4BF',
  },
  shutterInner: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#087F75',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterGlyph: {
    color: '#F5C451',
    fontSize: 22,
    fontWeight: '800',
  },
  shutterPctText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  errorText: {
    color: '#FDA4AF',
    fontSize: 12,
    textAlign: 'center',
    fontWeight: '600',
  },
});

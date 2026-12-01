import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  checkAllPermissions,
  requestSinglePermission,
} from '../features/permissionService';
import type {
  SpotlightReelItem,
  SuperAppSocialService,
} from '../social/superAppSocialService';
import {
  HALA_REEL_FILTERS,
  LiveFilterSurface,
  ReelFilterOverlay,
  getHalaFilterById,
  type HalaFilterId,
} from './ReelFilterOverlay';

interface ReelStudioModalProps {
  visible: boolean;
  uid: string;
  senderName: string;
  isRtl: boolean;
  socialService: SuperAppSocialService;
  onClose: () => void;
  onPublished: (reel: SpotlightReelItem) => void;
}

const QUICK_TAGS = ['#هلا', '#السعودية', '#لحظة', '#سفر', '#إبداع', '#HalaStage'];
const DURATIONS = [15, 30, 60] as const;

export function ReelStudioModal({
  visible,
  uid,
  senderName,
  isRtl,
  socialService,
  onClose,
  onPublished,
}: ReelStudioModalProps): React.JSX.Element {
  const cameraRef = useRef<any>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [flash, setFlash] = useState<'off' | 'on'>('off');
  const [maxDurationSec, setMaxDurationSec] = useState<15 | 30 | 60>(30);
  const [filterId, setFilterId] = useState<HalaFilterId>('hala_emerald');
  const [filterIntensity, setFilterIntensity] = useState<number>(0.78);
  const [showFilterOverlay, setShowFilterOverlay] = useState<boolean>(true);
  const [comparingOriginal, setComparingOriginal] = useState<boolean>(false);
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordedUri, setRecordedUri] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [hasCameraPerm, setHasCameraPerm] = useState<boolean | null>(null);

  const CameraModule = useMemo(() => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require('expo-camera') as { CameraView?: React.ComponentType<any> };
    } catch {
      return null;
    }
  }, []);

  const VideoComp = useMemo(() => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('react-native-video');
      return (mod?.default || mod) as React.ComponentType<any>;
    } catch {
      return null;
    }
  }, []);

  const CameraViewComp = CameraModule?.CameraView ?? null;
  const activeFilter = useMemo(() => getHalaFilterById(filterId), [filterId]);

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const resetStudio = useCallback(() => {
    stopTimer();
    setRecording(false);
    setElapsedSec(0);
    setRecordedUri(null);
    setCaption('');
    setPublishing(false);
    setUploadPct(0);
    setErrorMsg('');
    setComparingOriginal(false);
    setShowFilterOverlay(true);
  }, [stopTimer]);

  useEffect(() => {
    if (!visible) {
      resetStudio();
      return;
    }
    let active = true;
    void (async () => {
      const perms = await checkAllPermissions();
      if (!active) return;
      if (perms.camera && perms.microphone) {
        setHasCameraPerm(true);
        return;
      }
      const camOk = perms.camera ? true : await requestSinglePermission('camera');
      const micOk = perms.microphone ? true : await requestSinglePermission('microphone');
      if (active) setHasCameraPerm(Boolean(camOk && micOk));
    })();
    return () => {
      active = false;
      stopTimer();
    };
  }, [visible, resetStudio, stopTimer]);

  const stepFilter = useCallback((delta: number) => {
    setFilterId((prev) => {
      const idx = HALA_REEL_FILTERS.findIndex((f) => f.id === prev);
      const safeIdx = idx < 0 ? 0 : idx;
      const nextIdx = (safeIdx + delta + HALA_REEL_FILTERS.length) % HALA_REEL_FILTERS.length;
      return HALA_REEL_FILTERS[nextIdx].id;
    });
  }, []);

  // Instagram-style swipe left/right directly across the live viewport to switch lenses
  const stageSwipeResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dx) > 26 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4,
        onPanResponderRelease: (_, gesture) => {
          if (Math.abs(gesture.dx) < 36) return;
          const swipeNext = isRtl ? gesture.dx > 0 : gesture.dx < 0;
          stepFilter(swipeNext ? 1 : -1);
        },
      }),
    [isRtl, stepFilter]
  );

  const cycleDuration = useCallback(() => {
    if (recording) return;
    setMaxDurationSec((prev) => {
      const idx = DURATIONS.indexOf(prev);
      return DURATIONS[(idx + 1) % DURATIONS.length];
    });
  }, [recording]);

  const handleToggleRecord = useCallback(async () => {
    setErrorMsg('');
    if (recording) {
      try {
        cameraRef.current?.stopRecording?.();
      } catch {}
      stopTimer();
      setRecording(false);
      return;
    }

    if (!cameraRef.current?.recordAsync) {
      setErrorMsg(
        isRtl
          ? 'الكاميرا غير جاهزة للتسجيل حالياً.'
          : 'Camera recorder is not ready on this device.'
      );
      return;
    }

    setRecording(true);
    setElapsedSec(0);
    const startedAt = Date.now();
    timerRef.current = setInterval(() => {
      const sec = Math.floor((Date.now() - startedAt) / 1000);
      setElapsedSec(sec);
      if (sec >= maxDurationSec) {
        try {
          cameraRef.current?.stopRecording?.();
        } catch {}
      }
    }, 250);

    try {
      const video = await cameraRef.current.recordAsync({ maxDuration: maxDurationSec });
      stopTimer();
      setRecording(false);
      if (video?.uri) {
        setRecordedUri(String(video.uri));
      }
    } catch {
      stopTimer();
      setRecording(false);
      setErrorMsg(
        isRtl ? 'تعذر إكمال تسجيل الفيديو. حاول مرة أخرى.' : 'Could not record video. Please try again.'
      );
    }
  }, [recording, maxDurationSec, stopTimer, isRtl]);

  const handlePublish = useCallback(async () => {
    if (!recordedUri || publishing) return;
    setErrorMsg('');
    setPublishing(true);
    setUploadPct(8);
    try {
      const created = await socialService.publishReel({
        authorId: uid,
        authorName: senderName,
        localVideoUri: recordedUri,
        caption: caption.trim() || (isRtl ? 'مقطع جديد على أضواء هلا' : 'New moment on Hala Stage'),
        onProgress: (pct) => setUploadPct(pct),
      });
      onPublished(created);
      resetStudio();
      onClose();
    } catch {
      setErrorMsg(
        isRtl
          ? 'تعذر نشر المقطع. تأكد من الاتصال وحاول مجدداً.'
          : 'Could not publish Reel. Check connection and retry.'
      );
    } finally {
      setPublishing(false);
    }
  }, [
    recordedUri,
    publishing,
    socialService,
    uid,
    senderName,
    caption,
    isRtl,
    onPublished,
    resetStudio,
    onClose,
  ]);

  const progressRatio = Math.min(1, elapsedSec / maxDurationSec);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.root}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Top Studio Bar */}
        <View style={styles.topBar}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => {
              if (recordedUri) {
                setRecordedUri(null);
                setElapsedSec(0);
              } else {
                onClose();
              }
            }}
            activeOpacity={0.8}
          >
            <Text style={styles.iconBtnText}>{recordedUri ? (isRtl ? '→' : '←') : '✕'}</Text>
          </TouchableOpacity>

          <View style={styles.studioTitleWrap}>
            <Text style={styles.studioTitle}>
              {recordedUri
                ? isRtl
                  ? 'نشر على أضواء هلا'
                  : 'Publish to Hala Stage'
                : isRtl
                  ? 'استوديو أضواء هلا'
                  : 'Hala Stage Studio'}
            </Text>
            {recording ? (
              <Text style={styles.recTimerText}>
                ● 0:{String(elapsedSec).padStart(2, '0')} / 0:{String(maxDurationSec).padStart(2, '0')}
              </Text>
            ) : (
              <Text style={styles.studioSubtitle}>
                {isRtl ? activeFilter.labelAr : activeFilter.labelEn}
                {activeFilter.id !== 'original' ? ` · ${Math.round(filterIntensity * 100)}%` : ''}
              </Text>
            )}
          </View>

          <TouchableOpacity
            style={[styles.iconBtn, showFilterOverlay && styles.iconBtnAccent]}
            onPress={() => setShowFilterOverlay((v) => !v)}
            activeOpacity={0.8}
          >
            <Text style={[styles.iconBtnText, showFilterOverlay && styles.iconBtnTextAccent]}>
              ✦
            </Text>
          </TouchableOpacity>
        </View>

        {/* Live Recording Progress Track */}
        {recording && (
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${Math.round(progressRatio * 100)}%` }]} />
          </View>
        )}

        {/* Full-Bleed Cinema Viewport: Preview OR Live Camera + Real-Time Filter Overlay */}
        <View style={styles.stageWrap} {...stageSwipeResponder.panHandlers}>
          {recordedUri ? (
            <>
              {VideoComp ? (
                <VideoComp
                  source={{ uri: recordedUri }}
                  style={StyleSheet.absoluteFillObject}
                  resizeMode="cover"
                  repeat
                />
              ) : (
                <View style={styles.centerFallback}>
                  <Text style={styles.fallbackIcon}>🎬</Text>
                  <Text style={styles.fallbackText}>
                    {isRtl ? 'المقطع جاهز للنشر' : 'Reel ready to publish'}
                  </Text>
                </View>
              )}
              <LiveFilterSurface
                filter={activeFilter}
                intensity={filterIntensity}
                bypass={comparingOriginal}
              />
            </>
          ) : hasCameraPerm === false ? (
            <View style={styles.centerFallback}>
              <Text style={styles.fallbackIcon}>📷</Text>
              <Text style={styles.fallbackTitle}>
                {isRtl ? 'إذن الكاميرا والميكروفون مطلوب' : 'Camera & Microphone Required'}
              </Text>
              <Text style={styles.fallbackText}>
                {isRtl
                  ? 'اسمح بالوصول للكاميرا والصوت لتصوير مقاطع ريلز مباشرة.'
                  : 'Grant camera and microphone access to record Reels directly.'}
              </Text>
              <TouchableOpacity
                style={styles.permBtn}
                onPress={async () => {
                  const camOk = await requestSinglePermission('camera');
                  const micOk = await requestSinglePermission('microphone');
                  setHasCameraPerm(Boolean(camOk && micOk));
                }}
              >
                <Text style={styles.permBtnText}>
                  {isRtl ? 'تفعيل الكاميرا الآن' : 'Enable Camera Now'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : CameraViewComp ? (
            <>
              <CameraViewComp
                ref={cameraRef}
                style={StyleSheet.absoluteFillObject}
                facing={facing}
                mode="video"
                flash={flash}
              />
              <LiveFilterSurface
                filter={activeFilter}
                intensity={filterIntensity}
                bypass={comparingOriginal}
              />
            </>
          ) : (
            <View style={styles.centerFallback}>
              <Text style={styles.fallbackIcon}>🎬</Text>
              <Text style={styles.fallbackText}>
                {isRtl ? 'جاري تجهيز الكاميرا...' : 'Preparing camera...'}
              </Text>
            </View>
          )}

          {/* Instagram-Style Vertical Floating Side Rail */}
          {!recording && (
            <View style={[styles.sideRail, isRtl ? styles.sideRailLeft : styles.sideRailRight]}>
              {!recordedUri && (
                <>
                  <TouchableOpacity
                    style={styles.railBtn}
                    onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.railGlyph}>🔄</Text>
                    <Text style={styles.railLabel}>{isRtl ? 'تبديل' : 'Flip'}</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.railBtn, flash === 'on' && styles.railBtnActive]}
                    onPress={() => setFlash((f) => (f === 'off' ? 'on' : 'off'))}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.railGlyph}>⚡</Text>
                    <Text style={[styles.railLabel, flash === 'on' && styles.railLabelActive]}>
                      {flash === 'on' ? (isRtl ? 'مفعّل' : 'On') : isRtl ? 'فلاش' : 'Flash'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.railBtn}
                    onPress={cycleDuration}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.railDurationGlyph}>{maxDurationSec}s</Text>
                    <Text style={styles.railLabel}>{isRtl ? 'المدة' : 'Length'}</Text>
                  </TouchableOpacity>
                </>
              )}

              <TouchableOpacity
                style={[styles.railBtn, showFilterOverlay && styles.railBtnActive]}
                onPress={() => setShowFilterOverlay((v) => !v)}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.railSparkleGlyph,
                    showFilterOverlay && styles.railLabelActive,
                  ]}
                >
                  ✦
                </Text>
                <Text style={[styles.railLabel, showFilterOverlay && styles.railLabelActive]}>
                  {isRtl ? 'فلاتر' : 'Filters'}
                </Text>
              </TouchableOpacity>

              {activeFilter.id !== 'original' && (
                <TouchableOpacity
                  style={styles.railBtn}
                  onPress={() => setFilterId('original')}
                  activeOpacity={0.8}
                >
                  <Text style={styles.railDurationGlyph}>↺</Text>
                  <Text style={styles.railLabel}>{isRtl ? 'إعادة' : 'Reset'}</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Instagram-Aesthetic Floating Real-Time Filter Selection Overlay */}
          {(hasCameraPerm !== false || Boolean(recordedUri)) && (
            <ReelFilterOverlay
              visible={showFilterOverlay}
              activeFilterId={filterId}
              intensity={filterIntensity}
              isRtl={isRtl}
              recording={recording}
              onSelectFilter={setFilterId}
              onChangeIntensity={setFilterIntensity}
              onCompareStart={() => setComparingOriginal(true)}
              onCompareEnd={() => setComparingOriginal(false)}
              comparing={comparingOriginal}
              onTriggerCenterAction={!recordedUri ? () => void handleToggleRecord() : undefined}
            />
          )}

          {errorMsg ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}
        </View>

        {/* Bottom Dock: Publish Panel OR Shutter Bar */}
        {recordedUri ? (
          <View style={styles.publishDock}>
            <TextInput
              style={[styles.captionInput, { textAlign: isRtl ? 'right' : 'left' }]}
              value={caption}
              onChangeText={setCaption}
              placeholder={isRtl ? 'اكتب وصفاً جذاباً للمقطع...' : 'Write a caption for your Reel...'}
              placeholderTextColor="#94A3B8"
              multiline
              maxLength={400}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.tagRow}
            >
              {QUICK_TAGS.map((tag) => (
                <TouchableOpacity
                  key={tag}
                  style={styles.tagBtn}
                  onPress={() =>
                    setCaption((prev) => (prev.includes(tag) ? prev : `${prev} ${tag}`.trim()))
                  }
                >
                  <Text style={styles.tagText}>{tag}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <TouchableOpacity
              style={[styles.publishBtn, publishing && { opacity: 0.7 }]}
              onPress={() => void handlePublish()}
              disabled={publishing}
              activeOpacity={0.85}
            >
              {publishing ? (
                <View style={styles.publishingRow}>
                  <ActivityIndicator size="small" color="#04241F" />
                  <Text style={styles.publishBtnText}>
                    {isRtl ? `جارٍ النشر ${uploadPct}%...` : `Publishing ${uploadPct}%...`}
                  </Text>
                </View>
              ) : (
                <Text style={styles.publishBtnText}>
                  {isRtl ? 'نشر المقطع الآن ✦' : 'Publish Reel Now ✦'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.recordDock}>
            {/* Concentric Emerald-Gold Record Button */}
            <View style={styles.shutterWrap}>
              <TouchableOpacity
                style={[styles.shutterOuter, recording && styles.shutterOuterRecording]}
                onPress={() => void handleToggleRecord()}
                activeOpacity={0.85}
              >
                <View style={[styles.shutterInner, recording && styles.shutterInnerStop]} />
              </TouchableOpacity>
              <Text style={styles.shutterHint}>
                {recording
                  ? isRtl
                    ? 'اضغط للإيقاف'
                    : 'Tap to stop'
                  : isRtl
                    ? 'اضغط للتسجيل · اسحب للتبديل بين الفلاتر'
                    : 'Tap to record · Swipe to switch filters'}
              </Text>
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#040B0E',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: Platform.OS === 'android' ? 14 : 50,
    paddingBottom: 8,
    backgroundColor: '#040B0E',
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnAccent: {
    backgroundColor: 'rgba(8, 127, 117, 0.42)',
    borderWidth: 1,
    borderColor: '#F5C451',
  },
  iconBtnText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  iconBtnTextAccent: {
    color: '#F5C451',
  },
  studioTitleWrap: {
    alignItems: 'center',
  },
  studioTitle: {
    color: '#F8FAFC',
    fontSize: 15.5,
    fontWeight: '800',
  },
  studioSubtitle: {
    color: '#F5C451',
    fontSize: 11.5,
    fontWeight: '700',
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  recTimerText: {
    color: '#F43F5E',
    fontSize: 12,
    fontWeight: '800',
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 4,
    backgroundColor: 'rgba(255,255,255,0.14)',
    width: '100%',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#F5C451',
  },
  stageWrap: {
    flex: 1,
    marginHorizontal: 10,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#0A171D',
  },
  sideRail: {
    position: 'absolute',
    top: 16,
    zIndex: 10,
    gap: 10,
    alignItems: 'center',
  },
  sideRailRight: {
    right: 10,
  },
  sideRailLeft: {
    left: 10,
  },
  railBtn: {
    width: 48,
    paddingVertical: 7,
    borderRadius: 14,
    backgroundColor: 'rgba(4, 11, 14, 0.56)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  railBtnActive: {
    backgroundColor: 'rgba(8, 127, 117, 0.58)',
    borderColor: '#F5C451',
  },
  railGlyph: {
    fontSize: 17,
    color: '#FFFFFF',
  },
  railSparkleGlyph: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  railDurationGlyph: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#F5C451',
    fontVariant: ['tabular-nums'],
  },
  railLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#E2E8F0',
  },
  railLabelActive: {
    color: '#F5C451',
  },
  centerFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 10,
  },
  fallbackIcon: {
    fontSize: 44,
  },
  fallbackTitle: {
    color: '#F8FAFC',
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center',
  },
  fallbackText: {
    color: '#94A3B8',
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 20,
  },
  permBtn: {
    marginTop: 8,
    backgroundColor: '#087F75',
    paddingHorizontal: 22,
    paddingVertical: 13,
    borderRadius: 14,
  },
  permBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  errorBanner: {
    position: 'absolute',
    top: 14,
    left: 14,
    right: 68,
    backgroundColor: 'rgba(185, 28, 28, 0.92)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    zIndex: 20,
  },
  errorText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  recordDock: {
    paddingTop: 10,
    paddingBottom: 22,
    paddingHorizontal: 14,
    backgroundColor: '#040B0E',
  },
  shutterWrap: {
    alignItems: 'center',
    gap: 6,
  },
  shutterOuter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 4,
    borderColor: '#F5C451',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterOuterRecording: {
    borderColor: '#F43F5E',
  },
  shutterInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#087F75',
  },
  shutterInnerStop: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#F43F5E',
  },
  shutterHint: {
    color: '#94A3B8',
    fontSize: 11.5,
    fontWeight: '600',
  },
  publishDock: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 22,
    gap: 10,
    backgroundColor: '#040B0E',
  },
  captionInput: {
    backgroundColor: '#0E1F27',
    borderColor: '#1D3744',
    borderWidth: 1,
    borderRadius: 16,
    color: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14.5,
    minHeight: 54,
    maxHeight: 104,
  },
  tagRow: {
    gap: 8,
  },
  tagBtn: {
    backgroundColor: 'rgba(20, 184, 166, 0.16)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  tagText: {
    color: '#5EEAD4',
    fontSize: 12.5,
    fontWeight: '700',
  },
  publishBtn: {
    backgroundColor: '#F5C451',
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  publishingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  publishBtnText: {
    color: '#04241F',
    fontSize: 15,
    fontWeight: '800',
  },
});

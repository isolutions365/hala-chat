import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import type { LocalChatRow, LocalMessageRow } from '../storage/sqliteRepo';
import {
  tryParseRichPayload,
  type ChatContextInfo,
  type DecodedRichPayload,
  type MobileChatMessagingService,
  type PollDataPayload,
} from '../messaging/chatMessagingService';
import { MAX_CHAT_MEDIA_BYTES, type ResumableMediaService } from '../media/resumableMediaService';
import { base64ToBytes, resolveCryptoProvider } from '../crypto/e2eeProtocol';
import { attachScreenshotWatcher } from '../features/screenshotWatcher';
import { PRAYER_CITY_PRESETS, type CityLocationPreset } from '../features/prayerService';
import {
  checkAllPermissions,
  fetchCurrentDeviceLocation,
  requestSinglePermission,
} from '../features/permissionService';
import {
  getAndroidSystemInsets,
  openDecryptedDeviceFile,
  pickDeviceFile,
  pickDeviceImage,
} from '../features/deviceMediaPicker';
import { formatHalaDigits, getTypographyTokens, useHalaTheme } from '../theme/halaTheme';
import {
  HalaAttachIcon,
  HalaLensIcon,
  HalaMicIcon,
  HalaPinIcon,
  HalaSearchIcon,
  HalaVideoCallIcon,
  HalaVoiceCallIcon,
} from '../components/HalaIcons';

interface ConversationScreenProps {
  uid: string;
  senderName: string;
  isRtl: boolean;
  chat: LocalChatRow;
  chatContext: ChatContextInfo;
  messagingService: MobileChatMessagingService;
  mediaService?: ResumableMediaService;
  onBack: () => void;
  onStartCall?: (type: 'voice' | 'video') => void;
}

const QUICK_REACTIONS = ['❤️', '😂', '🔥', '👍', '🤲', '😮'] as const;

function formatMessageTime(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return '';
  const d = new Date(epochMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function getDateKey(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return '';
  const d = new Date(epochMs);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatDateHeader(epochMs: number, isRtl: boolean): string {
  const d = new Date(epochMs);
  const now = new Date();
  const todayKey = getDateKey(now.getTime());
  const yestKey = getDateKey(now.getTime() - 86400000);
  const targetKey = getDateKey(epochMs);
  if (targetKey === todayKey) return isRtl ? 'اليوم' : 'Today';
  if (targetKey === yestKey) return isRtl ? 'أمس' : 'Yesterday';
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

function formatDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '0:05';
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function parseReactionsFromRow(
  item: LocalMessageRow,
  rich: DecodedRichPayload | null
): Record<string, string> {
  if (rich?.reactionsBy && Object.keys(rich.reactionsBy).length > 0) {
    return rich.reactionsBy;
  }
  if (item.blurhash && item.blurhash.startsWith('{')) {
    try {
      const obj = JSON.parse(item.blurhash) as Record<string, string>;
      if (obj && typeof obj === 'object') return obj;
    } catch {}
  }
  return {};
}

function extractReplyParts(text: string): { quote: string | null; body: string } {
  if (!text.startsWith('↩ ')) {
    return { quote: null, body: text };
  }
  const newlineIdx = text.indexOf('\n');
  if (newlineIdx === -1) {
    return { quote: null, body: text };
  }
  const quote = text.slice(2, newlineIdx).trim();
  const body = text.slice(newlineIdx + 1).trim();
  if (!quote || !body) {
    return { quote: null, body: text };
  }
  return { quote, body };
}

function buildReplyPreviewText(item: LocalMessageRow, isRtl: boolean): string {
  const rich = tryParseRichPayload(item.plaintext_cache);
  if (item.type === 'text') {
    const raw =
      item.plaintext_cache && !item.plaintext_cache.startsWith('e2ee:v1:')
        ? item.plaintext_cache
        : !item.ciphertext.startsWith('e2ee:v1:')
          ? item.ciphertext
          : '';
    const { body } = extractReplyParts(raw);
    return body.slice(0, 80) || (isRtl ? 'رسالة' : 'Message');
  }
  if (item.type === 'image') return rich?.caption ? `📷 ${rich.caption}` : isRtl ? '📷 صورة' : '📷 Photo';
  if (item.type === 'file') return `📄 ${rich?.fileName || (isRtl ? 'ملف' : 'File')}`;
  if (item.type === 'voice') return isRtl ? '🎤 رسالة صوتية' : '🎤 Voice message';
  if (item.type === 'location') {
    if (item.plaintext_cache) {
      try {
        const loc = JSON.parse(item.plaintext_cache) as { locationName?: string };
        return `📍 ${loc.locationName || 'Location'}`;
      } catch {}
    }
    return isRtl ? '📍 موقع' : '📍 Location';
  }
  if (item.type === 'poll') return isRtl ? '📊 استطلاع' : '📊 Poll';
  if (item.type === 'video') return isRtl ? '🎥 فيديو' : '🎥 Video';
  return isRtl ? 'رسالة' : 'Message';
}

function buildSearchableText(item: LocalMessageRow): string {
  const rich = tryParseRichPayload(item.plaintext_cache);
  if (rich) {
    return [rich.caption, rich.fileName, rich.fileType].filter(Boolean).join(' ').toLowerCase();
  }
  const parts: string[] = [];
  if (item.plaintext_cache && !item.plaintext_cache.startsWith('e2ee:v1:')) {
    parts.push(item.plaintext_cache);
  } else if (item.ciphertext && !item.ciphertext.startsWith('e2ee:v1:')) {
    parts.push(item.ciphertext);
  }
  return parts.join(' ').toLowerCase();
}

interface EncryptedImageTileProps {
  uid: string;
  ctx: ChatContextInfo;
  remoteUrl: string;
  mediaIv: string | null;
  messagingService: MobileChatMessagingService;
  isRtl: boolean;
  onPressImage: (resolvedUri: string) => void;
}

function EncryptedImageTile({
  uid,
  ctx,
  remoteUrl,
  mediaIv,
  messagingService,
  isRtl,
  onPressImage,
}: EncryptedImageTileProps): React.JSX.Element {
  const [uri, setUri] = useState<string | null>(mediaIv ? null : remoteUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    if (!mediaIv) {
      setUri(remoteUrl);
      setFailed(false);
      return;
    }
    setUri(null);
    setFailed(false);
    void messagingService
      .decryptMediaToDataUri({
        uid,
        ctx,
        remoteUrl,
        mediaIv,
        fallbackMime: 'image/jpeg',
      })
      .then((resolved) => {
        if (!active) return;
        if (resolved) setUri(resolved);
        else setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [uid, ctx, remoteUrl, mediaIv, messagingService]);

  if (failed) {
    return (
      <View style={styles.mediaPlaceholder}>
        <Text style={styles.mediaPlaceholderIcon}>🖼️</Text>
        <Text style={styles.mediaPlaceholderText}>
          {isRtl ? 'صورة مشفرة بمفتاح سابق' : 'Encrypted photo (previous key)'}
        </Text>
      </View>
    );
  }

  if (!uri) {
    return (
      <View style={styles.mediaPlaceholder}>
        <ActivityIndicator size="small" color="#2DD4BF" />
        <Text style={styles.mediaPlaceholderText}>
          {isRtl ? 'جاري فك تشفير الصورة...' : 'Decrypting photo...'}
        </Text>
      </View>
    );
  }

  return (
    <TouchableOpacity activeOpacity={0.9} onPress={() => onPressImage(uri)}>
      <Image source={{ uri }} style={styles.chatImage} resizeMode="cover" />
    </TouchableOpacity>
  );
}

interface SwipeableReplyRowProps {
  enabled: boolean;
  isMine: boolean;
  onSwipeReply: () => void;
  children: React.ReactNode;
}

function SwipeableReplyRow({
  enabled,
  isMine,
  onSwipeReply,
  children,
}: SwipeableReplyRowProps): React.JSX.Element {
  const translateX = useRef(new Animated.Value(0)).current;
  const triggeredRef = useRef(false);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, g) =>
          enabled && Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.8,
        onPanResponderGrant: () => {
          triggeredRef.current = false;
        },
        onPanResponderMove: (_evt, g) => {
          const clamped = isMine
            ? Math.max(-54, Math.min(0, g.dx))
            : Math.min(54, Math.max(0, g.dx));
          translateX.setValue(clamped);
          if (Math.abs(clamped) >= 38) {
            triggeredRef.current = true;
          }
        },
        onPanResponderRelease: (_evt, g) => {
          const dist = isMine ? -g.dx : g.dx;
          if (triggeredRef.current || dist >= 36) {
            onSwipeReply();
          }
          Animated.spring(translateX, {
            toValue: 0,
            useNativeDriver: true,
            bounciness: 6,
          }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(translateX, {
            toValue: 0,
            useNativeDriver: true,
          }).start();
        },
      }),
    [enabled, isMine, onSwipeReply, translateX]
  );

  return (
    <Animated.View
      {...(enabled ? panResponder.panHandlers : {})}
      style={{ transform: [{ translateX }] }}
    >
      {children}
    </Animated.View>
  );
}

export function ConversationScreen({
  uid,
  senderName,
  isRtl,
  chat,
  chatContext,
  messagingService,
  mediaService,
  onBack,
  onStartCall,
}: ConversationScreenProps): React.JSX.Element {
  const { palette, prefs } = useHalaTheme();
  const typo = useMemo(() => getTypographyTokens(prefs, isRtl), [prefs, isRtl]);
  const [messages, setMessages] = useState<LocalMessageRow[]>([]);
  const [streakCount, setStreakCount] = useState<number>(chat.streak_count || 0);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(true);
  const [locatingGps, setLocatingGps] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [screenshotBanner, setScreenshotBanner] = useState<string | null>(null);
  const [reactionBurstEmoji, setReactionBurstEmoji] = useState<string | null>(null);
  const reactionBurstAnim = useRef(new Animated.Value(0)).current;

  // In-chat Search bar state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  // Attachment drawer + Regular Photo Camera modal + Upload banner
  const [attachmentSheetOpen, setAttachmentSheetOpen] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{ label: string; pct: number } | null>(null);
  const [openingFileId, setOpeningFileId] = useState<string | null>(null);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraGranted, setCameraGranted] = useState<boolean | null>(null);
  const [cameraFacing, setCameraFacing] = useState<'front' | 'back'>('back');
  const [cameraFlash, setCameraFlash] = useState<'off' | 'on'>('off');
  const [cameraCaption, setCameraCaption] = useState('');
  const [capturingPhoto, setCapturingPhoto] = useState(false);
  const photoCamRef = useRef<any>(null);

  // Historical Glimpse viewer state (read-only compatibility for past ephemeral snaps)
  const [activeSnap, setActiveSnap] = useState<LocalMessageRow | null>(null);
  const [activeSnapUri, setActiveSnapUri] = useState<string | null>(null);
  const [activeSnapLoading, setActiveSnapLoading] = useState(false);
  const [snapSecondsLeft, setSnapSecondsLeft] = useState<number>(0);
  const [snapTotalSeconds, setSnapTotalSeconds] = useState<number>(10);

  // Full-screen photo lightbox
  const [lightboxUri, setLightboxUri] = useState<string | null>(null);

  // Voice playback state
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [playingVoiceUri, setPlayingVoiceUri] = useState<string | null>(null);

  // Reply, Action Sheet, Poll Modal, City Fallback Modal
  const [replyingTo, setReplyingTo] = useState<{ preview: string; isMine: boolean } | null>(null);
  const [actionTarget, setActionTarget] = useState<LocalMessageRow | null>(null);
  const [pollModalOpen, setPollModalOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptionA, setPollOptionA] = useState('');
  const [pollOptionB, setPollOptionB] = useState('');
  const [cityPickerOpen, setCityPickerOpen] = useState(false);

  // Precision Android Edge-to-Edge Navigation Bar & Keyboard overlap protection
  const [navBarInset, setNavBarInset] = useState<number>(Platform.OS === 'android' ? 12 : 0);
  const [androidBottomPad, setAndroidBottomPad] = useState<number>(
    Platform.OS === 'android' ? 12 : 0
  );
  const containerRef = useRef<View | null>(null);
  const inputRef = useRef<TextInput | null>(null);
  const listRef = useRef<FlatList<LocalMessageRow> | null>(null);

  const VideoComp = useMemo(() => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('react-native-video');
      return (mod?.default || mod) as React.ComponentType<any>;
    } catch {
      return null;
    }
  }, []);

  const CameraViewComp = useMemo(() => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('expo-camera') as { CameraView?: React.ComponentType<any> };
      return mod?.CameraView || null;
    } catch {
      return null;
    }
  }, []);

  // Measure Android system gesture bar & handle soft keyboard without double-padding or overlap
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let mounted = true;

    void getAndroidSystemInsets().then((insets) => {
      if (!mounted) return;
      const safeNav = Math.max(8, Math.round(insets.bottom));
      setNavBarInset(safeNav);
      if (!insets.imeVisible) {
        setAndroidBottomPad(safeNav);
      }
    });

    const showSub = Keyboard.addListener('keyboardDidShow', (e) => {
      void (async () => {
        const insets = await getAndroidSystemInsets();
        if (!mounted) return;
        const safeNav = Math.max(8, Math.round(insets.bottom));
        setNavBarInset(safeNav);

        const kbTop = e?.endCoordinates?.screenY ?? 0;
        const kbHeight = e?.endCoordinates?.height ?? 0;
        const winH = Dimensions.get('window').height;

        if (containerRef.current?.measureInWindow) {
          containerRef.current.measureInWindow((_x, y, _w, h) => {
            if (!mounted) return;
            const rootBottom = y + h;
            if (kbTop > 0) {
              const overlap = Math.max(0, rootBottom - kbTop);
              setAndroidBottomPad(overlap > 0 ? Math.ceil(overlap) + 6 : 6);
            } else if (kbHeight > 0) {
              const unresized = rootBottom >= winH - 28;
              setAndroidBottomPad(
                unresized ? Math.ceil(Math.max(kbHeight, insets.imeBottom || kbHeight)) + 6 : 6
              );
            } else if (insets.imeVisible && insets.imeBottom > 0) {
              setAndroidBottomPad(Math.ceil(insets.imeBottom) + 6);
            }
          });
        } else if (kbHeight > 0) {
          setAndroidBottomPad(Math.ceil(kbHeight) + 6);
        }
      })();
    });

    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      if (!mounted) return;
      void getAndroidSystemInsets().then((insets) => {
        if (!mounted) return;
        const safeNav = Math.max(8, Math.round(insets.bottom));
        setNavBarInset(safeNav);
        setAndroidBottomPad(safeNav);
      });
    });

    return () => {
      mounted = false;
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // Subscribe to real-time messages & mark chat as read
  useEffect(() => {
    let mounted = true;
    void messagingService.markChatAsRead(chat.id, uid);

    const stop = messagingService.subscribeChatMessages(
      uid,
      chatContext,
      (rows, nextStreak) => {
        if (!mounted) return;
        setMessages(rows);
        setStreakCount(nextStreak);
        void messagingService.markChatAsRead(chat.id, uid);
      },
      (err) => {
        if (!mounted) return;
        setErrorMsg(err instanceof Error ? err.message : 'Unable to refresh messages right now');
      }
    );

    return () => {
      mounted = false;
      stop();
    };
  }, [uid, chat.id, chatContext, messagingService]);

  useEffect(() => {
    const detach = attachScreenshotWatcher({
      cooldownMs: 3000,
      onScreenshotDetected: () => {
        setScreenshotBanner(
          isRtl ? '🛡️ تم إرسال تنبيه لقطة شاشة' : '🛡️ Screenshot alert sent'
        );
        void messagingService
          .sendScreenshotAlert({
            uid,
            senderName,
            ctx: chatContext,
          })
          .then(async () => {
            const refreshed = await messagingService.loadCachedMessages(chat.id, 200);
            setMessages(refreshed);
          })
          .catch(() => {});
      },
    });
    return detach;
  }, [uid, senderName, chatContext, chat.id, messagingService, isRtl]);

  const handleCloseAndBurnSnap = useCallback(async () => {
    if (!activeSnap) return;
    const closingId = activeSnap.id;
    setActiveSnap(null);
    setActiveSnapUri(null);
    setActiveSnapLoading(false);
    setSnapSecondsLeft(0);
    await messagingService.consumeViewOnceSnap(closingId);
    const refreshed = await messagingService.loadCachedMessages(chat.id, 200);
    setMessages(refreshed);
  }, [activeSnap, messagingService, chat.id]);

  useEffect(() => {
    if (!activeSnap) return;
    let active = true;
    const ttl = Math.max(3, activeSnap.ephemeral_ttl_sec || 10);
    setSnapTotalSeconds(ttl);
    setSnapSecondsLeft(ttl);

    const remoteUrl = activeSnap.media_remote_url || activeSnap.ciphertext;
    if (remoteUrl) {
      setActiveSnapLoading(true);
      void messagingService
        .decryptMediaToDataUri({
          uid,
          ctx: chatContext,
          remoteUrl,
          mediaIv: activeSnap.media_iv,
          fallbackMime: 'image/jpeg',
        })
        .then((resolved) => {
          if (!active) return;
          setActiveSnapUri(resolved);
          setActiveSnapLoading(false);
        });
    }

    const interval = setInterval(() => {
      setSnapSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          void handleCloseAndBurnSnap();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [activeSnap, handleCloseAndBurnSnap, messagingService, uid, chatContext]);

  const handleLoadOlder = useCallback(async () => {
    if (loadingOlder || !hasMoreOlder || messages.length === 0) return;
    setLoadingOlder(true);
    try {
      const oldestMs = messages[0].created_at;
      const { rows, addedCount } = await messagingService.loadOlderMessages(
        uid,
        chatContext,
        oldestMs,
        60
      );
      setMessages(rows);
      if (addedCount < 10) {
        setHasMoreOlder(false);
      }
    } catch {
      setHasMoreOlder(false);
    } finally {
      setLoadingOlder(false);
    }
  }, [loadingOlder, hasMoreOlder, messages, messagingService, uid, chatContext]);

  const startReplyToMessage = useCallback(
    (item: LocalMessageRow) => {
      setReplyingTo({
        preview: buildReplyPreviewText(item, isRtl),
        isMine: item.sender_id === uid,
      });
      setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
    },
    [isRtl, uid]
  );

  const handleSendText = useCallback(async () => {
    const clean = draft.trim();
    if (!clean || sending) return;
    setSending(true);
    setErrorMsg(null);
    const wireText = replyingTo
      ? `↩ ${replyingTo.preview.slice(0, 75)}\n${clean}`
      : clean;
    setDraft('');
    setReplyingTo(null);
    try {
      await messagingService.sendEncryptedText({
        uid,
        senderName,
        ctx: chatContext,
        text: wireText,
      });
      const refreshed = await messagingService.loadCachedMessages(chat.id, 200);
      setMessages(refreshed);
    } catch (err) {
      setDraft(clean);
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send message');
    } finally {
      setSending(false);
    }
  }, [draft, sending, replyingTo, messagingService, uid, senderName, chatContext, chat.id]);

  const uploadAndSendAttachment = useCallback(
    async (params: {
      mediaType: 'image' | 'file';
      rawBytes: Uint8Array;
      localUri: string;
      fileName?: string;
      fileType?: string;
      captionText?: string;
    }) => {
      if (!mediaService) {
        throw new Error(isRtl ? 'خدمة الوسائط غير متوفرة حالياً.' : 'Media upload service unavailable.');
      }
      if (params.rawBytes.byteLength > MAX_CHAT_MEDIA_BYTES) {
        throw new Error(
          isRtl ? 'الحد الأقصى لحجم المرفق 20 ميجابايت.' : 'Maximum attachment size is 20 MB.'
        );
      }

      let aesKey = await messagingService.resolveChatAesKey(uid, chatContext);
      if (!aesKey) {
        if (uid === 'preview_user' || chatContext.type === 'channel') {
          const cryptoApi = resolveCryptoProvider();
          aesKey = await cryptoApi.subtle.generateKey(
            { name: 'AES-GCM', length: 256 },
            true,
            ['encrypt', 'decrypt']
          );
        } else {
          throw new Error(
            isRtl
              ? 'جاري تجهيز مفتاح التشفير، يرجى المحاولة بعد لحظة.'
              : 'Encryption key is still syncing. Please try again in a moment.'
          );
        }
      }

      const messageId = `${params.mediaType}_${Date.now()}_${Math.random()
        .toString(36)
        .slice(2, 8)}`;

      setUploadStatus({
        label:
          params.fileName ||
          (params.mediaType === 'image'
            ? isRtl
              ? 'جاري إرسال الصورة...'
              : 'Sending encrypted photo...'
            : isRtl
              ? 'جاري إرسال الملف...'
              : 'Sending encrypted file...'),
        pct: 0,
      });

      try {
        const uploaded = await mediaService.uploadEncryptedMedia({
          uid,
          messageId,
          localUri: params.localUri,
          rawBytes: params.rawBytes,
          aesKey,
          onProgress: (pct) => {
            setUploadStatus({
              label:
                params.fileName ||
                (params.mediaType === 'image'
                  ? isRtl
                    ? 'جاري رفع الصورة...'
                    : 'Uploading encrypted photo...'
                  : isRtl
                    ? 'جاري رفع الملف...'
                    : 'Uploading encrypted file...'),
              pct: Math.max(0, Math.min(100, Math.round(pct))),
            });
          },
        });

        await messagingService.sendEncryptedMediaAttachment({
          uid,
          senderName,
          ctx: chatContext,
          mediaType: params.mediaType,
          downloadUrl: uploaded.downloadUrl,
          mediaIvB64: uploaded.mediaIvB64,
          captionText: params.captionText,
          fileName: params.fileName,
          fileSize: params.rawBytes.byteLength,
          fileType: params.fileType,
          messageId,
        });

        const refreshed = await messagingService.loadCachedMessages(chat.id, 200);
        setMessages(refreshed);
      } finally {
        setUploadStatus(null);
      }
    },
    [mediaService, messagingService, uid, chatContext, senderName, chat.id, isRtl]
  );

  const handlePickAndSendGalleryImage = useCallback(async () => {
    setAttachmentSheetOpen(false);
    setErrorMsg(null);
    try {
      const picked = await pickDeviceImage();
      if (!picked) return;
      const rawBytes = base64ToBytes(picked.base64);
      await uploadAndSendAttachment({
        mediaType: 'image',
        rawBytes,
        localUri: picked.uri,
        fileName: picked.name,
        fileType: picked.mimeType,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send picture');
    }
  }, [uploadAndSendAttachment]);

  const handlePickAndSendDocument = useCallback(async () => {
    setAttachmentSheetOpen(false);
    setErrorMsg(null);
    try {
      const picked = await pickDeviceFile();
      if (!picked) return;
      const rawBytes = base64ToBytes(picked.base64);
      const isImg = picked.mimeType?.toLowerCase().startsWith('image/');
      await uploadAndSendAttachment({
        mediaType: isImg ? 'image' : 'file',
        rawBytes,
        localUri: picked.uri,
        fileName: picked.name,
        fileType: picked.mimeType,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send file');
    }
  }, [uploadAndSendAttachment]);

  const ensureRegularCameraPermission = useCallback(async () => {
    const status = await checkAllPermissions();
    if (status.camera) {
      setCameraGranted(true);
      return true;
    }
    const granted = await requestSinglePermission('camera');
    setCameraGranted(granted);
    return granted;
  }, []);

  const handleOpenPhotoCamera = useCallback(async () => {
    setAttachmentSheetOpen(false);
    setCameraCaption('');
    setCameraModalOpen(true);
    await ensureRegularCameraPermission();
  }, [ensureRegularCameraPermission]);

  const handleCaptureAndSendRegularPhoto = useCallback(async () => {
    if (capturingPhoto) return;
    setErrorMsg(null);
    setCapturingPhoto(true);
    try {
      if (!photoCamRef.current?.takePictureAsync || !cameraGranted) {
        throw new Error(
          isRtl ? 'يرجى السماح بالوصول إلى الكاميرا أولاً.' : 'Please allow Camera permission first.'
        );
      }
      const photo = await photoCamRef.current.takePictureAsync({
        quality: 0.8,
        base64: true,
      });
      let rawBytes: Uint8Array;
      const localUri = photo?.uri ? String(photo.uri) : `photo://capture_${Date.now()}.jpg`;
      if (photo?.base64) {
        rawBytes = base64ToBytes(String(photo.base64));
      } else if (photo?.uri) {
        const resp = await fetch(String(photo.uri));
        rawBytes = new Uint8Array(await resp.arrayBuffer());
      } else {
        throw new Error('Captured photo was empty.');
      }

      const cap = cameraCaption.trim();
      setCameraModalOpen(false);
      setCameraCaption('');
      await uploadAndSendAttachment({
        mediaType: 'image',
        rawBytes,
        localUri,
        fileName: `photo_${Date.now()}.jpg`,
        fileType: 'image/jpeg',
        captionText: cap || undefined,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to capture photo');
    } finally {
      setCapturingPhoto(false);
    }
  }, [capturingPhoto, cameraGranted, isRtl, cameraCaption, uploadAndSendAttachment]);

  const handleOpenAttachmentFile = useCallback(
    async (item: LocalMessageRow, rich: DecodedRichPayload | null) => {
      const remoteUrl = item.media_remote_url || item.ciphertext;
      if (!remoteUrl || openingFileId) return;
      setOpeningFileId(item.id);
      setErrorMsg(null);
      try {
        const decoded = await messagingService.decryptMediaToBase64({
          uid,
          ctx: chatContext,
          remoteUrl,
          mediaIv: item.media_iv,
          fallbackMime: rich?.fileType || 'application/octet-stream',
        });
        if (!decoded) {
          setErrorMsg(
            isRtl
              ? 'تعذر فتح الملف بمفتاح الجلسة الحالي.'
              : 'Unable to open file with current chat security key.'
          );
          return;
        }
        const opened = await openDecryptedDeviceFile({
          base64Data: decoded.base64,
          fileName: rich?.fileName || 'attachment',
          mimeType: rich?.fileType || decoded.mimeType,
        });
        if (!opened) {
          setErrorMsg(
            isRtl
              ? 'لم يتم العثور على تطبيق مناسب لفتح هذا الملف.'
              : 'No viewer app available on device for this file.'
          );
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to open attachment');
      } finally {
        setOpeningFileId(null);
      }
    },
    [openingFileId, messagingService, uid, chatContext, isRtl]
  );

  const [locationPickerModalOpen, setLocationPickerModalOpen] = useState(false);
  const [pickedLocationPin, setPickedLocationPin] = useState<{ lat: number; lng: number; label: string }>({
    lat: 24.7136,
    lng: 46.6753,
    locationName: 'Riyadh City',
  } as any);

  const handleOpenLocationPicker = useCallback(async () => {
    setAttachmentSheetOpen(false);
    if (locatingGps) return;
    setLocatingGps(true);
    setErrorMsg(null);
    try {
      const coords = await fetchCurrentDeviceLocation(isRtl);
      if (coords) {
        setPickedLocationPin({ lat: coords.lat, lng: coords.lng, label: coords.label });
      } else {
        const defaultPreset = PRAYER_CITY_PRESETS[0];
        setPickedLocationPin({
          lat: defaultPreset.lat,
          lng: defaultPreset.lng,
          label: isRtl ? defaultPreset.nameAr : defaultPreset.nameEn,
        });
      }
      setLocationPickerModalOpen(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to fetch location');
    } finally {
      setLocatingGps(false);
    }
  }, [locatingGps, isRtl]);

  const handleConfirmAndSendLocation = useCallback(async () => {
    setLocationPickerModalOpen(false);
    try {
      await messagingService.sendEncryptedLocation({
        uid,
        senderName,
        ctx: chatContext,
        lat: pickedLocationPin.lat,
        lng: pickedLocationPin.lng,
        locationName: pickedLocationPin.label,
      });
      const refreshed = await messagingService.loadCachedMessages(chat.id, 200);
      setMessages(refreshed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send location');
    }
  }, [pickedLocationPin, messagingService, uid, senderName, chatContext, chat.id]);

  const handlePickFallbackCity = useCallback(
    async (city: CityLocationPreset) => {
      setCityPickerOpen(false);
      try {
        await messagingService.sendEncryptedLocation({
          uid,
          senderName,
          ctx: chatContext,
          lat: city.lat,
          lng: city.lng,
          locationName: isRtl ? city.nameAr : city.nameEn,
        });
        const refreshed = await messagingService.loadCachedMessages(chat.id, 200);
        setMessages(refreshed);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to send location');
      }
    },
    [messagingService, uid, senderName, chatContext, isRtl, chat.id]
  );

  const handleOpenMapLocation = useCallback((lat: number, lng: number, label?: string) => {
    const encodedLabel = encodeURIComponent(label || `${lat},${lng}`);
    const url =
      Platform.OS === 'android'
        ? `geo:${lat},${lng}?q=${lat},${lng}(${encodedLabel})`
        : `https://maps.google.com/?q=${lat},${lng}`;
    void Linking.openURL(url).catch(() => {
      void Linking.openURL(`https://maps.google.com/?q=${lat},${lng}`).catch(() => {});
    });
  }, []);

  const handleToggleVoicePlay = useCallback(
    async (item: LocalMessageRow) => {
      if (playingVoiceId === item.id) {
        setPlayingVoiceId(null);
        setPlayingVoiceUri(null);
        return;
      }
      const remoteUrl = item.media_remote_url || item.ciphertext;
      if (!remoteUrl) return;
      setPlayingVoiceId(item.id);
      const resolved = await messagingService.decryptMediaToDataUri({
        uid,
        ctx: chatContext,
        remoteUrl,
        mediaIv: item.media_iv,
        fallbackMime: 'audio/mp4',
      });
      if (resolved) {
        setPlayingVoiceUri(resolved);
      } else {
        setPlayingVoiceId(null);
        setPlayingVoiceUri(null);
      }
    },
    [playingVoiceId, messagingService, uid, chatContext]
  );

  const handleCreatePoll = useCallback(async () => {
    if (!pollQuestion.trim() || !pollOptionA.trim() || !pollOptionB.trim()) return;
    try {
      await messagingService.sendPollMessage({
        uid,
        senderName,
        ctx: chatContext,
        question: pollQuestion.trim(),
        options: [pollOptionA.trim(), pollOptionB.trim()],
      });
      setPollQuestion('');
      setPollOptionA('');
      setPollOptionB('');
      setPollModalOpen(false);
      const refreshed = await messagingService.loadCachedMessages(chat.id, 200);
      setMessages(refreshed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create poll');
    }
  }, [
    pollQuestion,
    pollOptionA,
    pollOptionB,
    messagingService,
    uid,
    senderName,
    chatContext,
    chat.id,
  ]);

  const handleVotePoll = useCallback(
    async (
      messageId: string,
      optionId: string,
      currentVotes: Record<string, string[]>,
      allowMultiple: boolean
    ) => {
      await messagingService.voteChatPoll({
        chatId: chat.id,
        messageId,
        uid,
        optionId,
        currentPollVotes: currentVotes,
        allowMultiple,
      });
      const refreshed = await messagingService.loadCachedMessages(chat.id, 200);
      setMessages(refreshed);
    },
    [messagingService, chat.id, uid]
  );

  const handleReact = useCallback(
    async (emoji: string) => {
      if (!actionTarget) return;
      const target = actionTarget;
      setActionTarget(null);
      setReactionBurstEmoji(emoji);
      reactionBurstAnim.setValue(0);
      Animated.sequence([
        Animated.spring(reactionBurstAnim, {
          toValue: 1,
          tension: 160,
          friction: 7,
          useNativeDriver: true,
        }),
        Animated.timing(reactionBurstAnim, {
          toValue: 0,
          duration: 240,
          useNativeDriver: true,
        }),
      ]).start(() => setReactionBurstEmoji(null));
      const rich = tryParseRichPayload(target.plaintext_cache);
      const current = parseReactionsFromRow(target, rich);
      await messagingService
        .reactToMessage({
          chatId: chat.id,
          messageId: target.id,
          uid,
          emoji,
          currentReactionsBy: current,
        })
        .catch(() => {});
    },
    [actionTarget, messagingService, chat.id, uid, reactionBurstAnim]
  );

  const handleDeleteForMe = useCallback(async () => {
    if (!actionTarget) return;
    const target = actionTarget;
    setActionTarget(null);
    await messagingService
      .deleteMessageForMe({
        chatId: chat.id,
        messageId: target.id,
        uid,
      })
      .catch(() => {});
    const refreshed = await messagingService.loadCachedMessages(chat.id, 200);
    setMessages(refreshed);
  }, [actionTarget, messagingService, chat.id, uid]);

  const handleDeleteForEveryone = useCallback(async () => {
    if (!actionTarget) return;
    const target = actionTarget;
    setActionTarget(null);
    await messagingService.deleteMessageForEveryone(chat.id, target.id).catch(() => {});
    const refreshed = await messagingService.loadCachedMessages(chat.id, 200);
    setMessages(refreshed);
  }, [actionTarget, messagingService, chat.id]);

  // Reverse messages for inverted FlatList: newest at index 0 (bottom of screen)
  const invertedMessages = useMemo(() => [...messages].reverse(), [messages]);

  // Live in-chat search indices inside invertedMessages
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const matchedIndices = useMemo(() => {
    if (!normalizedQuery) return [];
    const indices: number[] = [];
    invertedMessages.forEach((msg, idx) => {
      const hay = buildSearchableText(msg);
      if (hay.includes(normalizedQuery)) {
        indices.push(idx);
      }
    });
    return indices;
  }, [invertedMessages, normalizedQuery]);

  const matchedIdSet = useMemo(() => {
    const s = new Set<string>();
    for (const idx of matchedIndices) {
      const m = invertedMessages[idx];
      if (m) s.add(m.id);
    }
    return s;
  }, [matchedIndices, invertedMessages]);

  const focusedMatchId =
    matchedIndices.length > 0
      ? invertedMessages[matchedIndices[Math.min(activeMatchIdx, matchedIndices.length - 1)]]?.id
      : undefined;

  const scrollToMatchAt = useCallback(
    (matchPos: number) => {
      if (matchedIndices.length === 0) return;
      const wrapped = ((matchPos % matchedIndices.length) + matchedIndices.length) % matchedIndices.length;
      setActiveMatchIdx(wrapped);
      const targetIndex = matchedIndices[wrapped];
      try {
        listRef.current?.scrollToIndex({
          index: targetIndex,
          animated: true,
          viewPosition: 0.45,
        });
      } catch {}
    },
    [matchedIndices]
  );

  useEffect(() => {
    if (matchedIndices.length > 0) {
      setActiveMatchIdx(0);
      try {
        listRef.current?.scrollToIndex({
          index: matchedIndices[0],
          animated: true,
          viewPosition: 0.45,
        });
      } catch {}
    } else {
      setActiveMatchIdx(0);
    }
  }, [normalizedQuery, matchedIndices.length]);

  const peerInitial = (chat.title || 'H').trim().slice(0, 1).toUpperCase();

  const renderMessage = useCallback(
    ({ item, index }: { item: LocalMessageRow; index: number }) => {
      const isMine = item.sender_id === uid;
      const rich = tryParseRichPayload(item.plaintext_cache);
      const isDeleted = rich?.kind === 'deleted';
      const isEphemeralSnap =
        (item.type === 'image' || item.type === 'video') &&
        (Boolean(item.ephemeral_ttl_sec) || rich?.kind === 'snap');
      const isBurned = Boolean(item.viewed_at);

      const isMatched = matchedIdSet.has(item.id);
      const isFocusedMatch = focusedMatchId === item.id;

      // On an inverted list, the chronologically PREVIOUS message is at index + 1
      const olderNeighbor = invertedMessages[index + 1];
      const showDateSeparator =
        !olderNeighbor || getDateKey(olderNeighbor.created_at) !== getDateKey(item.created_at);

      let parsedPoll: {
        pollData: PollDataPayload;
        pollVotes: Record<string, string[]>;
      } | null = null;
      if (item.type === 'poll' && item.plaintext_cache) {
        try {
          const obj = JSON.parse(item.plaintext_cache) as {
            pollData?: PollDataPayload;
            pollVotes?: Record<string, string[]>;
          };
          if (obj.pollData) {
            parsedPoll = { pollData: obj.pollData, pollVotes: obj.pollVotes ?? {} };
          }
        } catch {}
      }

      let parsedLocation: { lat: number; lng: number; locationName?: string } | null = null;
      if (item.type === 'location' && item.plaintext_cache) {
        try {
          const loc = JSON.parse(item.plaintext_cache) as {
            lat?: number;
            lng?: number;
            locationName?: string;
          };
          if (typeof loc.lat === 'number' && typeof loc.lng === 'number') {
            parsedLocation = { lat: loc.lat, lng: loc.lng, locationName: loc.locationName };
          }
        } catch {}
      }

      const reactionsMap = parseReactionsFromRow(item, rich);
      const reactionValues = Object.values(reactionsMap).filter(Boolean);

      const remoteUrl = item.media_remote_url || item.ciphertext || '';
      const displayText = (() => {
        if (item.plaintext_cache && !item.plaintext_cache.startsWith('e2ee:v1:')) {
          return item.plaintext_cache;
        }
        if (item.ciphertext && !item.ciphertext.startsWith('e2ee:v1:')) {
          return item.ciphertext;
        }
        return isRtl
          ? '🔒 رسالة مشفرة بمفتاح أمان سابق'
          : '🔒 Encrypted message (previous security key)';
      })();

      const replyParts = extractReplyParts(displayText);

      const inlineReplyBtn = !isDeleted ? (
        <TouchableOpacity
          style={[
            styles.inlineReplyBtn,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
          onPress={() => startReplyToMessage(item)}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          activeOpacity={0.75}
        >
          <Text style={[styles.inlineReplyGlyph, { color: palette.primaryTintText }]}>↩</Text>
        </TouchableOpacity>
      ) : null;

      return (
        <View>
          {showDateSeparator && (
            <View style={styles.dateSeparatorWrap}>
              <View
                style={[
                  styles.dateSeparatorPill,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <Text style={[styles.dateSeparatorText, { color: palette.inkSecondary }]}>
                  {formatDateHeader(item.created_at, isRtl)}
                </Text>
              </View>
            </View>
          )}

          <SwipeableReplyRow
            enabled={!isDeleted}
            isMine={isMine}
            onSwipeReply={() => startReplyToMessage(item)}
          >
            <View style={[styles.msgRow, isMine ? styles.msgRowMine : styles.msgRowPeer]}>
              {isMine && inlineReplyBtn}

              <TouchableOpacity
                activeOpacity={0.92}
                onLongPress={() => {
                  if (!isDeleted) setActionTarget(item);
                }}
                style={[
                  styles.bubble,
                  prefs.bubbleStyle === 'capsule' && {
                    borderRadius: 23,
                    paddingHorizontal: 15,
                    paddingVertical: 10,
                  },
                  prefs.bubbleStyle === 'compact' && {
                    borderRadius: 11,
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                  },
                  isMine
                    ? [styles.bubbleMine, { backgroundColor: palette.bubbleMine }]
                    : [
                        styles.bubblePeer,
                        {
                          backgroundColor: palette.bubblePeer,
                          borderColor: palette.bubblePeerBorder,
                        },
                      ],
                  isMatched && styles.bubbleMatched,
                  isFocusedMatch && styles.bubbleFocusedMatch,
                ]}
              >
                {isDeleted ? (
                  <Text
                    style={[
                      styles.deletedText,
                      { color: isMine ? '#CCFBF1' : palette.inkMuted },
                    ]}
                  >
                    {isRtl ? '🚫 تم حذف هذه الرسالة' : '🚫 This message was deleted'}
                  </Text>
                ) : isEphemeralSnap ? (
                  isBurned ? (
                    <View style={styles.glimpseBurnedRow}>
                      <Text style={styles.glimpseBurnedGlyph}>❖</Text>
                      <Text
                        style={[
                          styles.glimpseBurnedText,
                          { color: isMine ? '#D5F2EE' : palette.inkMuted },
                        ]}
                      >
                        {isRtl ? 'تلاشت الصورة المؤقتة' : 'Timed photo vanished'}
                      </Text>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={styles.glimpseSealCard}
                      onPress={() => setActiveSnap(item)}
                      activeOpacity={0.85}
                    >
                      <View style={styles.glimpseSealOrb}>
                        <Text style={styles.glimpseSealGlyph}>📷</Text>
                      </View>
                      <View style={styles.glimpseSealBody}>
                        <Text style={styles.glimpseSealTitle}>
                          {isRtl ? 'صورة مؤقتة مشفرة' : 'Timed Encrypted Photo'}
                        </Text>
                        <Text style={styles.glimpseSealSub} numberOfLines={1}>
                          {rich?.caption ||
                            (isRtl
                              ? `اضغط للعرض • ${item.ephemeral_ttl_sec || 10} ثوانٍ`
                              : `Tap to view • ${item.ephemeral_ttl_sec || 10}s`)}
                        </Text>
                      </View>
                      <View style={styles.glimpseTimerBadge}>
                        <Text style={styles.glimpseTimerText}>
                          {item.ephemeral_ttl_sec || 10}s
                        </Text>
                      </View>
                    </TouchableOpacity>
                  )
                ) : item.type === 'image' && remoteUrl ? (
                  <View style={styles.mediaWrap}>
                    <EncryptedImageTile
                      uid={uid}
                      ctx={chatContext}
                      remoteUrl={remoteUrl}
                      mediaIv={item.media_iv}
                      messagingService={messagingService}
                      isRtl={isRtl}
                      onPressImage={(resolved) => setLightboxUri(resolved)}
                    />
                    {Boolean(rich?.caption) && (
                      <Text
                        style={[
                          styles.mediaCaption,
                          { color: isMine ? '#FFFFFF' : palette.inkPrimary },
                        ]}
                      >
                        {rich?.caption}
                      </Text>
                    )}
                  </View>
                ) : item.type === 'sticker' && remoteUrl ? (
                  <Image
                    source={{ uri: rich?.stickerUrl || remoteUrl }}
                    style={styles.stickerImg}
                    resizeMode="contain"
                  />
                ) : item.type === 'voice' ? (
                  <TouchableOpacity
                    style={styles.voiceRow}
                    onPress={() => void handleToggleVoicePlay(item)}
                    activeOpacity={0.8}
                  >
                    <View
                      style={[
                        styles.voicePlayBtn,
                        { backgroundColor: isMine ? 'rgba(255,255,255,0.22)' : palette.primarySoft },
                      ]}
                    >
                      <Text
                        style={[
                          styles.voicePlayGlyph,
                          { color: isMine ? '#FFFFFF' : palette.primary },
                        ]}
                      >
                        {playingVoiceId === item.id ? '❚❚' : '▶'}
                      </Text>
                    </View>
                    <View style={styles.voiceWaveWrap}>
                      <View style={styles.voiceWaveBars}>
                        {[10, 18, 13, 22, 16, 20, 11, 17, 14, 9].map((h, i) => (
                          <View
                            key={i}
                            style={[
                              styles.voiceBar,
                              {
                                height: h,
                                backgroundColor: isMine
                                  ? 'rgba(255,255,255,0.78)'
                                  : palette.primary,
                              },
                            ]}
                          />
                        ))}
                      </View>
                      <View style={styles.voiceDurationRow}>
                        <HalaMicIcon
                          size={12}
                          color={isMine ? '#CCFBF1' : palette.inkSecondary}
                          accentColor={palette.gold}
                        />
                        <Text
                          style={[
                            styles.voiceDuration,
                            { color: isMine ? '#CCFBF1' : palette.inkSecondary },
                          ]}
                        >
                          {formatHalaDigits(formatDuration(rich?.duration), prefs.numeralStyle)}
                        </Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                ) : item.type === 'video' ? (
                  <View style={styles.fileCard}>
                    <View style={[styles.fileIconBox, { backgroundColor: 'rgba(8,127,117,0.18)' }]}>
                      <Text style={styles.fileIcon}>🎥</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.fileTitle,
                          { color: isMine ? '#FFFFFF' : palette.inkPrimary },
                        ]}
                      >
                        {isRtl ? 'مقطع فيديو مشفر' : 'Encrypted Video'}
                      </Text>
                      {Boolean(rich?.caption) && (
                        <Text
                          style={[
                            styles.fileMeta,
                            { color: isMine ? '#CCFBF1' : palette.inkSecondary },
                          ]}
                          numberOfLines={2}
                        >
                          {rich?.caption}
                        </Text>
                      )}
                    </View>
                  </View>
                ) : item.type === 'file' ? (
                  <TouchableOpacity
                    style={styles.fileCard}
                    onPress={() => void handleOpenAttachmentFile(item, rich)}
                    onLongPress={() => setActionTarget(item)}
                    activeOpacity={0.8}
                  >
                    <View style={[styles.fileIconBox, { backgroundColor: 'rgba(245,196,81,0.22)' }]}>
                      {openingFileId === item.id ? (
                        <ActivityIndicator size="small" color="#F5C451" />
                      ) : (
                        <Text style={styles.fileIcon}>📄</Text>
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.fileTitle,
                          { color: isMine ? '#FFFFFF' : palette.inkPrimary },
                        ]}
                        numberOfLines={1}
                      >
                        {rich?.fileName || (isRtl ? 'ملف مرفق' : 'Document Attachment')}
                      </Text>
                      <Text
                        style={[
                          styles.fileMeta,
                          { color: isMine ? '#CCFBF1' : palette.inkSecondary },
                        ]}
                        numberOfLines={1}
                      >
                        {[
                          formatFileSize(rich?.fileSize),
                          isRtl ? 'اضغط للفتح' : 'Tap to open',
                        ]
                          .filter(Boolean)
                          .join(' • ')}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ) : parsedPoll ? (
                  <View style={styles.pollBox}>
                    <Text
                      style={[
                        styles.pollQuestion,
                        { color: isMine ? '#FFFFFF' : palette.inkPrimary },
                      ]}
                    >
                      📊 {parsedPoll.pollData.question}
                    </Text>
                    {parsedPoll.pollData.options.map((opt) => {
                      const voteCount = Object.values(parsedPoll!.pollVotes).filter((arr) =>
                        arr.includes(opt.id)
                      ).length;
                      const myVote = (parsedPoll!.pollVotes[uid] ?? []).includes(opt.id);
                      return (
                        <TouchableOpacity
                          key={opt.id}
                          style={[
                            styles.pollOptionBtn,
                            {
                              backgroundColor: myVote
                                ? palette.primarySoft
                                : isMine
                                  ? 'rgba(255,255,255,0.16)'
                                  : palette.inputBg,
                              borderColor: myVote
                                ? palette.primary
                                : isMine
                                  ? 'rgba(255,255,255,0.28)'
                                  : palette.border,
                            },
                          ]}
                          onPress={() =>
                            void handleVotePoll(
                              item.id,
                              opt.id,
                              parsedPoll!.pollVotes,
                              parsedPoll!.pollData.allowMultiple
                            )
                          }
                        >
                          <Text
                            style={[
                              styles.pollOptionText,
                              {
                                color: myVote
                                  ? palette.isDark
                                    ? '#ECFDF5'
                                    : '#065F56'
                                  : isMine
                                    ? '#FFFFFF'
                                    : palette.inkPrimary,
                              },
                            ]}
                          >
                            {myVote ? '✓ ' : ''}
                            {opt.text}
                          </Text>
                          <Text
                            style={[
                              styles.pollVoteCount,
                              {
                                color: myVote
                                  ? palette.primaryTintText
                                  : isMine
                                    ? '#CCFBF1'
                                    : palette.inkSecondary,
                              },
                            ]}
                          >
                            {formatHalaDigits(voteCount, prefs.numeralStyle)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : parsedLocation ? (
                  <TouchableOpacity
                    style={styles.locationBox}
                    onPress={() =>
                      handleOpenMapLocation(
                        parsedLocation!.lat,
                        parsedLocation!.lng,
                        parsedLocation!.locationName
                      )
                    }
                    onLongPress={() => setActionTarget(item)}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.msgText,
                        { color: isMine ? '#FFFFFF' : palette.inkPrimary, fontWeight: '700' },
                      ]}
                    >
                      📍 {parsedLocation.locationName || 'Shared Location'}
                    </Text>
                    <Text
                      style={[
                        styles.locationCoords,
                        { color: isMine ? '#CCFBF1' : palette.inkSecondary },
                      ]}
                    >
                      {parsedLocation.lat.toFixed(4)}°, {parsedLocation.lng.toFixed(4)}° •{' '}
                      {isRtl ? 'فتح الخريطة' : 'Open Map'}
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <View>
                    {replyParts.quote && (
                      <View
                        style={[
                          styles.quotedBlock,
                          {
                            backgroundColor: isMine
                              ? 'rgba(0, 0, 0, 0.2)'
                              : palette.isDark
                                ? 'rgba(255,255,255,0.06)'
                                : 'rgba(8, 127, 117, 0.08)',
                            borderLeftColor: isMine ? '#F5C451' : palette.primary,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.quotedLabel,
                            { color: isMine ? '#FDE68A' : palette.primaryTintText },
                          ]}
                        >
                          ↩ {isRtl ? 'رد' : 'Reply'}
                        </Text>
                        <Text
                          style={[
                            styles.quotedText,
                            { color: isMine ? '#E2F8F5' : palette.inkSecondary },
                          ]}
                          numberOfLines={2}
                        >
                          {replyParts.quote}
                        </Text>
                      </View>
                    )}
                    <Text
                      style={[
                        styles.msgText,
                        {
                          color: isMine ? '#FFFFFF' : palette.inkPrimary,
                          fontSize: 14.5 * typo.scale,
                          lineHeight: Math.round((21 + typo.lineHeightBoost) * typo.scale),
                          fontWeight: typo.bodyFontWeight,
                          letterSpacing: typo.letterSpacing,
                          fontFamily: typo.fontFamilyHint,
                        },
                      ]}
                    >
                      {replyParts.body}
                    </Text>
                  </View>
                )}

                <View style={styles.metaRow}>
                  <Text
                    style={[
                      styles.timeText,
                      { color: isMine ? '#D5F2EE' : palette.inkMuted },
                    ]}
                  >
                    {formatHalaDigits(formatMessageTime(item.created_at), prefs.numeralStyle)}
                  </Text>
                  {isMine && !isDeleted && (
                    <Text style={[styles.statusText, { color: '#D5F2EE' }]}>
                      {item.delivery_status === 'pending'
                        ? '⏳'
                        : item.delivery_status === 'read'
                          ? '✓✓'
                          : '✓'}
                    </Text>
                  )}
                </View>

                {reactionValues.length > 0 && (
                  <View
                    style={[
                      styles.reactionPill,
                      { backgroundColor: palette.surface, borderColor: palette.border },
                    ]}
                  >
                    <Text style={styles.reactionText}>
                      {Array.from(new Set(reactionValues)).slice(0, 4).join(' ')}
                      {reactionValues.length > 1
                        ? ` ${formatHalaDigits(reactionValues.length, prefs.numeralStyle)}`
                        : ''}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>

              {!isMine && inlineReplyBtn}
            </View>
          </SwipeableReplyRow>
        </View>
      );
    },
    [
      uid,
      isRtl,
      invertedMessages,
      palette,
      prefs.bubbleStyle,
      prefs.numeralStyle,
      typo,
      chatContext,
      messagingService,
      playingVoiceId,
      openingFileId,
      matchedIdSet,
      focusedMatchId,
      startReplyToMessage,
      handleToggleVoicePlay,
      handleOpenAttachmentFile,
      handleVotePoll,
      handleOpenMapLocation,
    ]
  );

  const activeSnapRich = tryParseRichPayload(activeSnap?.plaintext_cache);
  const progressPct =
    snapTotalSeconds > 0
      ? Math.max(0, Math.min(100, Math.round((snapSecondsLeft / snapTotalSeconds) * 100)))
      : 0;

  return (
    <View
      ref={containerRef}
      style={[
        styles.container,
        {
          backgroundColor: palette.chatCanvas,
          paddingBottom: Platform.OS === 'android' ? androidBottomPad : 0,
        },
      ]}
    >
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
      {/* Hidden Audio Player for Voice Notes */}
      {VideoComp && playingVoiceUri && (
        <VideoComp
          source={{ uri: playingVoiceUri }}
          audioOnly
          paused={false}
          onEnd={() => {
            setPlayingVoiceId(null);
            setPlayingVoiceUri(null);
          }}
          onError={() => {
            setPlayingVoiceId(null);
            setPlayingVoiceUri(null);
          }}
          style={{ width: 0, height: 0 }}
        />
      )}

      {/* Clean Emerald Hala Header with In-Chat Search + Calls (No Snap Camera) */}
      <View
        style={[
          styles.header,
          {
            backgroundColor: palette.isDark ? palette.surface : palette.primary,
            borderBottomColor: palette.isDark ? palette.border : 'transparent',
            borderBottomWidth: palette.isDark ? 1 : 0,
          },
        ]}
      >
        <TouchableOpacity
          style={[
            styles.backBtn,
            {
              backgroundColor: palette.isDark
                ? palette.surfaceElevated
                : 'rgba(255,255,255,0.16)',
            },
          ]}
          onPress={onBack}
          activeOpacity={0.8}
        >
          <Text style={styles.backText}>{isRtl ? '→' : '←'}</Text>
        </TouchableOpacity>

        <View
          style={[
            styles.headerAvatar,
            {
              backgroundColor: palette.isDark ? palette.primarySoft : 'rgba(255,255,255,0.22)',
            },
          ]}
        >
          <Text style={styles.headerAvatarText}>{peerInitial}</Text>
        </View>

        <Pressable style={styles.headerInfo} onPress={() => Keyboard.dismiss()}>
          <View style={styles.headerTitleRow}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {chat.title}
            </Text>
            {streakCount > 0 && (
              <View style={styles.streakPill}>
                <Text style={styles.streakBadge}>🔥 {streakCount}</Text>
              </View>
            )}
          </View>
          <Text
            style={[
              styles.headerSub,
              { color: palette.isDark ? palette.primaryTintText : '#CCFBF1' },
            ]}
            numberOfLines={1}
          >
            {isRtl ? 'آخر ظهور منذ دقيقة' : 'Last seen recently'}
          </Text>
        </Pressable>

        <View style={styles.callHeaderBtns}>
          <TouchableOpacity
            style={[
              styles.callIconBtn,
              {
                backgroundColor: searchOpen
                  ? palette.gold
                  : palette.isDark
                    ? palette.surfaceElevated
                    : 'rgba(255,255,255,0.16)',
              },
            ]}
            onPress={() => {
              setSearchOpen((prev) => {
                if (prev) setSearchQuery('');
                return !prev;
              });
            }}
            activeOpacity={0.8}
          >
            <HalaSearchIcon size={17} color={searchOpen ? '#04472B' : '#FFFFFF'} />
          </TouchableOpacity>

          {onStartCall && chatContext.type === '1-1' && (
            <>
              <TouchableOpacity
                style={[
                  styles.callIconBtn,
                  {
                    backgroundColor: palette.isDark
                      ? palette.surfaceElevated
                      : 'rgba(255,255,255,0.16)',
                  },
                ]}
                onPress={() => onStartCall('voice')}
                activeOpacity={0.8}
              >
                <HalaVoiceCallIcon size={17} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.callIconBtn,
                  {
                    backgroundColor: palette.isDark
                      ? palette.surfaceElevated
                      : 'rgba(255,255,255,0.16)',
                  },
                ]}
                onPress={() => onStartCall('video')}
                activeOpacity={0.8}
              >
                <HalaVideoCallIcon size={19} color="#FFFFFF" accentColor={palette.gold} />
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>

      {/* Expandable In-Chat Search Bar */}
      {searchOpen && (
        <View
          style={[
            styles.searchBar,
            { backgroundColor: palette.surface, borderBottomColor: palette.border },
          ]}
        >
          <HalaSearchIcon size={16} color={palette.primaryTintText} accentColor={palette.gold} />
          <TextInput
            style={[
              styles.searchInput,
              { backgroundColor: palette.inputBg, color: palette.inkPrimary },
              isRtl && styles.inputRtl,
            ]}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={isRtl ? 'ابحث داخل المحادثة...' : 'Search in chat...'}
            placeholderTextColor={palette.inkMuted}
            autoFocus
            returnKeyType="search"
          />
          {normalizedQuery.length > 0 && (
            <View style={styles.searchNavRow}>
              <Text style={[styles.searchCountText, { color: palette.inkSecondary }]}>
                {matchedIndices.length === 0
                  ? formatHalaDigits(0, prefs.numeralStyle)
                  : `${formatHalaDigits(activeMatchIdx + 1, prefs.numeralStyle)}/${formatHalaDigits(
                      matchedIndices.length,
                      prefs.numeralStyle
                    )}`}
              </Text>
              <TouchableOpacity
                style={[styles.searchNavBtn, { backgroundColor: palette.inputBg }]}
                onPress={() => scrollToMatchAt(activeMatchIdx + 1)}
                disabled={matchedIndices.length === 0}
              >
                <Text style={[styles.searchNavGlyph, { color: palette.inkPrimary }]}>▲</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.searchNavBtn, { backgroundColor: palette.inputBg }]}
                onPress={() => scrollToMatchAt(activeMatchIdx - 1)}
                disabled={matchedIndices.length === 0}
              >
                <Text style={[styles.searchNavGlyph, { color: palette.inkPrimary }]}>▼</Text>
              </TouchableOpacity>
            </View>
          )}
          <TouchableOpacity
            style={styles.dismissTouch}
            onPress={() => {
              setSearchOpen(false);
              setSearchQuery('');
            }}
          >
            <Text style={[styles.alertDismiss, { color: palette.inkMuted }]}>✕</Text>
          </TouchableOpacity>
        </View>
      )}

      {screenshotBanner && (
        <View
          style={[
            styles.alertBanner,
            { backgroundColor: palette.goldSoft, borderBottomColor: palette.gold },
          ]}
        >
          <Text
            style={[
              styles.alertBannerText,
              { color: palette.isDark ? '#FDE68A' : '#92400E' },
            ]}
          >
            {screenshotBanner}
          </Text>
          <TouchableOpacity onPress={() => setScreenshotBanner(null)} style={styles.dismissTouch}>
            <Text
              style={[
                styles.alertDismiss,
                { color: palette.isDark ? '#FDE68A' : '#92400E' },
              ]}
            >
              ✕
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {errorMsg && (
        <View style={[styles.errorBanner, { backgroundColor: palette.dangerSoft }]}>
          <Text style={[styles.errorText, { color: palette.danger }]}>{errorMsg}</Text>
          <TouchableOpacity onPress={() => setErrorMsg(null)} style={styles.dismissTouch}>
            <Text style={[styles.alertDismiss, { color: palette.danger }]}>✕</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Message Feed: tappable/clickable everywhere, swipe-to-reply, & smooth keyboard dismissal */}
      <FlatList
        ref={listRef}
        style={styles.listFlex}
        data={invertedMessages}
        inverted={invertedMessages.length > 0}
        keyExtractor={(item) => item.id}
        renderItem={renderMessage}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScrollToIndexFailed={(info) => {
          setTimeout(() => {
            listRef.current?.scrollToOffset({
              offset: Math.max(0, info.averageItemLength * info.index),
              animated: true,
            });
          }, 80);
        }}
        contentContainerStyle={
          invertedMessages.length === 0 ? styles.emptyContainer : styles.listContent
        }
        ListFooterComponent={
          invertedMessages.length >= 25 && hasMoreOlder ? (
            <TouchableOpacity
              style={[
                styles.loadOlderBtn,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
              onPress={() => void handleLoadOlder()}
              disabled={loadingOlder}
            >
              {loadingOlder ? (
                <ActivityIndicator size="small" color={palette.primary} />
              ) : (
                <Text style={[styles.loadOlderText, { color: palette.primaryTintText }]}>
                  {isRtl ? 'تحميل رسائل أقدم' : 'Load older messages'}
                </Text>
              )}
            </TouchableOpacity>
          ) : null
        }
        ListEmptyComponent={
          <Pressable
            onPress={() => Keyboard.dismiss()}
            style={[
              styles.emptyPill,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.emptyText, { color: palette.inkSecondary }]}>
              {isRtl
                ? 'محادثة خاصة ومشفرة. اكتب رسالة أو أرفق صورة أو ملفاً!'
                : 'Private encrypted chat. Send a message, photo, file, or location!'}
            </Text>
          </Pressable>
        }
      />

      {/* Upload / Encryption Progress Strip */}
      {uploadStatus && (
        <View
          style={[
            styles.uploadBar,
            { backgroundColor: palette.surface, borderTopColor: palette.border },
          ]}
        >
          <ActivityIndicator size="small" color={palette.primary} />
          <Text style={[styles.uploadBarText, { color: palette.inkPrimary }]} numberOfLines={1}>
            {uploadStatus.label}
          </Text>
          <Text style={[styles.uploadPctText, { color: palette.primaryTintText }]}>
            {uploadStatus.pct}%
          </Text>
        </View>
      )}

      {/* Reply Preview Strip */}
      {replyingTo && (
        <View
          style={[
            styles.replyBar,
            { backgroundColor: palette.surface, borderTopColor: palette.border },
          ]}
        >
          <View style={[styles.replyAccent, { backgroundColor: palette.primary }]} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.replyTitle, { color: palette.primaryTintText }]}>
              {replyingTo.isMine
                ? isRtl
                  ? 'رد على رسالتك'
                  : 'Replying to yourself'
                : isRtl
                  ? `رد على ${chat.title}`
                  : `Replying to ${chat.title}`}
            </Text>
            <Text
              style={[styles.replyPreview, { color: palette.inkSecondary }]}
              numberOfLines={1}
            >
              {replyingTo.preview}
            </Text>
          </View>
          <TouchableOpacity onPress={() => setReplyingTo(null)} style={styles.dismissTouch}>
            <Text style={{ color: palette.inkMuted, fontWeight: '800' }}>✕</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Spacious Single-Row Composer: [+] [Optional Hala Lens] [Wide Multiline Input] [Send] */}
      <View
        style={[
          styles.composerRow,
          { backgroundColor: palette.surface, borderTopColor: palette.border },
        ]}
      >
        <TouchableOpacity
          style={[
            styles.attachPlusBtn,
            {
              backgroundColor: palette.primarySoft,
              borderColor: palette.primary,
            },
          ]}
          onPress={() => {
            Keyboard.dismiss();
            setAttachmentSheetOpen(true);
          }}
          activeOpacity={0.85}
        >
          <Text style={[styles.attachPlusGlyph, { color: palette.primaryTintText }]}>+</Text>
        </TouchableOpacity>

        {prefs.composerShortcut === 'camera' && (
          <TouchableOpacity
            style={[
              styles.attachPlusBtn,
              {
                backgroundColor: palette.surfaceTinted,
                borderColor: palette.border,
              },
            ]}
            onPress={() => {
              Keyboard.dismiss();
              void handleOpenPhotoCamera();
            }}
            activeOpacity={0.85}
          >
            <HalaLensIcon
              size={19}
              color={palette.primaryTintText}
              accentColor={palette.gold}
            />
          </TouchableOpacity>
        )}

        <View
          style={[
            styles.inputShell,
            {
              backgroundColor: palette.inputBg,
              borderColor: palette.border,
            },
          ]}
        >
          <TextInput
            ref={inputRef}
            style={[
              styles.input,
              { color: palette.inkPrimary },
              isRtl && styles.inputRtl,
            ]}
            value={draft}
            onChangeText={setDraft}
            placeholder={isRtl ? 'اكتب رسالة...' : 'Message...'}
            placeholderTextColor={palette.inkMuted}
            multiline
            scrollEnabled
            maxLength={2500}
            underlineColorAndroid="transparent"
          />
        </View>

        <TouchableOpacity
          style={[
            styles.sendBtn,
            { backgroundColor: palette.primary },
            (!draft.trim() || sending) && styles.sendBtnDisabled,
          ]}
          onPress={() => void handleSendText()}
          disabled={!draft.trim() || sending}
          activeOpacity={0.85}
        >
          {sending ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.sendText}>{isRtl ? 'إرسال' : 'Send'}</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Rich Attachment Tray Sheet (+ Button): Gallery Photo, Hala Camera, File, Location, Poll */}
      <Modal
        visible={attachmentSheetOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setAttachmentSheetOpen(false)}
      >
        <TouchableOpacity
          style={[styles.sheetBackdrop, { backgroundColor: palette.overlayBg }]}
          activeOpacity={1}
          onPress={() => setAttachmentSheetOpen(false)}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={[
              styles.actionSheet,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
                paddingBottom: Math.max(24, navBarInset + 14),
              },
            ]}
            onPress={() => {}}
          >
            <View style={[styles.sheetHandle, { backgroundColor: palette.border }]} />
            <Text style={[styles.sheetHeaderTitle, { color: palette.inkPrimary }]}>
              {isRtl ? 'إرسال مرفق مشفر' : 'Share in Chat'}
            </Text>

            <View style={styles.attachGrid}>
              <TouchableOpacity
                style={[styles.attachTile, { backgroundColor: palette.inputBg, borderColor: palette.border }]}
                onPress={() => void handlePickAndSendGalleryImage()}
                activeOpacity={0.85}
              >
                <View style={[styles.attachIconCircle, { backgroundColor: 'rgba(16, 185, 129, 0.16)' }]}>
                  <Text style={styles.attachTileEmoji}>🖼️</Text>
                </View>
                <Text style={[styles.attachTileLabel, { color: palette.inkPrimary }]}>
                  {isRtl ? 'صورة' : 'Picture'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.attachTile, { backgroundColor: palette.inputBg, borderColor: palette.border }]}
                onPress={() => void handleOpenPhotoCamera()}
                activeOpacity={0.85}
              >
                <View style={[styles.attachIconCircle, { backgroundColor: palette.primarySoft }]}>
                  <HalaLensIcon
                    size={21}
                    color={palette.primaryTintText}
                    accentColor={palette.gold}
                  />
                </View>
                <Text style={[styles.attachTileLabel, { color: palette.inkPrimary }]}>
                  {isRtl ? 'كاميرا هلا' : 'Hala Camera'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.attachTile, { backgroundColor: palette.inputBg, borderColor: palette.border }]}
                onPress={() => void handlePickAndSendDocument()}
                activeOpacity={0.85}
              >
                <View style={[styles.attachIconCircle, { backgroundColor: 'rgba(245, 196, 81, 0.2)' }]}>
                  <HalaAttachIcon
                    size={21}
                    color={palette.primaryTintText}
                    accentColor={palette.gold}
                  />
                </View>
                <Text style={[styles.attachTileLabel, { color: palette.inkPrimary }]}>
                  {isRtl ? 'ملف' : 'File'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.attachTile, { backgroundColor: palette.inputBg, borderColor: palette.border }]}
                onPress={() => void handleOpenLocationPicker()}
                disabled={locatingGps}
                activeOpacity={0.85}
              >
                <View style={[styles.attachIconCircle, { backgroundColor: 'rgba(8, 127, 117, 0.16)' }]}>
                  {locatingGps ? (
                    <ActivityIndicator size="small" color={palette.primary} />
                  ) : (
                    <HalaPinIcon
                      size={21}
                      color={palette.primaryTintText}
                      accentColor={palette.gold}
                    />
                  )}
                </View>
                <Text style={[styles.attachTileLabel, { color: palette.inkPrimary }]}>
                  {isRtl ? 'موقع' : 'Location'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.attachTile, { backgroundColor: palette.inputBg, borderColor: palette.border }]}
                onPress={() => {
                  setAttachmentSheetOpen(false);
                  setPollModalOpen(true);
                }}
                activeOpacity={0.85}
              >
                <View style={[styles.attachIconCircle, { backgroundColor: 'rgba(99, 102, 241, 0.16)' }]}>
                  <Text style={styles.attachTileEmoji}>📊</Text>
                </View>
                <Text style={[styles.attachTileLabel, { color: palette.inkPrimary }]}>
                  {isRtl ? 'استطلاع' : 'Poll'}
                </Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* Clean Regular Photo Camera Modal (Sends standard permanent photo, NOT ephemeral snap) */}
      <Modal
        visible={cameraModalOpen}
        animationType="slide"
        onRequestClose={() => setCameraModalOpen(false)}
      >
        <View style={styles.regularCameraRoot}>
          <View style={styles.regularCameraTopBar}>
            <TouchableOpacity
              style={styles.regularCameraBtn}
              onPress={() => setCameraModalOpen(false)}
            >
              <Text style={styles.regularCameraBtnText}>✕</Text>
            </TouchableOpacity>
            <Text style={styles.regularCameraTitle}>
              {isRtl ? `إرسال صورة • ${chat.title}` : `Photo · ${chat.title}`}
            </Text>
            <View style={styles.regularCameraRightRow}>
              <TouchableOpacity
                style={[styles.regularCameraBtn, cameraFlash === 'on' && styles.regularCameraBtnActive]}
                onPress={() => setCameraFlash((f) => (f === 'off' ? 'on' : 'off'))}
              >
                <Text style={styles.regularCameraBtnText}>⚡</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.regularCameraBtn}
                onPress={() => setCameraFacing((f) => (f === 'back' ? 'front' : 'back'))}
              >
                <Text style={styles.regularCameraBtnText}>🔄</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.regularCameraViewport}>
            {CameraViewComp && cameraGranted ? (
              <CameraViewComp
                ref={photoCamRef}
                style={styles.regularCameraView}
                facing={cameraFacing}
                flash={cameraFlash}
              />
            ) : (
              <View style={styles.regularCameraCenter}>
                <Text style={styles.regularCameraPermTitle}>
                  {isRtl ? 'مطلوب إذن الكاميرا' : 'Camera Permission Needed'}
                </Text>
                <TouchableOpacity
                  style={styles.regularCameraAllowBtn}
                  onPress={() => void ensureRegularCameraPermission()}
                >
                  <Text style={styles.regularCameraAllowText}>
                    {isRtl ? 'تفعيل الكاميرا' : 'Allow Camera'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          <View
            style={[
              styles.regularCameraFooter,
              { paddingBottom: Math.max(18, navBarInset + 10) },
            ]}
          >
            <TextInput
              style={[styles.regularCameraCaption, isRtl && styles.inputRtl]}
              value={cameraCaption}
              onChangeText={setCameraCaption}
              placeholder={isRtl ? 'أضف وصفاً للصورة...' : 'Add a caption...'}
              placeholderTextColor="#94A3B8"
              maxLength={240}
            />
            <TouchableOpacity
              style={styles.regularShutterOuter}
              onPress={() => void handleCaptureAndSendRegularPhoto()}
              disabled={capturingPhoto || !cameraGranted}
              activeOpacity={0.85}
            >
              <View style={styles.regularShutterInner}>
                {capturingPhoto ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <HalaLensIcon size={24} color="#FFFFFF" accentColor="#F5C451" />
                )}
              </View>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Long-Press Message Actions & Reactions Bottom Sheet */}
      <Modal
        visible={Boolean(actionTarget)}
        animationType="fade"
        transparent
        onRequestClose={() => setActionTarget(null)}
      >
        <TouchableOpacity
          style={[styles.sheetBackdrop, { backgroundColor: palette.overlayBg }]}
          activeOpacity={1}
          onPress={() => setActionTarget(null)}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={[
              styles.actionSheet,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
                paddingBottom: Math.max(24, navBarInset + 12),
              },
            ]}
            onPress={() => {}}
          >
            <View style={[styles.sheetHandle, { backgroundColor: palette.border }]} />
            <View style={styles.reactionBar}>
              {(prefs.reactionEmojis.length > 0 ? prefs.reactionEmojis : QUICK_REACTIONS).map(
                (emoji) => (
                  <TouchableOpacity
                    key={emoji}
                    style={[styles.reactionCircle, { backgroundColor: palette.inputBg }]}
                    onPress={() => void handleReact(emoji)}
                  >
                    <Text style={styles.reactionEmoji}>{emoji}</Text>
                  </TouchableOpacity>
                )
              )}
            </View>

            <TouchableOpacity
              style={[styles.sheetRow, { backgroundColor: palette.inputBg }]}
              onPress={() => {
                const target = actionTarget;
                setActionTarget(null);
                if (target) startReplyToMessage(target);
              }}
            >
              <Text style={[styles.sheetRowText, { color: palette.inkPrimary }]}>
                ↩ {isRtl ? 'رد على الرسالة' : 'Reply'}
              </Text>
            </TouchableOpacity>

            {actionTarget?.type === 'text' && (
              <TouchableOpacity
                style={[styles.sheetRow, { backgroundColor: palette.inputBg }]}
                onPress={() => {
                  const target = actionTarget;
                  setActionTarget(null);
                  if (target) {
                    const txt = extractReplyParts(
                      target.plaintext_cache || target.ciphertext || ''
                    ).body;
                    void Share.share({ message: txt }).catch(() => {});
                  }
                }}
              >
                <Text style={[styles.sheetRowText, { color: palette.inkPrimary }]}>
                  📤 {isRtl ? 'مشاركة النص' : 'Share / Copy Text'}
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.sheetRow, { backgroundColor: palette.inputBg }]}
              onPress={() => void handleDeleteForMe()}
            >
              <Text style={[styles.sheetRowText, { color: palette.danger }]}>
                🗑️ {isRtl ? 'حذف لدي فقط' : 'Delete for me'}
              </Text>
            </TouchableOpacity>

            {actionTarget?.sender_id === uid && (
              <TouchableOpacity
                style={[styles.sheetRow, { backgroundColor: palette.dangerSoft }]}
                onPress={() => void handleDeleteForEveryone()}
              >
                <Text style={[styles.sheetRowText, { color: palette.danger }]}>
                  🚫 {isRtl ? 'حذف لدى الجميع' : 'Delete for everyone'}
                </Text>
              </TouchableOpacity>
            )}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* WhatsApp-Style Interactive Location Preview Map Modal */}
      <Modal
        visible={locationPickerModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setLocationPickerModalOpen(false)}
      >
        <TouchableOpacity
          style={[styles.sheetBackdrop, { backgroundColor: palette.overlayBg }]}
          activeOpacity={1}
          onPress={() => setLocationPickerModalOpen(false)}
        >
          <View
            style={[
              styles.locationMapModalCard,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
                paddingBottom: Math.max(24, navBarInset + 14),
              },
            ]}
          >
            <View style={[styles.sheetHandle, { backgroundColor: palette.border }]} />
            <Text style={[styles.pollModalTitle, { color: palette.inkPrimary }]}>
              {isRtl ? '📍 إرسال الموقع الحالي' : '📍 Share Live Location Pin'}
            </Text>
            <Text style={[styles.locationMapModalSub, { color: palette.inkSecondary }]}>
              {pickedLocationPin.label} ({pickedLocationPin.lat.toFixed(4)}°, {pickedLocationPin.lng.toFixed(4)}°)
            </Text>

            <View style={[styles.mapPreviewBox, { borderColor: palette.border, backgroundColor: palette.inputBg }]}>
              <View style={[styles.mapPreviewRadarOuter, { borderColor: palette.primary }]}>
                <View style={[styles.mapPreviewRadarInner, { backgroundColor: palette.primary }]}>
                  <Text style={{ fontSize: 22 }}>📍</Text>
                </View>
              </View>
              <Text style={[styles.mapPreviewCity, { color: palette.inkPrimary }]}>
                {pickedLocationPin.label}
              </Text>
              <Text style={[styles.mapPreviewCoords, { color: palette.primaryTintText }]}>
                {isRtl ? 'جاهز للمشاركة الآمنة' : 'Ready for secure dispatch'}
              </Text>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.cityPresetScroll}
            >
              {PRAYER_CITY_PRESETS.map((c) => {
                const active = Math.abs(c.lat - pickedLocationPin.lat) < 0.01;
                return (
                  <TouchableOpacity
                    key={c.id}
                    style={[
                      styles.cityPresetChip,
                      active
                        ? { backgroundColor: palette.primary, borderColor: palette.primary }
                        : { backgroundColor: palette.inputBg, borderColor: palette.border },
                    ]}
                    onPress={() =>
                      setPickedLocationPin({
                        lat: c.lat,
                        lng: c.lng,
                        label: isRtl ? c.nameAr : c.nameEn,
                      })
                    }
                  >
                    <Text
                      style={[
                        styles.cityPresetChipText,
                        { color: active ? '#FFFFFF' : palette.inkPrimary },
                      ]}
                    >
                      {isRtl ? c.nameAr : c.nameEn}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <TouchableOpacity
              style={[styles.confirmLocationBtn, { backgroundColor: palette.primary }]}
              onPress={() => void handleConfirmAndSendLocation()}
              activeOpacity={0.85}
            >
              <Text style={styles.confirmLocationText}>
                {isRtl ? `📍 إرسال موقع ${pickedLocationPin.label}` : `📍 Send Location Pin`}
              </Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Themed Poll Creator Modal */}
      <Modal
        visible={pollModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setPollModalOpen(false)}
      >
        <View style={[styles.modalOverlay, { backgroundColor: palette.overlayBg }]}>
          <View
            style={[
              styles.pollModalCard,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.pollModalTitle, { color: palette.inkPrimary }]}>
              {isRtl ? '📊 إنشاء تصويت' : '📊 Create Chat Poll'}
            </Text>
            <TextInput
              style={[
                styles.pollInput,
                { backgroundColor: palette.inputBg, color: palette.inkPrimary },
                isRtl && styles.inputRtl,
              ]}
              value={pollQuestion}
              onChangeText={setPollQuestion}
              placeholder={isRtl ? 'السؤال...' : 'Ask a question...'}
              placeholderTextColor={palette.inkMuted}
              maxLength={120}
            />
            <TextInput
              style={[
                styles.pollInput,
                { backgroundColor: palette.inputBg, color: palette.inkPrimary },
                isRtl && styles.inputRtl,
              ]}
              value={pollOptionA}
              onChangeText={setPollOptionA}
              placeholder={isRtl ? 'الخيار الأول' : 'Option 1'}
              placeholderTextColor={palette.inkMuted}
              maxLength={120}
            />
            <TextInput
              style={[
                styles.pollInput,
                { backgroundColor: palette.inputBg, color: palette.inkPrimary },
                isRtl && styles.inputRtl,
              ]}
              value={pollOptionB}
              onChangeText={setPollOptionB}
              placeholder={isRtl ? 'الخيار الثاني' : 'Option 2'}
              placeholderTextColor={palette.inkMuted}
              maxLength={120}
            />
            <View style={styles.pollActionRow}>
              <TouchableOpacity
                style={[styles.pollCancelBtn, { backgroundColor: palette.inputBg }]}
                onPress={() => setPollModalOpen(false)}
              >
                <Text style={[styles.pollCancelText, { color: palette.inkSecondary }]}>
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.pollSubmitBtn, { backgroundColor: palette.primary }]}
                onPress={() => void handleCreatePoll()}
              >
                <Text style={styles.pollSubmitText}>{isRtl ? 'نشر التصويت' : 'Send Poll'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Full-Screen Decrypted Photo Lightbox */}
      <Modal
        visible={Boolean(lightboxUri)}
        animationType="fade"
        transparent
        onRequestClose={() => setLightboxUri(null)}
      >
        <View style={styles.lightboxOverlay}>
          <TouchableOpacity style={styles.lightboxClose} onPress={() => setLightboxUri(null)}>
            <Text style={styles.lightboxCloseText}>✕</Text>
          </TouchableOpacity>
          {lightboxUri && (
            <Image
              source={{ uri: lightboxUri }}
              style={styles.lightboxImg}
              resizeMode="contain"
            />
          )}
        </View>
      </Modal>

      {/* Timed Encrypted Photo Viewer (compatibility for past ephemeral snaps) */}
      <Modal
        visible={Boolean(activeSnap)}
        animationType="fade"
        transparent
        onRequestClose={() => void handleCloseAndBurnSnap()}
      >
        <View style={styles.glimpseModalRoot}>
          <View style={styles.glimpseProgressTrack}>
            <View style={[styles.glimpseProgressFill, { width: `${progressPct}%` }]} />
          </View>

          <View style={styles.glimpseModalTop}>
            <View style={styles.glimpseBadge}>
              <Text style={styles.glimpseBadgeGlyph}>📷</Text>
              <Text style={styles.glimpseBadgeText}>
                {isRtl ? `صورة مؤقتة • ${snapSecondsLeft}ث` : `Timed Photo • ${snapSecondsLeft}s`}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.glimpseCloseBtn}
              onPress={() => void handleCloseAndBurnSnap()}
            >
              <Text style={styles.glimpseCloseText}>
                {isRtl ? 'إغلاق' : 'Close'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.glimpseMediaStage}>
            {activeSnapLoading ? (
              <View style={styles.glimpseStageCenter}>
                <ActivityIndicator size="large" color="#F5C451" />
                <Text style={styles.glimpseStageLabel}>
                  {isRtl ? 'جاري فك تشفير الصورة...' : 'Decrypting photo...'}
                </Text>
              </View>
            ) : activeSnapUri ? (
              <Image
                source={{ uri: activeSnapUri }}
                style={styles.glimpseFullImg}
                resizeMode="contain"
              />
            ) : (
              <View style={styles.glimpseStageCenter}>
                <Text style={styles.glimpseStageGlyph}>📷</Text>
                <Text style={styles.glimpseStageLabel}>
                  {isRtl
                    ? 'تعذر فك تشفير الصورة بمفتاح الجلسة الحالي.'
                    : 'Unable to decrypt photo with current session key.'}
                </Text>
              </View>
            )}

            {Boolean(activeSnapRich?.caption) && (
              <View style={styles.glimpseCaptionBanner}>
                <Text style={styles.glimpseCaptionText}>{activeSnapRich?.caption}</Text>
              </View>
            )}
          </View>
        </View>
      </Modal>
      </KeyboardAvoidingView>

      {reactionBurstEmoji && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.reactionBurstPill,
            {
              backgroundColor: palette.surface,
              borderColor: palette.gold,
              opacity: reactionBurstAnim,
              transform: [
                {
                  scale: reactionBurstAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.6, 1.25],
                  }),
                },
                {
                  translateY: reactionBurstAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [12, -24],
                  }),
                },
              ],
            },
          ]}
        >
          <Text style={styles.reactionBurstText}>{reactionBurstEmoji}</Text>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  listFlex: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  headerAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerAvatarText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  headerInfo: {
    flex: 1,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    flexShrink: 1,
  },
  streakPill: {
    backgroundColor: 'rgba(245,196,81,0.22)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  streakBadge: {
    color: '#FDE68A',
    fontSize: 11,
    fontWeight: '800',
  },
  headerSub: {
    fontSize: 11,
    marginTop: 1,
    fontWeight: '600',
  },
  callHeaderBtns: {
    flexDirection: 'row',
    gap: 6,
  },
  callIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callIconText: {
    fontSize: 15,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
    borderBottomWidth: 1,
  },
  searchGlyph: {
    fontSize: 15,
  },
  searchInput: {
    flex: 1,
    height: 36,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 0,
    fontSize: 13.5,
  },
  searchNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  searchCountText: {
    fontSize: 12,
    fontWeight: '700',
    marginRight: 4,
  },
  searchNavBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchNavGlyph: {
    fontSize: 11,
    fontWeight: '800',
  },
  alertBanner: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
  },
  alertBannerText: {
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  dismissTouch: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  alertDismiss: {
    fontWeight: '800',
    fontSize: 14,
  },
  errorBanner: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  errorText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 10,
    paddingVertical: 14,
  },
  loadOlderBtn: {
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1,
    marginVertical: 10,
  },
  loadOlderText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  dateSeparatorWrap: {
    alignItems: 'center',
    marginVertical: 10,
  },
  dateSeparatorPill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  dateSeparatorText: {
    fontSize: 11,
    fontWeight: '700',
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  emptyPill: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 14,
    maxWidth: 320,
  },
  emptyText: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
    fontWeight: '500',
  },
  msgRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    gap: 6,
  },
  msgRowMine: {
    justifyContent: 'flex-end',
  },
  msgRowPeer: {
    justifyContent: 'flex-start',
  },
  inlineReplyBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.78,
  },
  inlineReplyGlyph: {
    fontSize: 13,
    fontWeight: '800',
  },
  bubble: {
    maxWidth: '78%',
    borderRadius: 18,
    paddingHorizontal: 13,
    paddingVertical: 9,
    position: 'relative',
  },
  bubbleMine: {
    borderBottomRightRadius: 4,
  },
  bubblePeer: {
    borderBottomLeftRadius: 4,
    borderWidth: 1,
  },
  bubbleMatched: {
    borderWidth: 1.5,
    borderColor: '#2DD4BF',
  },
  bubbleFocusedMatch: {
    borderWidth: 2.5,
    borderColor: '#F5C451',
  },
  quotedBlock: {
    borderLeftWidth: 3,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
    marginBottom: 6,
  },
  quotedLabel: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  quotedText: {
    fontSize: 12,
    marginTop: 1,
  },
  msgText: {
    fontSize: 14.5,
    lineHeight: 21,
  },
  deletedText: {
    fontSize: 13,
    fontStyle: 'italic',
  },
  glimpseSealCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#061B1A',
    borderRadius: 14,
    padding: 10,
    gap: 10,
    borderWidth: 1,
    borderColor: '#F5C451',
    minWidth: 215,
  },
  glimpseSealOrb: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(8, 127, 117, 0.35)',
    borderWidth: 1.5,
    borderColor: '#F5C451',
    alignItems: 'center',
    justifyContent: 'center',
  },
  glimpseSealGlyph: {
    color: '#F5C451',
    fontSize: 17,
    fontWeight: '800',
  },
  glimpseSealBody: {
    flex: 1,
  },
  glimpseSealTitle: {
    color: '#F8FAFC',
    fontSize: 13.5,
    fontWeight: '800',
  },
  glimpseSealSub: {
    color: '#99F6E4',
    fontSize: 11.5,
    marginTop: 2,
  },
  glimpseTimerBadge: {
    backgroundColor: 'rgba(245, 196, 81, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
  },
  glimpseTimerText: {
    color: '#F5C451',
    fontSize: 11,
    fontWeight: '800',
  },
  glimpseBurnedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 2,
  },
  glimpseBurnedGlyph: {
    color: '#94A3B8',
    fontSize: 13,
  },
  glimpseBurnedText: {
    fontSize: 13,
    fontStyle: 'italic',
  },
  mediaWrap: {
    gap: 6,
  },
  chatImage: {
    width: 224,
    height: 224,
    borderRadius: 12,
    backgroundColor: '#0F172A',
  },
  mediaPlaceholder: {
    width: 210,
    height: 110,
    borderRadius: 12,
    backgroundColor: 'rgba(15, 23, 42, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: 12,
  },
  mediaPlaceholderIcon: {
    fontSize: 26,
  },
  mediaPlaceholderText: {
    color: '#CBD5E1',
    fontSize: 11.5,
    textAlign: 'center',
    fontWeight: '600',
  },
  mediaCaption: {
    fontSize: 13.5,
    lineHeight: 19,
  },
  stickerImg: {
    width: 136,
    height: 136,
  },
  voiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 190,
    paddingVertical: 2,
  },
  voicePlayBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  voicePlayGlyph: {
    fontSize: 14,
    fontWeight: '800',
  },
  voiceWaveWrap: {
    flex: 1,
    gap: 4,
  },
  voiceWaveBars: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 24,
  },
  voiceBar: {
    width: 3.5,
    borderRadius: 2,
  },
  voiceDurationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  voiceDuration: {
    fontSize: 11,
    fontWeight: '700',
  },
  reactionBurstPill: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: 92,
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 10,
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  reactionBurstText: {
    fontSize: 28,
  },
  fileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 190,
  },
  fileIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileIcon: {
    fontSize: 20,
  },
  fileTitle: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  fileMeta: {
    fontSize: 11.5,
    marginTop: 2,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  timeText: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  statusText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  reactionPill: {
    alignSelf: 'flex-start',
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
    borderWidth: 1,
  },
  reactionText: {
    fontSize: 12,
  },
  uploadBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderTopWidth: 1,
  },
  uploadBarText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
  },
  uploadPctText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderTopWidth: 1,
    gap: 10,
  },
  replyAccent: {
    width: 3.5,
    height: 32,
    borderRadius: 2,
  },
  replyTitle: {
    fontSize: 12,
    fontWeight: '800',
  },
  replyPreview: {
    fontSize: 12.5,
    marginTop: 1,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
    borderTopWidth: 1,
  },
  attachPlusBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachPlusGlyph: {
    fontSize: 23,
    fontWeight: '700',
    lineHeight: 25,
  },
  inputShell: {
    flex: 1,
    minHeight: 42,
    maxHeight: 118,
    borderRadius: 21,
    borderWidth: 1,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  input: {
    minHeight: 40,
    maxHeight: 112,
    paddingTop: 9,
    paddingBottom: 9,
    fontSize: 15,
    lineHeight: 20,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  inputRtl: {
    textAlign: 'right',
  },
  sendBtn: {
    paddingHorizontal: 16,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    opacity: 0.45,
  },
  sendText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  actionSheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 24,
    gap: 10,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 4,
  },
  sheetHeaderTitle: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 4,
  },
  attachGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'space-between',
  },
  attachTile: {
    width: '31%',
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 8,
  },
  attachIconCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachTileEmoji: {
    fontSize: 22,
  },
  attachTileLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  regularCameraRoot: {
    flex: 1,
    backgroundColor: '#030A0D',
    paddingTop: Platform.OS === 'android' ? 32 : 48,
  },
  regularCameraTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 10,
    gap: 8,
  },
  regularCameraBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  regularCameraBtnActive: {
    backgroundColor: 'rgba(245,196,81,0.35)',
    borderWidth: 1,
    borderColor: '#F5C451',
  },
  regularCameraBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  regularCameraTitle: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
    textAlign: 'center',
  },
  regularCameraRightRow: {
    flexDirection: 'row',
    gap: 6,
  },
  regularCameraViewport: {
    flex: 1,
    marginHorizontal: 10,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#0A171D',
  },
  regularCameraView: {
    flex: 1,
  },
  regularCameraCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    padding: 24,
  },
  regularCameraPermTitle: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '800',
  },
  regularCameraAllowBtn: {
    backgroundColor: '#087F75',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 14,
  },
  regularCameraAllowText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  regularCameraFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 12,
  },
  regularCameraCaption: {
    flex: 1,
    height: 46,
    backgroundColor: '#0D1D25',
    borderRadius: 23,
    borderWidth: 1,
    borderColor: '#1B333F',
    paddingHorizontal: 16,
    color: '#F8FAFC',
    fontSize: 14,
  },
  regularShutterOuter: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 3,
    borderColor: '#F5C451',
    alignItems: 'center',
    justifyContent: 'center',
  },
  regularShutterInner: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#087F75',
    alignItems: 'center',
    justifyContent: 'center',
  },
  regularShutterGlyph: {
    fontSize: 21,
  },
  reactionBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  reactionCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reactionEmoji: {
    fontSize: 22,
  },
  sheetRow: {
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 14,
  },
  sheetRowText: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  pollModalCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 20,
    gap: 11,
  },
  pollModalTitle: {
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 2,
  },
  pollInput: {
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14.5,
  },
  pollActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 6,
  },
  pollCancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 12,
  },
  pollCancelText: {
    fontWeight: '700',
    fontSize: 13.5,
  },
  pollSubmitBtn: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 12,
  },
  pollSubmitText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 13.5,
  },
  lightboxOverlay: {
    flex: 1,
    backgroundColor: 'rgba(2, 8, 12, 0.96)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  lightboxClose: {
    position: 'absolute',
    top: 44,
    right: 20,
    zIndex: 10,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightboxCloseText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
  },
  lightboxImg: {
    width: '94%',
    height: '80%',
  },
  glimpseModalRoot: {
    flex: 1,
    backgroundColor: '#030A0D',
    paddingTop: Platform.OS === 'android' ? 28 : 48,
    paddingBottom: 24,
    paddingHorizontal: 14,
  },
  glimpseProgressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.14)',
    overflow: 'hidden',
    marginBottom: 14,
  },
  glimpseProgressFill: {
    height: '100%',
    backgroundColor: '#F5C451',
    borderRadius: 2,
  },
  glimpseModalTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  glimpseBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(8, 127, 117, 0.28)',
    borderWidth: 1,
    borderColor: '#F5C451',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
  },
  glimpseBadgeGlyph: {
    color: '#F5C451',
    fontSize: 14,
    fontWeight: '800',
  },
  glimpseBadgeText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  glimpseCloseBtn: {
    backgroundColor: '#E11D48',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
  },
  glimpseCloseText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
  glimpseMediaStage: {
    flex: 1,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#08161C',
    borderWidth: 1,
    borderColor: '#16303A',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  glimpseFullImg: {
    width: '100%',
    height: '100%',
  },
  glimpseStageCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  glimpseStageGlyph: {
    color: '#F5C451',
    fontSize: 44,
  },
  glimpseStageLabel: {
    color: '#CBD5E1',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  glimpseCaptionBanner: {
    position: 'absolute',
    bottom: 18,
    left: 16,
    right: 16,
    backgroundColor: 'rgba(3, 10, 13, 0.78)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: 'rgba(245, 196, 81, 0.35)',
  },
  glimpseCaptionText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  pollBox: {
    gap: 7,
    minWidth: 210,
  },
  pollQuestion: {
    fontSize: 14.5,
    fontWeight: '800',
    marginBottom: 4,
  },
  pollOptionBtn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderWidth: 1,
  },
  pollOptionText: {
    fontSize: 13.5,
    fontWeight: '600',
    flex: 1,
  },
  pollVoteCount: {
    fontSize: 12.5,
    fontWeight: '800',
    marginLeft: 8,
  },
  locationBox: {
    minWidth: 190,
    gap: 4,
    paddingVertical: 2,
  },
  locationCoords: {
    fontSize: 12,
    fontWeight: '600',
  },
  locationMapModalCard: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 12,
    gap: 12,
  },
  locationMapModalSub: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  mapPreviewBox: {
    height: 150,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  mapPreviewRadarOuter: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8,127,117,0.12)',
  },
  mapPreviewRadarInner: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapPreviewCity: {
    fontSize: 15,
    fontWeight: '800',
  },
  mapPreviewCoords: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  cityPresetScroll: {
    gap: 8,
    paddingVertical: 4,
  },
  cityPresetChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  cityPresetChipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  confirmLocationBtn: {
    minHeight: 50,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  confirmLocationText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
});

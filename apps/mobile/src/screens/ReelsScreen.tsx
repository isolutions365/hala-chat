import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import type {
  ReelCommentItem,
  SpotlightReelItem,
  SuperAppSocialService,
} from '../social/superAppSocialService';
import type { LocalChatRow, LocalChatRepository } from '../storage/sqliteRepo';
import { ReelStudioModal } from './ReelStudioModal';

interface ReelsScreenProps {
  uid: string;
  senderName?: string;
  isRtl: boolean;
  socialService: SuperAppSocialService;
  chats?: LocalChatRow[];
  repo?: LocalChatRepository;
  openStudioNonce?: number;
  onSendReelToChat?: (chat: LocalChatRow, reel: SpotlightReelItem) => Promise<void>;
}

type ReelsFeedTab = 'for_you' | 'trending' | 'saved' | 'mine';
const PLAYBACK_SPEEDS = [1, 1.5, 2, 0.5] as const;
const QUICK_COMMENT_CHIPS = ['🔥', '👏', '❤️', '😂', 'ماشاءالله', '😍'];
const FALLBACK_HEIGHT = Math.max(520, Dimensions.get('window').height - 120);

function formatCompactCount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(n));
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function formatRelativeAge(tsMs: number | undefined, isRtl: boolean): string {
  if (!tsMs) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
  if (diffSec < 60) return isRtl ? 'الآن' : 'Now';
  if (diffSec < 3600) {
    const m = Math.floor(diffSec / 60);
    return isRtl ? `منذ ${m} د` : `${m}m`;
  }
  if (diffSec < 86400) {
    const h = Math.floor(diffSec / 3600);
    return isRtl ? `منذ ${h} س` : `${h}h`;
  }
  const d = Math.floor(diffSec / 86400);
  return isRtl ? `منذ ${d} ي` : `${d}d`;
}

export function ReelsScreen({
  uid,
  senderName = 'Hala User',
  isRtl,
  socialService,
  chats = [],
  repo,
  openStudioNonce = 0,
  onSendReelToChat,
}: ReelsScreenProps): React.JSX.Element {
  const [reels, setReels] = useState<SpotlightReelItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedTab, setFeedTab] = useState<ReelsFeedTab>('for_you');
  const [activeIndex, setActiveIndex] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(FALLBACK_HEIGHT);

  // Pro playback & unique Hala Stage controls
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [holdBoost2x, setHoldBoost2x] = useState(false);
  const [cinemaMode, setCinemaMode] = useState(false);
  const [expandedCaptionId, setExpandedCaptionId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [progressMap, setProgressMap] = useState<
    Record<string, { current: number; duration: number }>
  >({});

  // Modals & sheets
  const [studioOpen, setStudioOpen] = useState(false);

  useEffect(() => {
    if (openStudioNonce > 0) {
      setStudioOpen(true);
    }
  }, [openStudioNonce]);
  const [commentsReel, setCommentsReel] = useState<SpotlightReelItem | null>(null);
  const [comments, setComments] = useState<ReelCommentItem[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [postingComment, setPostingComment] = useState(false);

  const [shareReel, setShareReel] = useState<SpotlightReelItem | null>(null);
  const [sentChatIds, setSentChatIds] = useState<Set<string>>(new Set());
  const [sendingChatId, setSendingChatId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SpotlightReelItem | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);

  const videoRefs = useRef<Map<string, any>>(new Map());
  const lastTapRef = useRef<number>(0);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrubberWidthRef = useRef<number>(Dimensions.get('window').width - 32);

  // Double-tap glowing Emerald-Gold Heart animation
  const heartScale = useRef(new Animated.Value(0)).current;
  const heartOpacity = useRef(new Animated.Value(0)).current;

  const VideoComp = useMemo(() => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('react-native-video');
      return (mod?.default || mod) as React.ComponentType<any>;
    } catch {
      return null;
    }
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastText(msg);
    setTimeout(() => {
      setToastText((curr) => (curr === msg ? null : curr));
    }, 2200);
  }, []);

  // Load locally saved bookmarks
  useEffect(() => {
    if (!repo) return;
    void repo
      .getPreference('saved_reels_v1')
      .then((raw) => {
        if (!raw) return;
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          setSavedIds(new Set(arr.map(String)));
        }
      })
      .catch(() => {});
  }, [repo]);

  const loadReels = useCallback(async () => {
    setLoading(true);
    try {
      const items = await socialService.fetchReels(uid, 40);
      setReels(items);
    } catch {
      setReels([]);
    } finally {
      setLoading(false);
    }
  }, [socialService, uid]);

  useEffect(() => {
    void loadReels();
  }, [loadReels]);

  const visibleReels = useMemo(() => {
    if (feedTab === 'trending') {
      return [...reels].sort(
        (a, b) =>
          b.likesCount + b.commentsCount * 2 - (a.likesCount + a.commentsCount * 2)
      );
    }
    if (feedTab === 'saved') {
      return reels.filter((r) => savedIds.has(r.id));
    }
    if (feedTab === 'mine') {
      return reels.filter((r) => r.authorId === uid);
    }
    return reels;
  }, [reels, feedTab, savedIds, uid]);

  useEffect(() => {
    setActiveIndex(0);
    setPaused(false);
  }, [feedTab]);

  const triggerHeartBurst = useCallback(() => {
    heartScale.setValue(0.4);
    heartOpacity.setValue(1);
    Animated.parallel([
      Animated.spring(heartScale, {
        toValue: 1.25,
        friction: 4,
        tension: 120,
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.delay(340),
        Animated.timing(heartOpacity, {
          toValue: 0,
          duration: 280,
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }, [heartScale, heartOpacity]);

  const handleToggleLike = useCallback(
    async (reel: SpotlightReelItem, forceLikeOnly = false) => {
      const prevLiked = Boolean(reel.likedByMe);
      if (forceLikeOnly && prevLiked) return;
      const optimisticLiked = !prevLiked;
      const optimisticCount = Math.max(0, reel.likesCount + (optimisticLiked ? 1 : -1));

      setReels((curr) =>
        curr.map((item) =>
          item.id === reel.id
            ? { ...item, likedByMe: optimisticLiked, likesCount: optimisticCount }
            : item
        )
      );

      try {
        const res = await socialService.toggleReelLike(
          reel.id,
          uid,
          prevLiked,
          reel.likesCount
        );
        setReels((curr) =>
          curr.map((item) =>
            item.id === reel.id
              ? { ...item, likedByMe: res.liked, likesCount: res.likesCount }
              : item
          )
        );
      } catch {
        // Revert cleanly on failure
        setReels((curr) =>
          curr.map((item) =>
            item.id === reel.id
              ? { ...item, likedByMe: prevLiked, likesCount: reel.likesCount }
              : item
          )
        );
      }
    },
    [socialService, uid]
  );

  const handleToggleBookmark = useCallback(
    (reelId: string) => {
      setSavedIds((prev) => {
        const next = new Set(prev);
        const nowSaved = !next.has(reelId);
        if (nowSaved) next.add(reelId);
        else next.delete(reelId);
        if (repo) {
          void repo
            .setPreference('saved_reels_v1', JSON.stringify(Array.from(next)))
            .catch(() => {});
        }
        showToast(
          nowSaved
            ? isRtl
              ? 'تم الحفظ في مقاطعك المحفوظة 🔖'
              : 'Saved to your collection 🔖'
            : isRtl
              ? 'تمت الإزالة من المحفوظة'
              : 'Removed from saved'
        );
        return next;
      });
    },
    [repo, isRtl, showToast]
  );

  const handleStageTap = useCallback(
    (reel: SpotlightReelItem) => {
      if (holdBoost2x) return;
      const now = Date.now();
      if (now - lastTapRef.current < 270) {
        if (singleTapTimerRef.current) {
          clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        lastTapRef.current = 0;
        triggerHeartBurst();
        void handleToggleLike(reel, true);
        return;
      }
      lastTapRef.current = now;
      singleTapTimerRef.current = setTimeout(() => {
        singleTapTimerRef.current = null;
        setPaused((p) => !p);
      }, 250);
    },
    [holdBoost2x, triggerHeartBurst, handleToggleLike]
  );

  const openCommentsFor = useCallback(
    async (reel: SpotlightReelItem) => {
      setCommentsReel(reel);
      setComments([]);
      setCommentDraft('');
      setCommentsLoading(true);
      try {
        const list = await socialService.fetchReelComments(reel.id, 40);
        setComments(list);
      } catch {
        setComments([]);
      } finally {
        setCommentsLoading(false);
      }
    },
    [socialService]
  );

  const handlePostComment = useCallback(
    async (textOverride?: string) => {
      if (!commentsReel || postingComment) return;
      const clean = (textOverride ?? commentDraft).trim();
      if (!clean) return;
      setPostingComment(true);
      try {
        const res = await socialService.postReelComment({
          reelId: commentsReel.id,
          authorId: uid,
          authorName: senderName,
          text: clean,
        });
        if (res) {
          setComments((prev) => [res.comment, ...prev]);
          setCommentDraft('');
          setReels((curr) =>
            curr.map((r) =>
              r.id === commentsReel.id ? { ...r, commentsCount: res.commentsCount } : r
            )
          );
          setCommentsReel((curr) =>
            curr ? { ...curr, commentsCount: res.commentsCount } : curr
          );
        }
      } finally {
        setPostingComment(false);
      }
    },
    [commentsReel, postingComment, commentDraft, socialService, uid, senderName]
  );

  const handleDeleteComment = useCallback(
    async (commentId: string) => {
      if (!commentsReel) return;
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      try {
        const nextCount = await socialService.removeReelComment(commentsReel.id, commentId);
        if (typeof nextCount === 'number') {
          setReels((curr) =>
            curr.map((r) =>
              r.id === commentsReel.id ? { ...r, commentsCount: nextCount } : r
            )
          );
          setCommentsReel((curr) => (curr ? { ...curr, commentsCount: nextCount } : curr));
        }
      } catch {}
    },
    [commentsReel, socialService]
  );

  const handleSendToChat = useCallback(
    async (chat: LocalChatRow) => {
      if (!shareReel || !onSendReelToChat || sendingChatId) return;
      setSendingChatId(chat.id);
      try {
        await onSendReelToChat(chat, shareReel);
        setSentChatIds((prev) => new Set(prev).add(chat.id));
        showToast(
          isRtl
            ? `تم الإرسال إلى ${chat.title} ✓`
            : `Sent to ${chat.title} ✓`
        );
      } catch {
        showToast(isRtl ? 'تعذر الإرسال للمحادثة' : 'Could not send to chat');
      } finally {
        setSendingChatId(null);
      }
    },
    [shareReel, onSendReelToChat, sendingChatId, isRtl, showToast]
  );

  const handleConfirmDeleteReel = useCallback(async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    setDeleteTarget(null);
    setReels((curr) => curr.filter((r) => r.id !== id));
    try {
      await socialService.removeReel(id);
      showToast(isRtl ? 'تم حذف المقطع' : 'Reel deleted');
    } catch {
      void loadReels();
    }
  }, [deleteTarget, socialService, isRtl, showToast, loadReels]);

  const effectiveSpeed = holdBoost2x ? 2 : PLAYBACK_SPEEDS[speedIdx];

  const handleCycleSpeed = useCallback(() => {
    setSpeedIdx((prev) => {
      const next = (prev + 1) % PLAYBACK_SPEEDS.length;
      showToast(
        isRtl
          ? `سرعة التشغيل ${PLAYBACK_SPEEDS[next]}×`
          : `Playback speed ${PLAYBACK_SPEEDS[next]}×`
      );
      return next;
    });
  }, [isRtl, showToast]);

  const handleSeekBarTap = useCallback(
    (reelId: string, locationX: number) => {
      const prog = progressMap[reelId];
      if (!prog || prog.duration <= 0) return;
      const ratio = Math.max(0, Math.min(1, locationX / Math.max(1, scrubberWidthRef.current)));
      const targetSec = ratio * prog.duration;
      try {
        videoRefs.current.get(reelId)?.seek?.(targetSec);
        setProgressMap((prev) => ({
          ...prev,
          [reelId]: { ...prog, current: targetSec },
        }));
      } catch {}
    },
    [progressMap]
  );

  const feedTabs: Array<{ id: ReelsFeedTab; en: string; ar: string }> = [
    { id: 'for_you', en: 'For You', ar: 'لك' },
    { id: 'trending', en: 'Trending', ar: 'الرائج' },
    { id: 'saved', en: 'Saved', ar: 'المحفوظة' },
    { id: 'mine', en: 'Mine', ar: 'مقاطعي' },
  ];

  return (
    <View
      style={styles.container}
      onLayout={(ev) => {
        const h = Math.round(ev.nativeEvent.layout.height);
        if (h > 300 && Math.abs(h - viewportHeight) > 8) {
          setViewportHeight(h);
        }
      }}
    >
      {/* Full-Bleed Vertical Cinema Feed */}
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#F5C451" />
          <Text style={styles.loadingText}>
            {isRtl ? 'جاري تحميل أضواء هلا...' : 'Loading Hala Stage...'}
          </Text>
        </View>
      ) : (
        <FlatList
          data={visibleReels}
          keyExtractor={(item) => item.id}
          pagingEnabled
          snapToInterval={viewportHeight}
          snapToAlignment="start"
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          getItemLayout={(_data, index) => ({
            length: viewportHeight,
            offset: viewportHeight * index,
            index,
          })}
          onMomentumScrollEnd={(ev) => {
            const idx = Math.round(ev.nativeEvent.contentOffset.y / Math.max(1, viewportHeight));
            setActiveIndex(Math.max(0, idx));
            setPaused(false);
          }}
          contentContainerStyle={visibleReels.length === 0 ? styles.emptyContainer : undefined}
          ListEmptyComponent={
            <View style={styles.emptyCard}>
              <Text style={styles.emptyGlyph}>✦</Text>
              <Text style={styles.emptyTitle}>
                {feedTab === 'saved'
                  ? isRtl
                    ? 'لا توجد مقاطع محفوظة بعد'
                    : 'No saved Reels yet'
                  : feedTab === 'mine'
                    ? isRtl
                      ? 'لم تنشر أي مقطع بعد'
                      : 'You haven’t posted a Reel yet'
                    : isRtl
                      ? 'كن أول من يضيء أضواء هلا'
                      : 'Be the first on Hala Stage'}
              </Text>
              <Text style={styles.emptySub}>
                {feedTab === 'saved'
                  ? isRtl
                    ? 'اضغط على أيقونة الحفظ في أي مقطع للرجوع إليه لاحقاً.'
                    : 'Tap the bookmark icon on any Reel to build your personal collection.'
                  : isRtl
                    ? 'صوّر لحظتك بجودة عالية وشاركها مع مجتمع هلا في ثوانٍ.'
                    : 'Record a moment with live cinematic tones and share it with Hala in seconds.'}
              </Text>
              <View style={styles.emptyActionsRow}>
                <TouchableOpacity
                  style={styles.emptyCreateBtn}
                  onPress={() => setStudioOpen(true)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.emptyCreateBtnText}>
                    {isRtl ? '+ صوّر أول مقطع' : '+ Create Reel'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.emptyReloadBtn}
                  onPress={() => void loadReels()}
                  activeOpacity={0.85}
                >
                  <Text style={styles.emptyReloadText}>
                    {isRtl ? 'تحديث' : 'Refresh'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          }
          renderItem={({ item, index }) => {
            const isActive = index === activeIndex && !studioOpen;
            const isSaved = savedIds.has(item.id);
            const isMine = item.authorId === uid;
            const isExpanded = expandedCaptionId === item.id;
            const prog = progressMap[item.id] ?? { current: 0, duration: 0 };
            const pct =
              prog.duration > 0 ? Math.min(100, Math.max(0, (prog.current / prog.duration) * 100)) : 0;
            const displayName = item.authorName || 'Hala Creator';
            const ageText = formatRelativeAge(item.createdAtMs, isRtl);

            return (
              <View style={[styles.reelPage, { height: viewportHeight }]}>
                {/* Interactive Full-Bleed Video Surface */}
                <Pressable
                  style={StyleSheet.absoluteFillObject}
                  onPress={() => handleStageTap(item)}
                  onLongPress={() => setHoldBoost2x(true)}
                  onPressOut={() => {
                    if (holdBoost2x) setHoldBoost2x(false);
                  }}
                  delayLongPress={240}
                >
                  {VideoComp && item.videoUrl ? (
                    <VideoComp
                      ref={(ref: any) => {
                        if (ref) videoRefs.current.set(item.id, ref);
                        else videoRefs.current.delete(item.id);
                      }}
                      source={{ uri: item.videoUrl }}
                      poster={item.thumbnailUrl || undefined}
                      posterResizeMode="cover"
                      style={StyleSheet.absoluteFillObject}
                      resizeMode="cover"
                      repeat
                      muted={muted}
                      rate={effectiveSpeed}
                      paused={!isActive || paused}
                      progressUpdateInterval={250}
                      onProgress={(ev: { currentTime?: number; seekableDuration?: number }) => {
                        if (!isActive) return;
                        const cur = Number(ev?.currentTime ?? 0);
                        const dur = Number(ev?.seekableDuration ?? 0);
                        setProgressMap((prev) => ({
                          ...prev,
                          [item.id]: {
                            current: cur,
                            duration: dur > 0 ? dur : prev[item.id]?.duration ?? 0,
                          },
                        }));
                      }}
                    />
                  ) : (
                    <View style={styles.videoFallback}>
                      <Text style={styles.fallbackEmoji}>🎬</Text>
                      <Text style={styles.fallbackTitle}>{displayName}</Text>
                    </View>
                  )}

                  {/* Measured Bottom Contrast Scrim */}
                  {!cinemaMode && (
                    <View pointerEvents="none" style={styles.bottomScrim} />
                  )}

                  {/* Center Pause Indicator */}
                  {isActive && paused && (
                    <View pointerEvents="none" style={styles.centerOverlay}>
                      <View style={styles.pauseCircle}>
                        <Text style={styles.pauseGlyph}>▶</Text>
                      </View>
                    </View>
                  )}

                  {/* Double-Tap Glowing Heart Burst */}
                  {isActive && (
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.centerOverlay,
                        {
                          opacity: heartOpacity,
                          transform: [{ scale: heartScale }],
                        },
                      ]}
                    >
                      <Text style={styles.burstHeart}>❤️</Text>
                    </Animated.View>
                  )}
                </Pressable>

                {/* Live 2× Hold Boost Indicator */}
                {isActive && holdBoost2x && (
                  <View pointerEvents="none" style={styles.boostIndicator}>
                    <Text style={styles.boostText}>
                      {isRtl ? '⚡ سرعة مضاعفة 2×' : '⚡ 2× Speed Boost'}
                    </Text>
                  </View>
                )}

                {/* Cinema Mode Exit Button */}
                {cinemaMode ? (
                  <TouchableOpacity
                    style={styles.cinemaExitBtn}
                    onPress={() => setCinemaMode(false)}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.cinemaExitText}>
                      {isRtl ? '👁 إظهار الأدوات' : '👁 Show UI'}
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <>
                    {/* Right-Side Thumb-Zone Action Rail */}
                    <View style={[styles.actionRail, isRtl && styles.actionRailRtl]}>
                      {/* Like */}
                      <TouchableOpacity
                        style={styles.railBtn}
                        onPress={() => void handleToggleLike(item)}
                        activeOpacity={0.8}
                      >
                        <View
                          style={[
                            styles.railCircle,
                            item.likedByMe && styles.railCircleLiked,
                          ]}
                        >
                          <Text style={styles.railIcon}>{item.likedByMe ? '❤️' : '🤍'}</Text>
                        </View>
                        <Text style={styles.railCount}>{formatCompactCount(item.likesCount)}</Text>
                      </TouchableOpacity>

                      {/* Comments */}
                      <TouchableOpacity
                        style={styles.railBtn}
                        onPress={() => void openCommentsFor(item)}
                        activeOpacity={0.8}
                      >
                        <View style={styles.railCircle}>
                          <Text style={styles.railIcon}>💬</Text>
                        </View>
                        <Text style={styles.railCount}>
                          {formatCompactCount(item.commentsCount)}
                        </Text>
                      </TouchableOpacity>

                      {/* Send directly to Hala Chat */}
                      {onSendReelToChat && (
                        <TouchableOpacity
                          style={styles.railBtn}
                          onPress={() => {
                            setSentChatIds(new Set());
                            setShareReel(item);
                          }}
                          activeOpacity={0.8}
                        >
                          <View style={styles.railCircle}>
                            <Text style={styles.railIcon}>✈️</Text>
                          </View>
                          <Text style={styles.railCount}>{isRtl ? 'إرسال' : 'Send'}</Text>
                        </TouchableOpacity>
                      )}

                      {/* Bookmark / Save */}
                      <TouchableOpacity
                        style={styles.railBtn}
                        onPress={() => handleToggleBookmark(item.id)}
                        activeOpacity={0.8}
                      >
                        <View style={[styles.railCircle, isSaved && styles.railCircleGold]}>
                          <Text style={styles.railIcon}>{isSaved ? '🔖' : '🏷️'}</Text>
                        </View>
                        <Text style={styles.railCount}>
                          {isSaved ? (isRtl ? 'محفوظ' : 'Saved') : isRtl ? 'حفظ' : 'Save'}
                        </Text>
                      </TouchableOpacity>

                      {/* 1-Tap Playback Speed */}
                      <TouchableOpacity
                        style={styles.railBtn}
                        onPress={handleCycleSpeed}
                        activeOpacity={0.8}
                      >
                        <View
                          style={[
                            styles.railCircle,
                            effectiveSpeed !== 1 && styles.railCircleEmerald,
                          ]}
                        >
                          <Text style={styles.speedLabel}>{effectiveSpeed}×</Text>
                        </View>
                      </TouchableOpacity>

                      {/* 1-Tap Cinema Mode */}
                      <TouchableOpacity
                        style={styles.railBtn}
                        onPress={() => setCinemaMode(true)}
                        activeOpacity={0.8}
                      >
                        <View style={styles.railCircle}>
                          <Text style={styles.railIcon}>👁</Text>
                        </View>
                      </TouchableOpacity>

                      {/* Delete Own Reel */}
                      {isMine && (
                        <TouchableOpacity
                          style={styles.railBtn}
                          onPress={() => setDeleteTarget(item)}
                          activeOpacity={0.8}
                        >
                          <View style={styles.railCircle}>
                            <Text style={styles.railIcon}>🗑️</Text>
                          </View>
                        </TouchableOpacity>
                      )}
                    </View>

                    {/* Bottom Creator Info + Interactive Timeline Scrubber */}
                    <View style={styles.bottomDock}>
                      <View
                        style={[
                          styles.creatorRow,
                          isRtl ? { paddingLeft: 74 } : { paddingRight: 74 },
                        ]}
                      >
                        <View style={styles.creatorAvatar}>
                          {item.authorAvatar ? (
                            <Image
                              source={{ uri: item.authorAvatar }}
                              style={styles.creatorAvatarImg}
                            />
                          ) : (
                            <Text style={styles.creatorAvatarInitial}>
                              {displayName.slice(0, 1).toUpperCase()}
                            </Text>
                          )}
                        </View>
                        <View style={styles.creatorMetaCol}>
                          <View style={styles.creatorNameLine}>
                            <Text style={styles.creatorName} numberOfLines={1}>
                              {displayName}
                            </Text>
                            {ageText ? (
                              <Text style={styles.creatorAge}>· {ageText}</Text>
                            ) : null}
                          </View>
                          <TouchableOpacity
                            onPress={() =>
                              setExpandedCaptionId((curr) => (curr === item.id ? null : item.id))
                            }
                            activeOpacity={0.85}
                          >
                            <Text
                              style={styles.captionText}
                              numberOfLines={isExpanded ? 8 : 2}
                            >
                              {item.caption || (isRtl ? 'مقطع على أضواء هلا' : 'Hala Stage moment')}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </View>

                      {/* Interactive Timeline Scrubber + Mute + Time */}
                      <View style={styles.scrubberRow}>
                        <TouchableOpacity
                          style={styles.muteBtn}
                          onPress={() => setMuted((m) => !m)}
                          activeOpacity={0.8}
                        >
                          <Text style={styles.muteGlyph}>{muted ? '🔇' : '🔊'}</Text>
                        </TouchableOpacity>

                        <Pressable
                          style={styles.scrubberTouch}
                          onLayout={(ev) => {
                            scrubberWidthRef.current = ev.nativeEvent.layout.width;
                          }}
                          onPress={(ev) =>
                            handleSeekBarTap(item.id, ev.nativeEvent.locationX)
                          }
                        >
                          <View style={styles.scrubberTrack}>
                            <View style={[styles.scrubberFill, { width: `${pct}%` }]} />
                          </View>
                        </Pressable>

                        <Text style={styles.timeCode}>
                          {formatSec(prog.current)}
                          {prog.duration > 0 ? ` / ${formatSec(prog.duration)}` : ''}
                        </Text>
                      </View>
                    </View>
                  </>
                )}
              </View>
            );
          }}
        />
      )}

      {/* Floating Minimal Top Bar (Hidden in Cinema Mode) */}
      {!cinemaMode && (
        <View pointerEvents="box-none" style={styles.floatingTopBar}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabsRow}
          >
            {feedTabs.map((tab) => {
              const active = feedTab === tab.id;
              return (
                <TouchableOpacity
                  key={tab.id}
                  style={styles.tabBtn}
                  onPress={() => setFeedTab(tab.id)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
                    {isRtl ? tab.ar : tab.en}
                  </Text>
                  {active && <View style={styles.tabUnderline} />}
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <TouchableOpacity
            style={styles.createTopBtn}
            onPress={() => setStudioOpen(true)}
            activeOpacity={0.85}
          >
            <Text style={styles.createTopBtnText}>{isRtl ? '+ نشر' : '+ Create'}</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Subtle Floating Toast */}
      {toastText && (
        <View pointerEvents="none" style={styles.toastWrap}>
          <Text style={styles.toastText}>{toastText}</Text>
        </View>
      )}

      {/* Built-in Hala Stage Studio Modal */}
      <ReelStudioModal
        visible={studioOpen}
        uid={uid}
        senderName={senderName}
        isRtl={isRtl}
        socialService={socialService}
        onClose={() => setStudioOpen(false)}
        onPublished={(newReel) => {
          setReels((curr) => [newReel, ...curr]);
          setFeedTab('for_you');
          setActiveIndex(0);
          showToast(isRtl ? 'تم نشر المقطع على أضواء هلا ✦' : 'Published to Hala Stage ✦');
        }}
      />

      {/* Live Comments Bottom Sheet */}
      <Modal
        visible={Boolean(commentsReel)}
        transparent
        animationType="slide"
        onRequestClose={() => setCommentsReel(null)}
      >
        <KeyboardAvoidingView
          style={styles.sheetBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable style={styles.sheetDismissArea} onPress={() => setCommentsReel(null)} />
          <View style={styles.sheetCard}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                {isRtl
                  ? `التعليقات (${commentsReel?.commentsCount ?? 0})`
                  : `Comments (${commentsReel?.commentsCount ?? 0})`}
              </Text>
              <TouchableOpacity
                style={styles.sheetCloseBtn}
                onPress={() => setCommentsReel(null)}
              >
                <Text style={styles.sheetCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Quick Reaction Chips */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.quickChipRow}
            >
              {QUICK_COMMENT_CHIPS.map((chip) => (
                <TouchableOpacity
                  key={chip}
                  style={styles.quickChip}
                  onPress={() => void handlePostComment(chip)}
                >
                  <Text style={styles.quickChipText}>{chip}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {commentsLoading ? (
              <View style={styles.sheetCenter}>
                <ActivityIndicator size="small" color="#F5C451" />
              </View>
            ) : (
              <FlatList
                data={comments}
                keyExtractor={(c) => c.id}
                style={styles.commentsList}
                ListEmptyComponent={
                  <View style={styles.sheetCenter}>
                    <Text style={styles.emptySheetText}>
                      {isRtl ? 'كن أول من يعلّق على هذا المقطع.' : 'Be the first to comment.'}
                    </Text>
                  </View>
                }
                renderItem={({ item }) => {
                  const canDelete =
                    item.authorId === uid || commentsReel?.authorId === uid;
                  return (
                    <View style={styles.commentRow}>
                      <View style={styles.commentAvatar}>
                        <Text style={styles.commentAvatarText}>
                          {item.authorName.slice(0, 1).toUpperCase()}
                        </Text>
                      </View>
                      <View style={styles.commentBody}>
                        <View style={styles.commentMetaRow}>
                          <Text style={styles.commentAuthor}>{item.authorName}</Text>
                          <Text style={styles.commentTime}>
                            {formatRelativeAge(item.createdAtMs, isRtl)}
                          </Text>
                        </View>
                        <Text style={styles.commentText}>{item.text}</Text>
                      </View>
                      {canDelete && (
                        <TouchableOpacity
                          style={styles.commentDelBtn}
                          onPress={() => void handleDeleteComment(item.id)}
                        >
                          <Text style={styles.commentDelText}>✕</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                }}
              />
            )}

            <View style={styles.commentComposer}>
              <TextInput
                style={[styles.commentInput, { textAlign: isRtl ? 'right' : 'left' }]}
                value={commentDraft}
                onChangeText={setCommentDraft}
                placeholder={isRtl ? 'أضف تعليقاً...' : 'Add a comment...'}
                placeholderTextColor="#94A3B8"
                maxLength={500}
              />
              <TouchableOpacity
                style={[
                  styles.commentSendBtn,
                  (!commentDraft.trim() || postingComment) && { opacity: 0.45 },
                ]}
                onPress={() => void handlePostComment()}
                disabled={!commentDraft.trim() || postingComment}
              >
                {postingComment ? (
                  <ActivityIndicator size="small" color="#04241F" />
                ) : (
                  <Text style={styles.commentSendText}>{isRtl ? 'إرسال' : 'Post'}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Send Directly to Hala Chat Bottom Sheet */}
      <Modal
        visible={Boolean(shareReel)}
        transparent
        animationType="slide"
        onRequestClose={() => setShareReel(null)}
      >
        <View style={styles.sheetBackdrop}>
          <Pressable style={styles.sheetDismissArea} onPress={() => setShareReel(null)} />
          <View style={styles.sheetCard}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                {isRtl ? 'إرسال إلى محادثة هلا' : 'Send to Hala Chat'}
              </Text>
              <TouchableOpacity
                style={styles.sheetCloseBtn}
                onPress={() => setShareReel(null)}
              >
                <Text style={styles.sheetCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <FlatList
              data={chats}
              keyExtractor={(c) => c.id}
              style={styles.commentsList}
              ListEmptyComponent={
                <View style={styles.sheetCenter}>
                  <Text style={styles.emptySheetText}>
                    {isRtl ? 'لا توجد محادثات متاحة حالياً.' : 'No active chats available yet.'}
                  </Text>
                </View>
              }
              renderItem={({ item }) => {
                const alreadySent = sentChatIds.has(item.id);
                const isSending = sendingChatId === item.id;
                return (
                  <View style={styles.shareChatRow}>
                    <View style={styles.commentAvatar}>
                      <Text style={styles.commentAvatarText}>
                        {(item.title || 'H').slice(0, 1).toUpperCase()}
                      </Text>
                    </View>
                    <Text style={styles.shareChatName} numberOfLines={1}>
                      {item.title || 'Hala Chat'}
                    </Text>
                    <TouchableOpacity
                      style={[
                        styles.shareSendBtn,
                        alreadySent && styles.shareSendBtnDone,
                      ]}
                      onPress={() => void handleSendToChat(item)}
                      disabled={alreadySent || isSending}
                    >
                      {isSending ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text
                          style={[
                            styles.shareSendText,
                            alreadySent && styles.shareSendTextDone,
                          ]}
                        >
                          {alreadySent
                            ? isRtl
                              ? 'تم ✓'
                              : 'Sent ✓'
                            : isRtl
                              ? 'إرسال'
                              : 'Send'}
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>
                );
              }}
            />
          </View>
        </View>
      </Modal>

      {/* Delete Own Reel Confirmation */}
      <Modal
        visible={Boolean(deleteTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleteTarget(null)}
      >
        <View style={styles.confirmOverlay}>
          <View style={styles.confirmCard}>
            <Text style={styles.confirmTitle}>
              {isRtl ? 'حذف هذا المقطع؟' : 'Delete this Reel?'}
            </Text>
            <Text style={styles.confirmSub}>
              {isRtl
                ? 'سيتم حذف المقطع نهائياً من أضواء هلا.'
                : 'This Reel will be permanently removed from Hala Stage.'}
            </Text>
            <View style={styles.confirmBtns}>
              <TouchableOpacity
                style={styles.confirmCancel}
                onPress={() => setDeleteTarget(null)}
              >
                <Text style={styles.confirmCancelText}>{isRtl ? 'إلغاء' : 'Cancel'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.confirmDelete}
                onPress={() => void handleConfirmDeleteReel()}
              >
                <Text style={styles.confirmDeleteText}>{isRtl ? 'حذف' : 'Delete'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#040B0E',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    color: '#94A3B8',
    fontSize: 13.5,
    fontWeight: '600',
  },
  floatingTopBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    backgroundColor: 'rgba(4, 11, 14, 0.42)',
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    paddingRight: 12,
  },
  tabBtn: {
    minHeight: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabLabel: {
    color: 'rgba(248, 250, 252, 0.68)',
    fontSize: 14.5,
    fontWeight: '700',
  },
  tabLabelActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  tabUnderline: {
    marginTop: 4,
    width: 22,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#F5C451',
  },
  createTopBtn: {
    backgroundColor: '#F5C451',
    paddingHorizontal: 14,
    minHeight: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  createTopBtnText: {
    color: '#04241F',
    fontSize: 13,
    fontWeight: '800',
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  emptyCard: {
    backgroundColor: '#0A1820',
    borderRadius: 24,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#16303D',
    gap: 10,
  },
  emptyGlyph: {
    fontSize: 38,
    color: '#F5C451',
  },
  emptyTitle: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  emptySub: {
    color: '#94A3B8',
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 20,
  },
  emptyActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  emptyCreateBtn: {
    backgroundColor: '#F5C451',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 14,
  },
  emptyCreateBtnText: {
    color: '#04241F',
    fontSize: 14,
    fontWeight: '800',
  },
  emptyReloadBtn: {
    backgroundColor: '#112631',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#1E3D4D',
  },
  emptyReloadText: {
    color: '#E2E8F0',
    fontSize: 14,
    fontWeight: '700',
  },
  reelPage: {
    width: '100%',
    backgroundColor: '#040B0E',
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  videoFallback: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0A1A22',
    gap: 8,
  },
  fallbackEmoji: {
    fontSize: 52,
  },
  fallbackTitle: {
    color: '#CBD5E1',
    fontSize: 15,
    fontWeight: '700',
  },
  bottomScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 230,
    backgroundColor: 'rgba(4, 11, 14, 0.62)',
  },
  centerOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pauseCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(4, 11, 14, 0.56)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pauseGlyph: {
    color: '#FFFFFF',
    fontSize: 28,
    marginLeft: 4,
  },
  burstHeart: {
    fontSize: 92,
  },
  boostIndicator: {
    position: 'absolute',
    top: 66,
    alignSelf: 'center',
    backgroundColor: 'rgba(4, 11, 14, 0.78)',
    borderWidth: 1,
    borderColor: '#F5C451',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 12,
  },
  boostText: {
    color: '#F5C451',
    fontSize: 12.5,
    fontWeight: '800',
  },
  cinemaExitBtn: {
    position: 'absolute',
    bottom: 24,
    right: 16,
    backgroundColor: 'rgba(4, 11, 14, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
  },
  cinemaExitText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
  actionRail: {
    position: 'absolute',
    right: 12,
    bottom: 64,
    alignItems: 'center',
    gap: 12,
  },
  actionRailRtl: {
    right: undefined,
    left: 12,
  },
  railBtn: {
    alignItems: 'center',
    minWidth: 48,
    gap: 3,
  },
  railCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(4, 11, 14, 0.54)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  railCircleLiked: {
    backgroundColor: 'rgba(225, 29, 72, 0.34)',
    borderColor: 'rgba(251, 113, 133, 0.7)',
  },
  railCircleGold: {
    backgroundColor: 'rgba(245, 196, 81, 0.28)',
    borderColor: '#F5C451',
  },
  railCircleEmerald: {
    backgroundColor: 'rgba(8, 127, 117, 0.42)',
    borderColor: '#2DD4BF',
  },
  railIcon: {
    fontSize: 20,
  },
  speedLabel: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  railCount: {
    color: '#F8FAFC',
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  bottomDock: {
    paddingHorizontal: 14,
    paddingBottom: 12,
    gap: 10,
  },
  creatorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  creatorAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#087F75',
    borderWidth: 1.5,
    borderColor: '#F5C451',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  creatorAvatarImg: {
    width: 42,
    height: 42,
  },
  creatorAvatarInitial: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  creatorMetaCol: {
    flex: 1,
    gap: 4,
  },
  creatorNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  creatorName: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
    flexShrink: 1,
  },
  creatorAge: {
    color: 'rgba(226, 232, 240, 0.76)',
    fontSize: 12.5,
    fontWeight: '600',
  },
  captionText: {
    color: '#F1F5F9',
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  },
  scrubberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  muteBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  muteGlyph: {
    fontSize: 15,
  },
  scrubberTouch: {
    flex: 1,
    paddingVertical: 10,
  },
  scrubberTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.24)',
    overflow: 'hidden',
  },
  scrubberFill: {
    height: '100%',
    backgroundColor: '#F5C451',
  },
  timeCode: {
    color: '#CBD5E1',
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    minWidth: 66,
    textAlign: 'right',
  },
  toastWrap: {
    position: 'absolute',
    top: 64,
    alignSelf: 'center',
    backgroundColor: 'rgba(8, 127, 117, 0.94)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 12,
  },
  toastText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
    justifyContent: 'flex-end',
  },
  sheetDismissArea: {
    flex: 1,
  },
  sheetCard: {
    backgroundColor: '#0A1820',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    borderColor: '#1B3442',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 20,
    maxHeight: '72%',
  },
  sheetHandle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#294859',
    alignSelf: 'center',
    marginBottom: 10,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#162C38',
  },
  sheetTitle: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '800',
  },
  sheetCloseBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetCloseText: {
    color: '#94A3B8',
    fontSize: 16,
    fontWeight: '700',
  },
  quickChipRow: {
    gap: 8,
    paddingVertical: 10,
  },
  quickChip: {
    backgroundColor: '#122733',
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 12,
  },
  quickChipText: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  sheetCenter: {
    paddingVertical: 32,
    alignItems: 'center',
  },
  emptySheetText: {
    color: '#94A3B8',
    fontSize: 13.5,
  },
  commentsList: {
    maxHeight: 280,
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#122631',
  },
  commentAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#087F75',
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentAvatarText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  commentBody: {
    flex: 1,
    gap: 2,
  },
  commentMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  commentAuthor: {
    color: '#F8FAFC',
    fontSize: 13.5,
    fontWeight: '800',
  },
  commentTime: {
    color: '#64748B',
    fontSize: 11.5,
    fontWeight: '600',
  },
  commentText: {
    color: '#E2E8F0',
    fontSize: 14,
    lineHeight: 20,
  },
  commentDelBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentDelText: {
    color: '#94A3B8',
    fontSize: 13,
    fontWeight: '700',
  },
  commentComposer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#162C38',
  },
  commentInput: {
    flex: 1,
    backgroundColor: '#112530',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: '#FFFFFF',
    fontSize: 14,
  },
  commentSendBtn: {
    backgroundColor: '#F5C451',
    paddingHorizontal: 16,
    minHeight: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentSendText: {
    color: '#04241F',
    fontSize: 13.5,
    fontWeight: '800',
  },
  shareChatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#122631',
  },
  shareChatName: {
    flex: 1,
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
  },
  shareSendBtn: {
    backgroundColor: '#087F75',
    paddingHorizontal: 16,
    minHeight: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareSendBtnDone: {
    backgroundColor: '#16323F',
  },
  shareSendText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  shareSendTextDone: {
    color: '#2DD4BF',
  },
  confirmOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#0D1E27',
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: '#1F3A48',
    gap: 8,
  },
  confirmTitle: {
    color: '#F8FAFC',
    fontSize: 17,
    fontWeight: '800',
  },
  confirmSub: {
    color: '#94A3B8',
    fontSize: 13.5,
    lineHeight: 20,
  },
  confirmBtns: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 10,
  },
  confirmCancel: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#172E3B',
  },
  confirmCancelText: {
    color: '#E2E8F0',
    fontSize: 14,
    fontWeight: '700',
  },
  confirmDelete: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#DC2626',
  },
  confirmDeleteText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
});

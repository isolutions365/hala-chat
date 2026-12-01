import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import type { LocalChatRow } from '../storage/sqliteRepo';
import type { MobileStoryItem } from '../firebase/rnFirebaseAdapters';
import {
  VIBE_PRESETS,
  formatHalaDigits,
  getTypographyTokens,
  useHalaTheme,
} from '../theme/halaTheme';
import {
  HalaCompassIcon,
  HalaLensIcon,
  HalaPaletteIcon,
  HalaSearchIcon,
} from '../components/HalaIcons';
import type { CreationStep } from '../components/ChatCreationSheets';

export type ChatFolderFilter = 'all' | 'unread' | 'groups' | 'channels';

interface ChatsHomeScreenProps {
  isRtl: boolean;
  userName: string;
  chats: readonly LocalChatRow[];
  stories: readonly MobileStoryItem[];
  mutedChatIds?: Record<string, number>;
  bottomDockInset?: number;
  onSelectChat: (chat: LocalChatRow) => void;
  onLongPressChat?: (chat: LocalChatRow) => void;
  onQuickLens?: (chat: LocalChatRow) => void;
  onOpenSettings: () => void;
  onOpenMoreTools: () => void;
  onOpenPersonalize: () => void;
  onOpenCreate?: (step?: CreationStep) => void;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const HALA_ICON = require('../../assets/icon.png');

function formatChatTime(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return '';
  const d = new Date(epochMs);
  const now = new Date();
  const isToday =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  if (isToday) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

function formatPreviewDisplay(preview: string | null | undefined, isRtl: boolean): string {
  const raw = (preview || '').trim();
  if (!raw) {
    return isRtl ? '🔒 محادثة مشفرة بالكامل' : '🔒 End-to-end encrypted';
  }
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const parsed = JSON.parse(raw) as {
        locationName?: string;
        lat?: number;
        lng?: number;
        caption?: string;
        fileName?: string;
        pollData?: { question?: string };
      };
      if (typeof parsed.lat === 'number' && typeof parsed.lng === 'number') {
        return parsed.locationName
          ? `📍 ${parsed.locationName}`
          : isRtl
            ? '📍 موقع'
            : '📍 Location';
      }
      if (parsed.pollData?.question) {
        return `📊 ${parsed.pollData.question}`;
      }
      if (parsed.fileName) return `📄 ${parsed.fileName}`;
      if (parsed.caption) return `📷 ${parsed.caption}`;
    } catch {}
  }
  if (raw.startsWith('↩ ')) {
    const nl = raw.indexOf('\n');
    if (nl !== -1) {
      const body = raw.slice(nl + 1).trim();
      if (body) return body;
    }
  }
  return raw;
}

export function ChatsHomeScreen({
  isRtl,
  userName,
  chats,
  stories,
  mutedChatIds,
  bottomDockInset = 86,
  onSelectChat,
  onLongPressChat,
  onQuickLens,
  onOpenSettings,
  onOpenMoreTools,
  onOpenPersonalize,
  onOpenCreate,
}: ChatsHomeScreenProps): React.JSX.Element {
  const { palette, prefs } = useHalaTheme();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFolder, setActiveFolder] = useState<ChatFolderFilter>('all');
  const [activeStory, setActiveStory] = useState<MobileStoryItem | null>(null);

  const isCompact = prefs.rowDensity === 'compact';
  const typo = getTypographyTokens(prefs, isRtl);
  const activeVibe = VIBE_PRESETS.find((v) => v.id === prefs.vibeChip);

  const firstName = useMemo(() => {
    const clean = (userName || '').trim();
    if (!clean) return isRtl ? 'صديقي' : 'Friend';
    if (clean.includes('@')) return clean.split('@')[0];
    return clean.split(/\s+/)[0] || clean;
  }, [userName, isRtl]);

  const counts = useMemo(() => {
    let unread = 0;
    let groups = 0;
    let channels = 0;
    for (const c of chats) {
      if (c.unread_count > 0) unread += 1;
      if (c.type === 'group') groups += 1;
      if (c.type === 'channel') channels += 1;
    }
    return { all: chats.length, unread, groups, channels };
  }, [chats]);

  const filteredChats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return chats.filter((chat) => {
      if (activeFolder === 'unread' && chat.unread_count <= 0) return false;
      if (activeFolder === 'groups' && chat.type !== 'group') return false;
      if (activeFolder === 'channels' && chat.type !== 'channel') return false;
      if (!q) return true;
      const title = (chat.title || '').toLowerCase();
      const preview = formatPreviewDisplay(chat.last_message_preview, isRtl).toLowerCase();
      return title.includes(q) || preview.includes(q);
    });
  }, [chats, searchQuery, activeFolder, isRtl]);

  const folderTabs: Array<{ id: ChatFolderFilter; en: string; ar: string; badge: number }> = [
    { id: 'all', en: 'All', ar: 'الكل', badge: counts.unread },
    { id: 'unread', en: 'Unread', ar: 'غير مقروءة', badge: counts.unread },
    { id: 'groups', en: 'Groups', ar: 'المجموعات', badge: counts.groups },
    { id: 'channels', en: 'Channels', ar: 'القنوات', badge: counts.channels },
  ];

  const listHeader = (
    <View style={[styles.listHeaderWrap, { backgroundColor: palette.canvas }]}>
      {/* Clean Top Hala Brand Bar (No Snapchat camera icon) */}
      <View style={styles.brandBar}>
        <View style={styles.brandLeft}>
          <Image source={HALA_ICON} style={styles.brandIcon} />
          <Text style={[styles.brandWordmark, { color: palette.primaryTintText }]}>
            {isRtl ? 'هلا' : 'hala'}
          </Text>
        </View>

        <View style={styles.brandActions}>
          <TouchableOpacity
            style={[
              styles.iconActionBtn,
              { backgroundColor: palette.surfaceTinted, borderColor: palette.border },
            ]}
            onPress={onOpenPersonalize}
            activeOpacity={0.8}
          >
            <HalaPaletteIcon
              size={19}
              color={palette.primaryTintText}
              accentColor={palette.gold}
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.iconActionBtn,
              { backgroundColor: palette.surfaceTinted, borderColor: palette.border },
            ]}
            onPress={onOpenMoreTools}
            activeOpacity={0.8}
          >
            <HalaCompassIcon
              size={19}
              color={palette.primaryTintText}
              accentColor={palette.gold}
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.profileAvatarBtn, { backgroundColor: palette.primary }]}
            onPress={onOpenSettings}
            activeOpacity={0.85}
          >
            <Text style={styles.profileAvatarLetter}>
              {firstName.slice(0, 1).toUpperCase()}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Greeting + Gen-Z Vibe Chip (Customizable) */}
      {prefs.showGreeting && (
        <View style={styles.greetingBlock}>
          <View style={styles.greetingTopRow}>
            <Text
              style={[
                styles.greetingTitle,
                {
                  color: palette.inkPrimary,
                  fontSize: Math.round(22 * typo.scale),
                  fontWeight: typo.titleFontWeight,
                  fontFamily: typo.fontFamilyHint,
                },
              ]}
              numberOfLines={1}
            >
              {prefs.customGreeting.trim()
                ? prefs.customGreeting.trim()
                : isRtl
                  ? `أهلاً، ${firstName}`
                  : `Hello, ${firstName}`}
            </Text>
            {activeVibe && activeVibe.id !== 'none' && (
              <TouchableOpacity
                style={[
                  styles.vibeBadgePill,
                  { backgroundColor: palette.primarySoft, borderColor: palette.primary },
                ]}
                onPress={onOpenPersonalize}
                activeOpacity={0.82}
              >
                <Text style={styles.vibeBadgeEmoji}>{activeVibe.emoji}</Text>
                <Text
                  style={[styles.vibeBadgeText, { color: palette.primaryTintText }]}
                  numberOfLines={1}
                >
                  {isRtl ? activeVibe.ar : activeVibe.en}
                </Text>
              </TouchableOpacity>
            )}
          </View>
          <Text
            style={[
              styles.greetingSub,
              {
                color: palette.inkSecondary,
                fontSize: Math.round(13 * typo.scale),
                fontFamily: typo.fontFamilyHint,
              },
            ]}
          >
            {isRtl ? 'مساحة تجمع أحاديثك ولحظاتك.' : 'A space for your conversations and moments.'}
          </Text>
        </View>
      )}

      {/* Optional Stories Horizontal Row (Customizable) */}
      {prefs.showStoriesRow && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.storiesStrip}
        >
          <TouchableOpacity
            style={styles.storyItem}
            onPress={() => {
              if (chats[0] && onQuickLens) onQuickLens(chats[0]);
              else onOpenCreate?.('new_chat');
            }}
            activeOpacity={0.8}
          >
            <View
              style={[
                styles.storyRingAdd,
                { backgroundColor: palette.surfaceTinted, borderColor: palette.primary },
              ]}
            >
              <Text style={[styles.storyAddPlus, { color: palette.primaryTintText }]}>+</Text>
            </View>
            <Text style={[styles.storyLabel, { color: palette.inkSecondary }]} numberOfLines={1}>
              {isRtl ? 'قصتي' : 'My Story'}
            </Text>
          </TouchableOpacity>

          {stories.map((story) => (
            <TouchableOpacity
              key={story.id}
              style={styles.storyItem}
              onPress={() => setActiveStory(story)}
              activeOpacity={0.8}
            >
              <View style={[styles.storyRingLive, { borderColor: palette.primary }]}>
                <View style={[styles.storyInnerCircle, { backgroundColor: palette.surface }]}>
                  {story.userAvatar ? (
                    <Image source={{ uri: story.userAvatar }} style={styles.storyAvatarImg} />
                  ) : (
                    <Text style={[styles.storyInitial, { color: palette.primaryTintText }]}>
                      {(story.userName || 'H').slice(0, 1).toUpperCase()}
                    </Text>
                  )}
                </View>
              </View>
              <Text style={[styles.storyLabel, { color: palette.inkPrimary }]} numberOfLines={1}>
                {story.userName}
              </Text>
            </TouchableOpacity>
          ))}

          {stories.length === 0 &&
            chats.slice(0, 6).map((c) => (
              <TouchableOpacity
                key={`st_${c.id}`}
                style={styles.storyItem}
                onPress={() => onSelectChat(c)}
                activeOpacity={0.8}
              >
                <View
                  style={[
                    styles.storyRingQuiet,
                    { borderColor: c.streak_count > 0 ? palette.gold : palette.border },
                  ]}
                >
                  <View style={[styles.storyInnerCircle, { backgroundColor: palette.surfaceTinted }]}>
                    <Text style={[styles.storyInitial, { color: palette.primaryTintText }]}>
                      {(c.title || 'H').slice(0, 1).toUpperCase()}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.storyLabel, { color: palette.inkSecondary }]} numberOfLines={1}>
                  {c.title}
                </Text>
              </TouchableOpacity>
            ))}
        </ScrollView>
      )}

      {/* Search Pill */}
      <View
        style={[
          styles.searchBar,
          { backgroundColor: palette.inputBg, borderColor: palette.border },
        ]}
      >
        <HalaSearchIcon size={16} color={palette.inkMuted} />
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          style={[
            styles.searchInput,
            { color: palette.inkPrimary },
            isRtl && styles.searchInputRtl,
          ]}
          placeholder={
            isRtl ? 'ابحث في المحادثات أو الرسائل...' : 'Search conversations or messages...'
          }
          placeholderTextColor={palette.inkMuted}
          returnKeyType="search"
        />
        {Boolean(searchQuery) && (
          <TouchableOpacity style={styles.clearSearchBtn} onPress={() => setSearchQuery('')}>
            <Text style={[styles.clearSearchText, { color: palette.inkSecondary }]}>✕</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Filter Bar (3 Switchable Styles: Capsule | Underline | Segmented) */}
      {prefs.filterBarStyle === 'underline' ? (
        <View style={[styles.folderUnderlineBar, { borderBottomColor: palette.border }]}>
          {folderTabs.map((tab) => {
            const selected = activeFolder === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[
                  styles.folderUnderlineItem,
                  selected && { borderBottomColor: palette.primary, borderBottomWidth: 2.5 },
                ]}
                onPress={() => setActiveFolder(tab.id)}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.folderText,
                    { color: selected ? palette.primaryTintText : palette.inkSecondary },
                  ]}
                  numberOfLines={1}
                >
                  {isRtl ? tab.ar : tab.en}
                  {tab.badge > 0
                    ? ` ${formatHalaDigits(tab.badge > 99 ? '99+' : tab.badge, prefs.numeralStyle)}`
                    : ''}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : (
        <View
          style={[
            prefs.filterBarStyle === 'segmented'
              ? styles.folderSegmentedOuter
              : styles.folderCapsuleOuter,
            { backgroundColor: palette.inputBg, borderColor: palette.border },
          ]}
        >
          {folderTabs.map((tab) => {
            const selected = activeFolder === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[
                  prefs.filterBarStyle === 'segmented'
                    ? styles.folderSegmentedPill
                    : styles.folderPill,
                  selected && {
                    backgroundColor:
                      prefs.filterBarStyle === 'segmented' ? palette.surface : palette.primary,
                    borderColor:
                      prefs.filterBarStyle === 'segmented' ? palette.primary : 'transparent',
                    borderWidth: prefs.filterBarStyle === 'segmented' ? 1 : 0,
                  },
                ]}
                onPress={() => setActiveFolder(tab.id)}
                activeOpacity={0.82}
              >
                <Text
                  style={[
                    styles.folderText,
                    {
                      color: selected
                        ? prefs.filterBarStyle === 'segmented'
                          ? palette.primaryTintText
                          : '#FFFFFF'
                        : palette.inkSecondary,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {isRtl ? tab.ar : tab.en}
                </Text>
                {tab.badge > 0 && (
                  <View
                    style={[
                      styles.folderBadge,
                      {
                        backgroundColor: selected
                          ? prefs.filterBarStyle === 'segmented'
                            ? palette.primarySoft
                            : 'rgba(255,255,255,0.24)'
                          : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.folderBadgeText,
                        {
                          color: selected
                            ? prefs.filterBarStyle === 'segmented'
                              ? palette.primaryTintText
                              : '#FFFFFF'
                            : palette.inkPrimary,
                        },
                      ]}
                    >
                      {formatHalaDigits(tab.badge > 99 ? '99+' : tab.badge, prefs.numeralStyle)}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: palette.canvas }]}>
      <FlatList
        data={filteredChats}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={listHeader}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={7}
        removeClippedSubviews
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          filteredChats.length === 0 ? styles.emptyListContent : styles.listContent,
          { paddingBottom: bottomDockInset + 18 },
        ]}
        ListEmptyComponent={
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={styles.emptyEmoji}>{searchQuery ? '🔎' : '💬'}</Text>
            <Text style={[styles.emptyTitle, { color: palette.inkPrimary }]}>
              {searchQuery
                ? isRtl
                  ? 'لا توجد نتائج مطابقة'
                  : 'No matching conversations'
                : isRtl
                  ? 'لا توجد محادثات هنا بعد'
                  : 'No conversations here yet'}
            </Text>
            <Text style={[styles.emptySub, { color: palette.inkSecondary }]}>
              {searchQuery
                ? isRtl
                  ? 'جرب البحث باسم آخر أو امسح مربع البحث.'
                  : 'Try another search term or clear the filter.'
                : isRtl
                  ? 'اضغط على + لبدء محادثة جديدة أو إنشاء مجموعة.'
                  : 'Tap + below to start a new chat or create a group.'}
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const mutedUntil = mutedChatIds?.[item.id] ?? 0;
          const isMuted = mutedUntil === -1 || mutedUntil > Date.now();
          return (
          <TouchableOpacity
            style={[
              styles.chatRow,
              isCompact && styles.chatRowCompact,
              {
                backgroundColor: palette.surface,
                borderColor: palette.borderSubtle,
              },
            ]}
            onPress={() => onSelectChat(item)}
            onLongPress={() => onLongPressChat?.(item)}
            delayLongPress={380}
            activeOpacity={0.78}
          >
            <View style={styles.avatarWrap}>
              {item.avatar_url ? (
                <Image
                  source={{ uri: item.avatar_url }}
                  style={[styles.avatarImg, isCompact && styles.avatarCompact]}
                />
              ) : (
                <View
                  style={[
                    styles.avatarCircle,
                    isCompact && styles.avatarCompact,
                    { backgroundColor: palette.primary },
                  ]}
                >
                  <Text style={[styles.avatarLetter, isCompact && { fontSize: 17 }]}>
                    {(item.title || 'H').slice(0, 1).toUpperCase()}
                  </Text>
                </View>
              )}
              {item.type === 'group' && (
                <View style={styles.typeDot}>
                  <Text style={styles.typeDotText}>👥</Text>
                </View>
              )}
            </View>

            <View style={styles.chatBody}>
              <View style={styles.chatTopRow}>
                <Text
                  style={[
                    styles.chatTitle,
                    {
                      color: palette.inkPrimary,
                      fontSize: Math.round(15.5 * typo.scale),
                      fontWeight: typo.titleFontWeight,
                      fontFamily: typo.fontFamilyHint,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {item.pinned ? '📌 ' : ''}
                  {isMuted ? '🔇 ' : ''}
                  {item.title}
                </Text>
                <View style={styles.chatTopMeta}>
                  {item.streak_count > 0 && (
                    <Text style={styles.streakLabel}>
                      🔥 {formatHalaDigits(item.streak_count, prefs.numeralStyle)}
                    </Text>
                  )}
                  <Text style={[styles.timeLabel, { color: palette.inkMuted }]}>
                    {formatHalaDigits(
                      formatChatTime(item.last_message_at || item.updated_at),
                      prefs.numeralStyle
                    )}
                  </Text>
                </View>
              </View>

              <View style={styles.chatBottomRow}>
                <Text
                  style={[
                    styles.chatPreview,
                    {
                      color: palette.inkSecondary,
                      fontSize: Math.round(13 * typo.scale),
                      fontWeight: typo.bodyFontWeight,
                      fontFamily: typo.fontFamilyHint,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {formatPreviewDisplay(item.last_message_preview, isRtl)}
                </Text>

                <View style={styles.rowRightControls}>
                  {prefs.showQuickLensOnRow && onQuickLens && (
                    <TouchableOpacity
                      style={[
                        styles.rowLensBtn,
                        { backgroundColor: palette.surfaceTinted, borderColor: palette.border },
                      ]}
                      onPress={() => onQuickLens(item)}
                      activeOpacity={0.82}
                    >
                      <HalaLensIcon
                        size={15}
                        color={palette.primaryTintText}
                        accentColor={palette.gold}
                      />
                    </TouchableOpacity>
                  )}
                  {item.unread_count > 0 && (
                    <View style={[styles.unreadBadge, { backgroundColor: palette.primary }]}>
                      <Text style={styles.unreadText}>
                        {formatHalaDigits(
                          item.unread_count > 99 ? '99+' : item.unread_count,
                          prefs.numeralStyle
                        )}
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            </View>
          </TouchableOpacity>
          );
        }}
      />

      {/* Full-Screen Story Preview Modal */}
      <Modal
        visible={Boolean(activeStory)}
        animationType="fade"
        transparent
        onRequestClose={() => setActiveStory(null)}
      >
        <View style={styles.storyViewerOverlay}>
          <View style={styles.storyViewerHeader}>
            <View style={styles.storyViewerUser}>
              <View style={[styles.storyViewerAvatar, { backgroundColor: palette.primary }]}>
                <Text style={styles.storyViewerAvatarText}>
                  {(activeStory?.userName || 'H').slice(0, 1).toUpperCase()}
                </Text>
              </View>
              <Text style={styles.storyViewerName}>{activeStory?.userName}</Text>
            </View>
            <TouchableOpacity
              style={styles.storyCloseBtn}
              onPress={() => setActiveStory(null)}
            >
              <Text style={styles.storyCloseText}>✕</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.storyViewerBody}>
            {activeStory?.mediaUrl ? (
              <Image
                source={{ uri: activeStory.mediaUrl }}
                style={styles.storyViewerImg}
                resizeMode="contain"
              />
            ) : (
              <Text style={styles.storyViewerPlaceholder}>✨</Text>
            )}
            {Boolean(activeStory?.caption) && (
              <View style={styles.storyCaptionBar}>
                <Text style={styles.storyCaptionText}>{activeStory?.caption}</Text>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  listHeaderWrap: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 12,
  },
  brandBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
  },
  brandWordmark: {
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  brandActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconActionBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarLetter: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  greetingBlock: {
    gap: 4,
  },
  greetingTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  greetingTitle: {
    flex: 1,
    fontSize: 22,
    fontWeight: '800',
  },
  vibeBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  vibeBadgeEmoji: {
    fontSize: 12,
  },
  vibeBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  greetingSub: {
    fontSize: 13,
  },
  storiesStrip: {
    gap: 12,
    paddingVertical: 2,
  },
  storyItem: {
    width: 66,
    alignItems: 'center',
    gap: 5,
  },
  storyRingAdd: {
    width: 58,
    height: 58,
    borderRadius: 22,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyAddPlus: {
    fontSize: 26,
    fontWeight: '700',
  },
  storyRingLive: {
    width: 58,
    height: 58,
    borderRadius: 22,
    borderWidth: 2.5,
    padding: 2,
  },
  storyRingQuiet: {
    width: 58,
    height: 58,
    borderRadius: 22,
    borderWidth: 2,
    padding: 2,
  },
  storyInnerCircle: {
    flex: 1,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  storyAvatarImg: {
    width: '100%',
    height: '100%',
  },
  storyInitial: {
    fontSize: 19,
    fontWeight: '800',
  },
  storyLabel: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 44,
    gap: 9,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 0,
  },
  searchInputRtl: {
    textAlign: 'right',
  },
  clearSearchBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearSearchText: {
    fontSize: 13,
    fontWeight: '700',
  },
  folderCapsuleOuter: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 4,
    borderRadius: 999,
    borderWidth: 1,
    overflow: 'hidden',
    gap: 4,
  },
  folderPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 8,
    borderRadius: 999,
  },
  folderSegmentedOuter: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 4,
    borderRadius: 16,
    borderWidth: 1,
    gap: 4,
  },
  folderSegmentedPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  folderUnderlineBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
  },
  folderUnderlineItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },
  folderText: {
    fontSize: 12,
    fontWeight: '800',
  },
  folderBadge: {
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  folderBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  listContent: {
    paddingBottom: 140,
  },
  emptyListContent: {
    flexGrow: 1,
    paddingBottom: 140,
  },
  emptyCard: {
    marginHorizontal: 16,
    marginTop: 18,
    borderRadius: 20,
    padding: 24,
    borderWidth: 1,
    alignItems: 'center',
    gap: 8,
  },
  emptyEmoji: {
    fontSize: 34,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  chatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 14,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 18,
    borderWidth: 1,
    gap: 12,
    minHeight: 72,
  },
  chatRowCompact: {
    paddingVertical: 8,
    minHeight: 58,
    marginBottom: 6,
    borderRadius: 15,
  },
  avatarWrap: {
    position: 'relative',
  },
  avatarImg: {
    width: 50,
    height: 50,
    borderRadius: 18,
  },
  avatarCircle: {
    width: 50,
    height: 50,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarCompact: {
    width: 42,
    height: 42,
    borderRadius: 15,
  },
  avatarLetter: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
  },
  typeDot: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#04472B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeDotText: {
    fontSize: 10,
  },
  chatBody: {
    flex: 1,
    gap: 4,
  },
  chatTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  chatTitle: {
    flex: 1,
    fontSize: 15.5,
    fontWeight: '800',
  },
  chatTopMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  streakLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: '#D97706',
  },
  timeLabel: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  chatBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  chatPreview: {
    flex: 1,
    fontSize: 13,
  },
  rowRightControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowLensBtn: {
    width: 32,
    height: 32,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  storyViewerOverlay: {
    flex: 1,
    backgroundColor: '#05090E',
    paddingTop: 18,
    paddingBottom: 24,
    paddingHorizontal: 16,
  },
  storyViewerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  storyViewerUser: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  storyViewerAvatar: {
    width: 38,
    height: 38,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyViewerAvatarText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  storyViewerName: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  storyCloseBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyCloseText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  storyViewerBody: {
    flex: 1,
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyViewerImg: {
    width: '100%',
    height: '100%',
  },
  storyViewerPlaceholder: {
    fontSize: 54,
  },
  storyCaptionBar: {
    position: 'absolute',
    bottom: 16,
    left: 14,
    right: 14,
    backgroundColor: 'rgba(0,0,0,0.68)',
    borderRadius: 14,
    padding: 12,
  },
  storyCaptionText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
});

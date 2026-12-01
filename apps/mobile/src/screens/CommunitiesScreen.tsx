import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import type {
  CommunityGroupItem,
  CommunityPostItem,
  PublicChannelItem,
  SuperAppSocialService,
} from '../social/superAppSocialService';
import { formatHalaDigits, getTypographyTokens, useHalaTheme } from '../theme/halaTheme';
import { HalaSettingsIcon } from '../components/HalaIcons';

interface CommunitiesScreenProps {
  uid: string;
  userName: string;
  isRtl: boolean;
  socialService: SuperAppSocialService;
  onOpenSettings?: () => void;
}

export function CommunitiesScreen({
  uid,
  userName,
  isRtl,
  socialService,
  onOpenSettings,
}: CommunitiesScreenProps): React.JSX.Element {
  const { palette, prefs } = useHalaTheme();
  const typo = React.useMemo(() => getTypographyTokens(prefs, isRtl), [prefs, isRtl]);
  const [tab, setTab] = useState<'feed' | 'groups' | 'channels'>('feed');
  const [loading, setLoading] = useState(true);
  const [posts, setPosts] = useState<CommunityPostItem[]>([]);
  const [groups, setGroups] = useState<CommunityGroupItem[]>([]);
  const [channels, setChannels] = useState<PublicChannelItem[]>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [p, g, c] = await Promise.all([
        socialService.fetchCommunityPosts(25),
        socialService.fetchPublicCommunities(30),
        socialService.fetchPublicChannels(uid, 30),
      ]);
      setPosts(p);
      setGroups(g);
      setChannels(c);
    } catch {
      // Safe fallback on offline preview
    } finally {
      setLoading(false);
    }
  }, [socialService, uid]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleRsvp = useCallback(
    async (post: CommunityPostItem) => {
      const nextGoing = await socialService.toggleEventRsvp(post.id, uid, post.going);
      setPosts((curr) =>
        curr.map((p) => (p.id === post.id ? { ...p, going: nextGoing } : p))
      );
    },
    [socialService, uid]
  );

  const handleSubscribeChannel = useCallback(
    async (channel: PublicChannelItem) => {
      if (channel.subscribedByMe) return;
      await socialService.subscribeChannel(channel.id, uid, userName);
      setChannels((curr) =>
        curr.map((c) =>
          c.id === channel.id
            ? { ...c, subscribedByMe: true, subscriberCount: c.subscriberCount + 1 }
            : c
        )
      );
    },
    [socialService, uid, userName]
  );

  return (
    <View style={[styles.container, { backgroundColor: palette.canvas }]}>
      {/* Capacitor Clean Header */}
      <View
        style={[
          styles.header,
          { backgroundColor: palette.surface, borderBottomColor: palette.border },
        ]}
      >
        <View style={styles.headerTopRow}>
          <View>
            <Text
              style={[
                styles.headerTitle,
                {
                  color: palette.inkPrimary,
                  fontSize: 21 * typo.scale,
                  fontWeight: typo.titleFontWeight,
                  letterSpacing: typo.letterSpacing,
                  fontFamily: typo.fontFamilyHint,
                },
              ]}
            >
              {isRtl ? 'المجالس والقنوات' : 'Majlis & Channels'}
            </Text>
            <Text style={[styles.headerSub, { color: palette.inkSecondary }]}>
              {isRtl ? 'مجتمعاتك وفعالياتك العامة' : 'Communities, events & channels'}
            </Text>
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity
              style={[styles.iconBtn, { backgroundColor: palette.inputBg }]}
              onPress={() => void loadAll()}
              activeOpacity={0.8}
            >
              <Text style={[styles.iconText, { color: palette.inkPrimary }]}>↻</Text>
            </TouchableOpacity>
            {onOpenSettings && (
              <TouchableOpacity
                style={[styles.iconBtn, { backgroundColor: palette.inputBg }]}
                onPress={onOpenSettings}
                activeOpacity={0.8}
              >
                <HalaSettingsIcon size={18} color={palette.inkPrimary} accentColor={palette.gold} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        <View
          style={[
            prefs.filterBarStyle === 'underline'
              ? [styles.underlineTrack, { borderBottomColor: palette.border }]
              : [
                  styles.segmentedTrack,
                  prefs.filterBarStyle === 'capsule' && { borderRadius: 999 },
                  { backgroundColor: palette.inputBg },
                ],
          ]}
        >
          {(
            [
              { id: 'feed', en: 'Majlis Feed', ar: 'المنشورات' },
              { id: 'groups', en: 'Communities', ar: 'المجتمعات' },
              { id: 'channels', en: 'Channels', ar: 'القنوات' },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            const isUnderline = prefs.filterBarStyle === 'underline';
            return (
              <TouchableOpacity
                key={item.id}
                style={[
                  styles.tabBtn,
                  prefs.filterBarStyle === 'capsule' && { borderRadius: 999 },
                  isUnderline && { borderRadius: 0 },
                  active &&
                    (isUnderline
                      ? { borderBottomWidth: 2.5, borderBottomColor: palette.primary }
                      : { backgroundColor: palette.primary }),
                ]}
                onPress={() => setTab(item.id)}
                activeOpacity={0.85}
              >
                <Text
                  style={[
                    styles.tabText,
                    {
                      color: active
                        ? isUnderline
                          ? palette.primaryTintText
                          : '#FFFFFF'
                        : palette.inkSecondary,
                    },
                  ]}
                >
                  {isRtl ? item.ar : item.en}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={palette.primary} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {tab === 'feed' &&
            (posts.length === 0 ? (
              <View
                style={[
                  styles.emptyCard,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <Text style={styles.emptyEmoji}>🕌</Text>
                <Text style={[styles.emptyTitle, { color: palette.inkPrimary }]}>
                  {isRtl ? 'المجلس هادئ حالياً' : 'Majlis Feed is quiet'}
                </Text>
                <Text style={[styles.emptyText, { color: palette.inkSecondary }]}>
                  {isRtl
                    ? 'لا توجد منشورات عامة حالياً. انضم لمجتمع أو شارك فعالية.'
                    : 'No public community posts yet. Join a Majlis community or channel!'}
                </Text>
              </View>
            ) : (
              posts.map((post) => {
                const isGoing = post.going.includes(uid);
                return (
                  <View
                    key={post.id}
                    style={[
                      styles.card,
                      { backgroundColor: palette.surface, borderColor: palette.border },
                    ]}
                  >
                    <View style={styles.cardTop}>
                      <View style={styles.authorWrap}>
                        <View style={[styles.avatar, { backgroundColor: palette.primarySoft }]}>
                          <Text style={[styles.avatarText, { color: palette.primaryTintText }]}>
                            {(post.authorName || 'M').slice(0, 1).toUpperCase()}
                          </Text>
                        </View>
                        <Text
                          style={[styles.authorText, { color: palette.inkPrimary }]}
                          numberOfLines={1}
                        >
                          {post.authorName}
                        </Text>
                      </View>
                      {post.postType === 'event' && (
                        <View style={[styles.eventTag, { backgroundColor: palette.goldSoft }]}>
                          <Text
                            style={[
                              styles.eventTagText,
                              { color: palette.isDark ? '#FDE68A' : '#92400E' },
                            ]}
                          >
                            📅 {post.eventDate || (isRtl ? 'فعالية' : 'Event')}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text style={[styles.bodyText, { color: palette.inkSecondary }]}>
                      {post.text}
                    </Text>
                    <View style={[styles.cardFooter, { borderTopColor: palette.borderSubtle }]}>
                      <Text style={[styles.metaText, { color: palette.inkMuted }]}>
                        ❤️ {formatHalaDigits(post.likesCount, prefs.numeralStyle)}  •  💬{' '}
                        {formatHalaDigits(post.commentsCount, prefs.numeralStyle)}
                      </Text>
                      {post.postType === 'event' && (
                        <TouchableOpacity
                          style={[
                            styles.rsvpBtn,
                            {
                              backgroundColor: isGoing ? palette.primary : palette.inputBg,
                            },
                          ]}
                          onPress={() => void handleRsvp(post)}
                          activeOpacity={0.85}
                        >
                          <Text
                            style={[
                              styles.rsvpText,
                              { color: isGoing ? '#FFFFFF' : palette.inkPrimary },
                            ]}
                          >
                            {isGoing
                              ? isRtl
                                ? `✓ مسجل (${post.going.length})`
                                : `✓ Going (${post.going.length})`
                              : isRtl
                                ? `انضمام (${post.going.length})`
                                : `Going (${post.going.length})`}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })
            ))}

          {tab === 'groups' &&
            (groups.length === 0 ? (
              <View
                style={[
                  styles.emptyCard,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <Text style={styles.emptyEmoji}>👥</Text>
                <Text style={[styles.emptyText, { color: palette.inkSecondary }]}>
                  {isRtl ? 'لا توجد مجتمعات عامة بعد.' : 'No public communities listed yet.'}
                </Text>
              </View>
            ) : (
              groups.map((grp) => (
                <View
                  key={grp.id}
                  style={[
                    styles.card,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}
                >
                  <View style={styles.authorWrap}>
                    <View style={[styles.avatar, { backgroundColor: palette.primarySoft }]}>
                      <Text style={[styles.avatarText, { color: palette.primaryTintText }]}>
                        🕌
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.authorText, { color: palette.inkPrimary }]}>
                        {grp.name}
                      </Text>
                      <Text style={[styles.metaText, { color: palette.inkMuted }]}>
                        👥 {formatHalaDigits(grp.memberCount, prefs.numeralStyle)}{' '}
                        {isRtl ? 'عضو' : 'members'}
                      </Text>
                    </View>
                  </View>
                  {Boolean(grp.description) && (
                    <Text style={[styles.bodyText, { color: palette.inkSecondary }]}>
                      {grp.description}
                    </Text>
                  )}
                </View>
              ))
            ))}

          {tab === 'channels' &&
            (channels.length === 0 ? (
              <View
                style={[
                  styles.emptyCard,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <Text style={styles.emptyEmoji}>📢</Text>
                <Text style={[styles.emptyText, { color: palette.inkSecondary }]}>
                  {isRtl ? 'لا توجد قنوات عامة بعد.' : 'No public channels listed yet.'}
                </Text>
              </View>
            ) : (
              channels.map((ch) => (
                <View
                  key={ch.id}
                  style={[
                    styles.card,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}
                >
                  <View style={styles.cardTop}>
                    <View style={styles.authorWrap}>
                      <View style={[styles.avatar, { backgroundColor: palette.primarySoft }]}>
                        <Text style={[styles.avatarText, { color: palette.primaryTintText }]}>
                          📢
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[styles.authorText, { color: palette.inkPrimary }]}
                          numberOfLines={1}
                        >
                          {ch.name}
                        </Text>
                        <Text style={[styles.metaText, { color: palette.inkMuted }]}>
                          {formatHalaDigits(ch.subscriberCount, prefs.numeralStyle)}{' '}
                          {isRtl ? 'مشترك' : 'subscribers'}
                        </Text>
                      </View>
                    </View>

                    <TouchableOpacity
                      style={[
                        styles.rsvpBtn,
                        {
                          backgroundColor: ch.subscribedByMe ? palette.primarySoft : palette.primary,
                        },
                      ]}
                      onPress={() => void handleSubscribeChannel(ch)}
                      activeOpacity={0.85}
                    >
                      <Text
                        style={[
                          styles.rsvpText,
                          {
                            color: ch.subscribedByMe ? palette.primaryTintText : '#FFFFFF',
                          },
                        ]}
                      >
                        {ch.subscribedByMe
                          ? isRtl
                            ? '✓ مشترك'
                            : '✓ Joined'
                          : isRtl
                            ? 'اشتراك'
                            : 'Subscribe'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                  {Boolean(ch.description) && (
                    <Text style={[styles.bodyText, { color: palette.inkSecondary }]}>
                      {ch.description}
                    </Text>
                  )}
                </View>
              ))
            ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    gap: 12,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    fontSize: 21,
    fontWeight: '800',
  },
  headerSub: {
    fontSize: 12,
    marginTop: 2,
    fontWeight: '500',
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconText: {
    fontSize: 16,
    fontWeight: '700',
  },
  segmentedTrack: {
    flexDirection: 'row',
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  underlineTrack: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    gap: 6,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    alignItems: 'center',
  },
  tabText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 28,
    gap: 12,
  },
  emptyCard: {
    borderRadius: 20,
    padding: 28,
    borderWidth: 1,
    alignItems: 'center',
    gap: 6,
  },
  emptyEmoji: {
    fontSize: 38,
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  emptyText: {
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 20,
  },
  card: {
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    gap: 10,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  authorWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 16,
    fontWeight: '800',
  },
  authorText: {
    fontSize: 15,
    fontWeight: '800',
    flexShrink: 1,
  },
  eventTag: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  eventTagText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  bodyText: {
    fontSize: 14,
    lineHeight: 21,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 10,
    borderTopWidth: 1,
  },
  metaText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  rsvpBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
  },
  rsvpText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
});

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import type {
  CallMediaType,
  MobileCallRecord,
  MobileCallSignalingService,
} from '../calls/callSignalingService';
import { formatHalaDigits, getTypographyTokens, useHalaTheme } from '../theme/halaTheme';
import {
  HalaSearchIcon,
  HalaSettingsIcon,
  HalaVideoCallIcon,
  HalaVoiceCallIcon,
} from '../components/HalaIcons';

interface CallHistoryScreenProps {
  uid: string;
  isRtl: boolean;
  callSignaling: MobileCallSignalingService;
  onRedial: (peer: { peerId: string; peerName: string; chatId?: string }, type: CallMediaType) => void;
  onOpenSettings: () => void;
}

type CallFilter = 'all' | 'video' | 'voice';

function formatCallTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getDate()}/${d.getMonth() + 1} · ${hh}:${mm}`;
}

function formatDuration(sec?: number): string {
  if (!sec || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function CallHistoryScreen({
  uid,
  isRtl,
  callSignaling,
  onRedial,
  onOpenSettings,
}: CallHistoryScreenProps): React.JSX.Element {
  const { palette, prefs } = useHalaTheme();
  const typo = useMemo(() => getTypographyTokens(prefs, isRtl), [prefs, isRtl]);
  const [calls, setCalls] = useState<MobileCallRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<CallFilter>('all');

  const loadCalls = useCallback(async () => {
    setLoading(true);
    try {
      const list = await callSignaling.fetchCallHistory(uid, 35);
      setCalls(list);
    } catch {
      setCalls([]);
    } finally {
      setLoading(false);
    }
  }, [callSignaling, uid]);

  useEffect(() => {
    void loadCalls();
  }, [loadCalls]);

  const filteredCalls = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return calls.filter((c) => {
      if (filter === 'video' && c.type !== 'video') return false;
      if (filter === 'voice' && c.type !== 'voice') return false;
      if (!q) return true;
      const isCaller = c.callerId === uid;
      const targetName = (isCaller ? c.calleeName : c.callerName) || '';
      return targetName.toLowerCase().includes(q);
    });
  }, [calls, filter, searchQuery, uid]);

  return (
    <View style={[styles.container, { backgroundColor: palette.canvas }]}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <Text
            style={[
              styles.headerTitle,
              {
                color: palette.inkPrimary,
                fontSize: 24 * typo.scale,
                fontWeight: typo.titleFontWeight,
                letterSpacing: typo.letterSpacing,
                fontFamily: typo.fontFamilyHint,
              },
            ]}
          >
            {isRtl ? 'المكالمات' : 'Calls'}
          </Text>
          <View style={styles.headerRight}>
            <TouchableOpacity
              style={[
                styles.iconBtn,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
              onPress={() => void loadCalls()}
            >
              <Text style={[styles.iconBtnText, { color: palette.primaryTintText }]}>↻</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.iconBtn,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
              onPress={onOpenSettings}
            >
              <HalaSettingsIcon size={18} color={palette.inkPrimary} accentColor={palette.gold} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Search */}
        <View
          style={[
            styles.searchBar,
            { backgroundColor: palette.inputBg, borderColor: palette.border },
          ]}
        >
          <HalaSearchIcon size={15} color={palette.inkMuted} accentColor={palette.gold} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            style={[
              styles.searchInput,
              { color: palette.inkPrimary },
              isRtl && styles.searchInputRtl,
            ]}
            placeholder={isRtl ? 'بحث في سجل المكالمات...' : 'Search call history...'}
            placeholderTextColor={palette.inkMuted}
          />
          {Boolean(searchQuery) && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <Text style={[styles.clearText, { color: palette.inkSecondary }]}>✕</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Customizable Filter Tabs (Capsule | Underline | Segmented) */}
        <View
          style={[
            prefs.filterBarStyle === 'underline'
              ? styles.underlineBar
              : prefs.filterBarStyle === 'segmented'
                ? [styles.segmentSquareBar, { backgroundColor: palette.inputBg, borderColor: palette.border }]
                : [styles.segmentBar, { backgroundColor: palette.inputBg, borderColor: palette.border }],
            prefs.filterBarStyle === 'underline' && { borderBottomColor: palette.border },
          ]}
        >
          {(
            [
              { id: 'all', en: 'All', ar: 'الكل' },
              { id: 'video', en: 'Video', ar: 'فيديو' },
              { id: 'voice', en: 'Audio', ar: 'صوت' },
            ] as const
          ).map((seg) => {
            const active = filter === seg.id;
            return (
              <TouchableOpacity
                key={seg.id}
                style={[
                  prefs.filterBarStyle === 'underline'
                    ? styles.underlineBtn
                    : prefs.filterBarStyle === 'segmented'
                      ? styles.segSquareBtn
                      : styles.segBtn,
                  active &&
                    (prefs.filterBarStyle === 'underline'
                      ? { borderBottomWidth: 2.5, borderBottomColor: palette.primary }
                      : {
                          backgroundColor: palette.surface,
                          borderColor: palette.border,
                          borderWidth: 1,
                        }),
                ]}
                onPress={() => setFilter(seg.id)}
              >
                <Text
                  style={[
                    styles.segText,
                    { color: active ? palette.primaryTintText : palette.inkSecondary },
                  ]}
                >
                  {isRtl ? seg.ar : seg.en}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color="#087F75" />
        </View>
      ) : (
        <FlatList
          data={filteredCalls}
          keyExtractor={(item) => item.id}
          initialNumToRender={12}
          contentContainerStyle={
            filteredCalls.length === 0 ? styles.emptyList : styles.listContent
          }
          ListEmptyComponent={
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <HalaVoiceCallIcon
                size={34}
                color={palette.primaryTintText}
                accentColor={palette.gold}
              />
              <Text style={[styles.emptyTitle, { color: palette.inkPrimary }]}>
                {isRtl ? 'لا يوجد سجل مكالمات بعد' : 'No call history yet'}
              </Text>
              <Text style={[styles.emptySub, { color: palette.inkSecondary }]}>
                {isRtl
                  ? 'ستظهر مكالمات الصوت والفيديو المشفرة هنا مع إمكانية إعادة الاتصال فوراً.'
                  : 'Your HD voice and video calls will appear here for instant one-tap redial.'}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const isCaller = item.callerId === uid;
            const peerId = isCaller ? item.calleeId : item.callerId;
            const peerName = (isCaller ? item.calleeName : item.callerName) || 'Hala Contact';
            const isMissed =
              item.status === 'missed' ||
              item.status === 'declined' ||
              item.status === 'cancelled';
            const dirIcon = isMissed ? '↙' : isCaller ? '↗' : '↙';
            const dirColor = isMissed ? palette.danger : palette.success;
            const durationText = formatDuration(item.durationSeconds);

            return (
              <View
                style={[
                  styles.callRow,
                  { backgroundColor: palette.surface, borderColor: palette.borderSubtle },
                ]}
              >
                <View style={styles.avatar}>
                  <Text style={styles.avatarLetter}>{peerName.slice(0, 1).toUpperCase()}</Text>
                </View>

                <View style={styles.rowBody}>
                  <Text
                    style={[
                      styles.peerName,
                      {
                        color: isMissed ? palette.danger : palette.inkPrimary,
                        fontSize: 15 * typo.scale,
                        fontWeight: typo.titleFontWeight,
                        letterSpacing: typo.letterSpacing,
                        fontFamily: typo.fontFamilyHint,
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {peerName}
                  </Text>
                  <View style={styles.metaRow}>
                    <Text style={[styles.dirArrow, { color: dirColor }]}>{dirIcon}</Text>
                    <Text style={[styles.metaText, { color: palette.inkSecondary }]}>
                      {item.type === 'video'
                        ? isRtl
                          ? 'فيديو'
                          : 'Video'
                        : isRtl
                          ? 'صوت'
                          : 'Audio'}
                      {' · '}
                      {formatHalaDigits(formatCallTime(item.startedAt), prefs.numeralStyle)}
                      {durationText
                        ? ` · ${formatHalaDigits(durationText, prefs.numeralStyle)}`
                        : ''}
                    </Text>
                  </View>
                </View>

                <View style={styles.callActions}>
                  <TouchableOpacity
                    style={[
                      styles.redialBtn,
                      { backgroundColor: palette.surfaceTinted, borderColor: palette.border },
                    ]}
                    onPress={() => onRedial({ peerId, peerName, chatId: item.chatId }, 'voice')}
                  >
                    <HalaVoiceCallIcon
                      size={17}
                      color={palette.primaryTintText}
                      accentColor={palette.gold}
                    />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.redialBtn,
                      { backgroundColor: palette.surfaceTinted, borderColor: palette.border },
                    ]}
                    onPress={() => onRedial({ peerId, peerName, chatId: item.chatId }, 'video')}
                  >
                    <HalaVideoCallIcon
                      size={18}
                      color={palette.primaryTintText}
                      accentColor={palette.gold}
                    />
                  </TouchableOpacity>
                </View>
              </View>
            );
          }}
        />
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
    paddingTop: 12,
    paddingBottom: 12,
    gap: 12,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '900',
  },
  headerRight: {
    flexDirection: 'row',
    gap: 8,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnText: {
    fontSize: 17,
    fontWeight: '700',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 44,
    gap: 8,
  },
  searchIcon: {
    fontSize: 14,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 0,
  },
  searchInputRtl: {
    textAlign: 'right',
  },
  clearText: {
    fontSize: 13,
    fontWeight: '700',
    paddingHorizontal: 4,
  },
  segmentBar: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 999,
    borderWidth: 1,
    gap: 4,
  },
  segmentSquareBar: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 14,
    borderWidth: 1,
    gap: 4,
  },
  underlineBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    gap: 6,
  },
  segBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segSquareBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  underlineBtn: {
    flex: 1,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segText: {
    fontSize: 13,
    fontWeight: '700',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    paddingHorizontal: 14,
    paddingBottom: 24,
    gap: 8,
  },
  emptyList: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  emptyCard: {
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
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  callRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 18,
    borderWidth: 1,
    gap: 12,
    minHeight: 68,
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 16,
    backgroundColor: '#087F75',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
  },
  rowBody: {
    flex: 1,
    gap: 3,
  },
  peerName: {
    fontSize: 15,
    fontWeight: '800',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dirArrow: {
    fontSize: 13,
    fontWeight: '900',
  },
  metaText: {
    fontSize: 12,
    fontWeight: '500',
  },
  callActions: {
    flexDirection: 'row',
    gap: 6,
  },
  redialBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  redialIcon: {
    fontSize: 16,
  },
});

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  FlatList,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

export type HalaFilterId =
  | 'original'
  | 'hala_emerald'
  | 'alula_gold'
  | 'riyadh_dusk'
  | 'pearl_noor'
  | 'diriyah_film'
  | 'red_sea'
  | 'majlis_noir';

export interface HalaReelFilter {
  id: HalaFilterId;
  labelEn: string;
  labelAr: string;
  subtitleEn: string;
  subtitleAr: string;
  /** Primary color-grade wash over the live viewport */
  washColor: string;
  washMaxOpacity: number;
  /** Secondary highlight / upper-frame atmospheric glow */
  topGlowColor: string;
  topGlowMaxOpacity: number;
  /** Bottom atmospheric cinema shadow */
  bottomShadeColor: string;
  bottomShadeMaxOpacity: number;
  /** Subtle frame vignette border */
  vignetteOpacity: number;
  /** Swatch orb styling in the Instagram-style lens carousel */
  swatchPrimary: string;
  swatchSecondary: string;
  ringAccent: string;
  glyph: string;
}

export const HALA_REEL_FILTERS: HalaReelFilter[] = [
  {
    id: 'original',
    labelEn: 'Original',
    labelAr: 'طبيعي',
    subtitleEn: 'Pure sensor clarity',
    subtitleAr: 'نقاء طبيعي',
    washColor: 'transparent',
    washMaxOpacity: 0,
    topGlowColor: 'transparent',
    topGlowMaxOpacity: 0,
    bottomShadeColor: 'transparent',
    bottomShadeMaxOpacity: 0,
    vignetteOpacity: 0,
    swatchPrimary: '#1E293B',
    swatchSecondary: '#64748B',
    ringAccent: '#E2E8F0',
    glyph: '◎',
  },
  {
    id: 'hala_emerald',
    labelEn: 'Hala Emerald',
    labelAr: 'زمرد هلا',
    subtitleEn: 'Signature emerald & gold',
    subtitleAr: 'زمرد وذهب هلا',
    washColor: '#087F75',
    washMaxOpacity: 0.24,
    topGlowColor: '#F5C451',
    topGlowMaxOpacity: 0.14,
    bottomShadeColor: '#022C29',
    bottomShadeMaxOpacity: 0.3,
    vignetteOpacity: 0.22,
    swatchPrimary: '#087F75',
    swatchSecondary: '#F5C451',
    ringAccent: '#14B8A6',
    glyph: '✦',
  },
  {
    id: 'alula_gold',
    labelEn: 'AlUla Gold',
    labelAr: 'ذهبي العلا',
    subtitleEn: 'Golden hour amber warmth',
    subtitleAr: 'دفء شمس العلا',
    washColor: '#F5C451',
    washMaxOpacity: 0.22,
    topGlowColor: '#FDE68A',
    topGlowMaxOpacity: 0.18,
    bottomShadeColor: '#78350F',
    bottomShadeMaxOpacity: 0.26,
    vignetteOpacity: 0.24,
    swatchPrimary: '#F5C451',
    swatchSecondary: '#B45309',
    ringAccent: '#F5C451',
    glyph: '☀',
  },
  {
    id: 'riyadh_dusk',
    labelEn: 'Riyadh Dusk',
    labelAr: 'غروب الرياض',
    subtitleEn: 'Teal shadow & sunset copper',
    subtitleAr: 'ظل فيروزي وغروب دافئ',
    washColor: '#EA580C',
    washMaxOpacity: 0.18,
    topGlowColor: '#FB923C',
    topGlowMaxOpacity: 0.16,
    bottomShadeColor: '#064E3B',
    bottomShadeMaxOpacity: 0.34,
    vignetteOpacity: 0.28,
    swatchPrimary: '#EA580C',
    swatchSecondary: '#0F766E',
    ringAccent: '#FB923C',
    glyph: '◐',
  },
  {
    id: 'pearl_noor',
    labelEn: 'Pearl Noor',
    labelAr: 'نور اللؤلؤ',
    subtitleEn: 'Soft luminous highlight lift',
    subtitleAr: 'إشراقة لؤلؤية ناعمة',
    washColor: '#FEF3C7',
    washMaxOpacity: 0.2,
    topGlowColor: '#FFFFFF',
    topGlowMaxOpacity: 0.16,
    bottomShadeColor: '#0D9488',
    bottomShadeMaxOpacity: 0.12,
    vignetteOpacity: 0.08,
    swatchPrimary: '#FEF3C7',
    swatchSecondary: '#2DD4BF',
    ringAccent: '#FDE68A',
    glyph: '✧',
  },
  {
    id: 'diriyah_film',
    labelEn: 'Diriyah 35mm',
    labelAr: 'أفلام الدرعية',
    subtitleEn: 'Warm vintage desert cinema',
    subtitleAr: 'سينما تراثية دافئة',
    washColor: '#D97706',
    washMaxOpacity: 0.22,
    topGlowColor: '#F5C451',
    topGlowMaxOpacity: 0.12,
    bottomShadeColor: '#451A03',
    bottomShadeMaxOpacity: 0.36,
    vignetteOpacity: 0.34,
    swatchPrimary: '#B45309',
    swatchSecondary: '#F5C451',
    ringAccent: '#FBBF24',
    glyph: '▣',
  },
  {
    id: 'red_sea',
    labelEn: 'Red Sea',
    labelAr: 'البحر الأحمر',
    subtitleEn: 'Crisp coastal emerald breeze',
    subtitleAr: 'صفاء ساحلي زمردي',
    washColor: '#0D9488',
    washMaxOpacity: 0.22,
    topGlowColor: '#38BDF8',
    topGlowMaxOpacity: 0.14,
    bottomShadeColor: '#082F49',
    bottomShadeMaxOpacity: 0.26,
    vignetteOpacity: 0.18,
    swatchPrimary: '#0D9488',
    swatchSecondary: '#38BDF8',
    ringAccent: '#2DD4BF',
    glyph: '◈',
  },
  {
    id: 'majlis_noir',
    labelEn: 'Majlis Noir',
    labelAr: 'نوار المجلس',
    subtitleEn: 'Deep obsidian & champagne edge',
    subtitleAr: 'تباين ليلي بلمسة ذهبية',
    washColor: '#040B0E',
    washMaxOpacity: 0.36,
    topGlowColor: '#F5C451',
    topGlowMaxOpacity: 0.1,
    bottomShadeColor: '#020617',
    bottomShadeMaxOpacity: 0.44,
    vignetteOpacity: 0.42,
    swatchPrimary: '#0F172A',
    swatchSecondary: '#F5C451',
    ringAccent: '#F5C451',
    glyph: '◆',
  },
];

export function getHalaFilterById(id: HalaFilterId): HalaReelFilter {
  return HALA_REEL_FILTERS.find((f) => f.id === id) ?? HALA_REEL_FILTERS[0];
}

/**
 * Multi-layer real-time color grading overlay rendered directly above
 * the live camera feed or recorded video preview.
 */
interface LiveFilterSurfaceProps {
  filter: HalaReelFilter;
  intensity: number; // 0..1
  bypass?: boolean;
}

export function LiveFilterSurface({
  filter,
  intensity,
  bypass = false,
}: LiveFilterSurfaceProps): React.JSX.Element | null {
  const factor = bypass ? 0 : Math.max(0, Math.min(1, intensity));
  if (filter.id === 'original' || factor <= 0.01) {
    return null;
  }

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
      {/* Primary real-time color grade wash */}
      {filter.washMaxOpacity > 0 && (
        <View
          style={[
            StyleSheet.absoluteFillObject,
            {
              backgroundColor: filter.washColor,
              opacity: filter.washMaxOpacity * factor,
            },
          ]}
        />
      )}

      {/* Upper atmospheric highlight bloom */}
      {filter.topGlowMaxOpacity > 0 && (
        <View
          style={[
            styles.topGlowBand,
            {
              backgroundColor: filter.topGlowColor,
              opacity: filter.topGlowMaxOpacity * factor,
            },
          ]}
        />
      )}

      {/* Lower cinematic shadow depth */}
      {filter.bottomShadeMaxOpacity > 0 && (
        <View
          style={[
            styles.bottomShadeBand,
            {
              backgroundColor: filter.bottomShadeColor,
              opacity: filter.bottomShadeMaxOpacity * factor,
            },
          ]}
        />
      )}

      {/* Subtle cinema frame vignette */}
      {filter.vignetteOpacity > 0 && (
        <View
          style={[
            StyleSheet.absoluteFillObject,
            styles.vignetteFrame,
            {
              borderColor: `rgba(4, 11, 14, ${(filter.vignetteOpacity * factor).toFixed(3)})`,
            },
          ]}
        />
      )}
    </View>
  );
}

/**
 * Instagram-style circular filter carousel + real-time intensity control
 * floating over the bottom edge of the Reels studio viewport.
 */
interface ReelFilterOverlayProps {
  visible: boolean;
  activeFilterId: HalaFilterId;
  intensity: number; // 0..1
  isRtl: boolean;
  recording: boolean;
  onSelectFilter: (id: HalaFilterId) => void;
  onChangeIntensity: (next: number) => void;
  onCompareStart: () => void;
  onCompareEnd: () => void;
  comparing: boolean;
  /** Optional trigger when tapping the active centered lens during recording mode */
  onTriggerCenterAction?: () => void;
}

const ITEM_SLOT = 74;

export function ReelFilterOverlay({
  visible,
  activeFilterId,
  intensity,
  isRtl,
  recording,
  onSelectFilter,
  onChangeIntensity,
  onCompareStart,
  onCompareEnd,
  comparing,
  onTriggerCenterAction,
}: ReelFilterOverlayProps): React.JSX.Element | null {
  const listRef = useRef<FlatList<HalaReelFilter>>(null);
  const [trayWidth, setTrayWidth] = useState(() => Dimensions.get('window').width - 20);
  const [sliderWidth, setSliderWidth] = useState(210);
  const bannerOpacity = useRef(new Animated.Value(0)).current;
  const bannerScale = useRef(new Animated.Value(0.92)).current;
  const trayOpacity = useRef(new Animated.Value(visible ? 1 : 0)).current;

  const activeIndex = useMemo(
    () => Math.max(0, HALA_REEL_FILTERS.findIndex((f) => f.id === activeFilterId)),
    [activeFilterId]
  );
  const activeFilter = HALA_REEL_FILTERS[activeIndex] ?? HALA_REEL_FILTERS[0];

  useEffect(() => {
    Animated.timing(trayOpacity, {
      toValue: visible ? 1 : 0,
      duration: 180,
      useNativeDriver: true,
    }).start();
  }, [visible, trayOpacity]);

  // Brief Instagram-style editorial toast whenever the user switches filter
  const firstMountRef = useRef(true);
  useEffect(() => {
    if (firstMountRef.current) {
      firstMountRef.current = false;
      return;
    }
    bannerOpacity.stopAnimation();
    bannerScale.stopAnimation();
    bannerOpacity.setValue(1);
    bannerScale.setValue(0.94);
    Animated.parallel([
      Animated.spring(bannerScale, {
        toValue: 1,
        useNativeDriver: true,
        speed: 22,
        bounciness: 6,
      }),
      Animated.sequence([
        Animated.delay(900),
        Animated.timing(bannerOpacity, {
          toValue: 0,
          duration: 320,
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }, [activeFilterId, bannerOpacity, bannerScale]);

  const sideSpacer = Math.max(16, Math.round((trayWidth - ITEM_SLOT) / 2));

  useEffect(() => {
    if (!visible) return;
    try {
      listRef.current?.scrollToOffset({
        offset: activeIndex * ITEM_SLOT,
        animated: true,
      });
    } catch {}
  }, [activeIndex, visible]);

  const handleMomentumEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const x = e.nativeEvent.contentOffset.x;
      const idx = Math.max(
        0,
        Math.min(HALA_REEL_FILTERS.length - 1, Math.round(x / ITEM_SLOT))
      );
      const next = HALA_REEL_FILTERS[idx];
      if (next && next.id !== activeFilterId) {
        onSelectFilter(next.id);
      }
    },
    [activeFilterId, onSelectFilter]
  );

  // Interactive precision intensity scrubber using PanResponder
  const sliderTrackRef = useRef<View>(null);
  const sliderTrackXRef = useRef(0);

  const updateIntensityFromPageX = useCallback(
    (pageX: number) => {
      const relative = pageX - sliderTrackXRef.current;
      const ratio = Math.max(0.05, Math.min(1, relative / Math.max(1, sliderWidth)));
      const normalized = isRtl ? 1 - ratio : ratio;
      onChangeIntensity(Math.max(0.05, Math.min(1, Number(normalized.toFixed(2)))));
    },
    [sliderWidth, isRtl, onChangeIntensity]
  );

  const sliderPan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          sliderTrackRef.current?.measureInWindow((x) => {
            sliderTrackXRef.current = x;
            updateIntensityFromPageX(evt.nativeEvent.pageX);
          });
        },
        onPanResponderMove: (evt) => {
          updateIntensityFromPageX(evt.nativeEvent.pageX);
        },
      }),
    [updateIntensityFromPageX]
  );

  if (!visible) return null;

  const pct = Math.round(intensity * 100);

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[styles.overlayRoot, { opacity: trayOpacity }]}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - trayWidth) > 2) setTrayWidth(w);
      }}
    >
      {/* Transient Instagram-style center filter label toast */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.centerToast,
          {
            opacity: bannerOpacity,
            transform: [{ scale: bannerScale }],
          },
        ]}
      >
        <Text style={styles.centerToastTitle}>
          {isRtl ? activeFilter.labelAr : activeFilter.labelEn}
        </Text>
        <View style={styles.centerToastRule} />
        <Text style={styles.centerToastSub}>
          {isRtl ? activeFilter.subtitleAr : activeFilter.subtitleEn}
        </Text>
      </Animated.View>

      {/* Bottom floating tray inside the stage */}
      <View style={styles.bottomTray}>
        {/* Intensity + Hold-to-Compare Row (shown when a non-original filter is selected) */}
        {activeFilter.id !== 'original' && !recording && (
          <View style={[styles.intensityRow, isRtl && styles.rowReverse]}>
            <TouchableOpacity
              style={[styles.compareBtn, comparing && styles.compareBtnActive]}
              onPressIn={onCompareStart}
              onPressOut={onCompareEnd}
              activeOpacity={0.85}
            >
              <Text style={[styles.compareBtnText, comparing && styles.compareBtnTextActive]}>
                {comparing
                  ? isRtl
                    ? 'الأصلي'
                    : 'Original'
                  : isRtl
                    ? 'مقارنة'
                    : 'Compare'}
              </Text>
            </TouchableOpacity>

            <View
              ref={sliderTrackRef}
              style={styles.sliderTouchArea}
              onLayout={(e) => {
                const w = e.nativeEvent.layout.width;
                if (w > 0) setSliderWidth(w);
              }}
              {...sliderPan.panHandlers}
            >
              <View style={styles.sliderTrack}>
                <View
                  style={[
                    styles.sliderFill,
                    {
                      width: `${pct}%`,
                      alignSelf: isRtl ? 'flex-end' : 'flex-start',
                    },
                  ]}
                />
              </View>
              <View
                style={[
                  styles.sliderThumb,
                  isRtl
                    ? { right: `${Math.max(0, Math.min(94, pct - 4))}%` }
                    : { left: `${Math.max(0, Math.min(94, pct - 4))}%` },
                ]}
              />
            </View>

            <Text style={styles.intensityPct}>{pct}%</Text>
          </View>
        )}

        {/* Active filter caption line (clean unboxed typography) */}
        <View style={styles.activeMetaRow}>
          <Text style={styles.activeFilterName}>
            {isRtl ? activeFilter.labelAr : activeFilter.labelEn}
          </Text>
          <Text style={styles.activeMetaSep}>·</Text>
          <Text style={styles.activeFilterHint}>
            {isRtl ? 'اسحب لتغيير الفلتر' : 'Swipe to switch'}
          </Text>
        </View>

        {/* Instagram-style centered reticle + horizontal snapping lens carousel */}
        <View style={styles.carouselContainer}>
          {/* Fixed Emerald-Gold Center Reticle Ring */}
          <View pointerEvents="none" style={styles.centerReticleOuter}>
            <View style={styles.centerReticleInner} />
          </View>

          <FlatList
            ref={listRef}
            horizontal
            data={HALA_REEL_FILTERS}
            keyExtractor={(item) => item.id}
            showsHorizontalScrollIndicator={false}
            snapToInterval={ITEM_SLOT}
            decelerationRate="fast"
            bounces={false}
            contentContainerStyle={{
              paddingHorizontal: sideSpacer,
              alignItems: 'center',
            }}
            onMomentumScrollEnd={handleMomentumEnd}
            getItemLayout={(_, index) => ({
              length: ITEM_SLOT,
              offset: ITEM_SLOT * index,
              index,
            })}
            renderItem={({ item, index }) => {
              const isSelected = item.id === activeFilterId;
              return (
                <TouchableOpacity
                  style={styles.lensSlot}
                  activeOpacity={0.85}
                  onPress={() => {
                    if (isSelected && onTriggerCenterAction) {
                      onTriggerCenterAction();
                      return;
                    }
                    onSelectFilter(item.id);
                    try {
                      listRef.current?.scrollToOffset({
                        offset: index * ITEM_SLOT,
                        animated: true,
                      });
                    } catch {}
                  }}
                >
                  <View
                    style={[
                      styles.lensOrb,
                      isSelected && styles.lensOrbSelected,
                      {
                        backgroundColor: item.swatchPrimary,
                        borderColor: isSelected ? '#F5C451' : 'rgba(255,255,255,0.45)',
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.lensOrbInnerSplit,
                        { backgroundColor: item.swatchSecondary },
                      ]}
                    />
                    <Text style={styles.lensGlyph}>{item.glyph}</Text>
                  </View>
                </TouchableOpacity>
              );
            }}
          />
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  topGlowBand: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '42%',
  },
  bottomShadeBand: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: '46%',
  },
  vignetteFrame: {
    borderWidth: 26,
    borderRadius: 24,
  },
  overlayRoot: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
  },
  centerToast: {
    position: 'absolute',
    top: '36%',
    alignSelf: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: 'rgba(4, 11, 14, 0.56)',
  },
  centerToastTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 0.4,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  centerToastRule: {
    width: 34,
    height: 2,
    borderRadius: 1,
    backgroundColor: '#F5C451',
    marginVertical: 5,
  },
  centerToastSub: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '600',
  },
  bottomTray: {
    paddingTop: 12,
    paddingBottom: 14,
    backgroundColor: 'rgba(4, 11, 14, 0.54)',
    gap: 8,
  },
  intensityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 10,
  },
  rowReverse: {
    flexDirection: 'row-reverse',
  },
  compareBtn: {
    minHeight: 34,
    paddingHorizontal: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(245, 196, 81, 0.5)',
    backgroundColor: 'rgba(4, 11, 14, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  compareBtnActive: {
    backgroundColor: '#F5C451',
    borderColor: '#F5C451',
  },
  compareBtnText: {
    color: '#F5C451',
    fontSize: 11.5,
    fontWeight: '700',
  },
  compareBtnTextActive: {
    color: '#04241F',
    fontWeight: '800',
  },
  sliderTouchArea: {
    flex: 1,
    height: 36,
    justifyContent: 'center',
  },
  sliderTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
    overflow: 'hidden',
  },
  sliderFill: {
    height: '100%',
    backgroundColor: '#14B8A6',
    borderRadius: 2,
  },
  sliderThumb: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#F5C451',
    borderWidth: 2,
    borderColor: '#04241F',
    top: 9,
  },
  intensityPct: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '700',
    width: 38,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  activeMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  activeFilterName: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  activeMetaSep: {
    color: '#F5C451',
    fontSize: 13,
    fontWeight: '800',
  },
  activeFilterHint: {
    color: '#CBD5E1',
    fontSize: 11.5,
    fontWeight: '600',
  },
  carouselContainer: {
    height: 76,
    justifyContent: 'center',
  },
  centerReticleOuter: {
    position: 'absolute',
    alignSelf: 'center',
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 3,
    borderColor: '#F5C451',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 5,
  },
  centerReticleInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 1.5,
    borderColor: 'rgba(20, 184, 166, 0.85)',
  },
  lensSlot: {
    width: ITEM_SLOT,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lensOrb: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lensOrbSelected: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 2,
  },
  lensOrbInnerSplit: {
    position: 'absolute',
    bottom: -8,
    right: -8,
    width: 34,
    height: 34,
    borderRadius: 17,
    opacity: 0.72,
  },
  lensGlyph: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
});

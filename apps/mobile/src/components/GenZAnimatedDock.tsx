import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { formatHalaDigits, useHalaTheme } from '../theme/halaTheme';
import { HalaLensIcon, HalaTabIcon } from './HalaIcons';

export type HomeTab = 'chats' | 'calls' | 'reels' | 'communities';

export type CenterActionKind =
  | 'create_reel'
  | 'new_chat'
  | 'new_group'
  | 'new_contact'
  | 'hala_lens';

interface GenZAnimatedDockProps {
  activeTab: HomeTab;
  isRtl: boolean;
  isReelsTab: boolean;
  totalUnreadCount: number;
  bottomOffset: number;
  onSelectTab: (tab: HomeTab) => void;
  onCenterAction: (action: CenterActionKind) => void;
}

const LEFT_TABS: ReadonlyArray<{ id: HomeTab; en: string; ar: string }> = [
  { id: 'chats', en: 'Chats', ar: 'الدردشة' },
  { id: 'calls', en: 'Calls', ar: 'المكالمات' },
];

const RIGHT_TABS: ReadonlyArray<{ id: HomeTab; en: string; ar: string }> = [
  { id: 'reels', en: 'Reels', ar: 'ريلز' },
  { id: 'communities', en: 'Majlis', ar: 'المجالس' },
];

const RADIAL_ACTIONS: ReadonlyArray<{
  id: CenterActionKind;
  en: string;
  ar: string;
  angleDeg: number;
  radius: number;
  accent?: boolean;
}> = [
  { id: 'create_reel', en: 'Create Reel', ar: 'إنشاء ريل', angleDeg: -146, radius: 138, accent: true },
  { id: 'new_chat', en: 'New Chat', ar: 'محادثة', angleDeg: -118, radius: 122 },
  { id: 'new_group', en: 'New Group', ar: 'مجموعة', angleDeg: -90, radius: 118 },
  { id: 'new_contact', en: 'Contact', ar: 'جهة اتصال', angleDeg: -62, radius: 122 },
  { id: 'hala_lens', en: 'Hala Lens', ar: 'عدسة هلا', angleDeg: -34, radius: 138 },
];

function AnimatedTabSlot({
  item,
  active,
  isRtl,
  isReelsTab,
  unreadCount,
  onPress,
}: {
  item: { id: HomeTab; en: string; ar: string };
  active: boolean;
  isRtl: boolean;
  isReelsTab: boolean;
  unreadCount: number;
  onPress: () => void;
}): React.JSX.Element {
  const { palette, prefs } = useHalaTheme();
  const scaleAnim = useRef(new Animated.Value(active ? 1 : 0.96)).current;
  const liftAnim = useRef(new Animated.Value(0)).current;
  const glowAnim = useRef(new Animated.Value(active ? 1 : 0)).current;

  useEffect(() => {
    if (active) {
      if (prefs.dockAnimStyle === 'liquid_glow') {
        Animated.parallel([
          Animated.spring(glowAnim, {
            toValue: 1,
            tension: 120,
            friction: 10,
            useNativeDriver: true,
          }),
          Animated.spring(liftAnim, {
            toValue: -3,
            tension: 140,
            friction: 9,
            useNativeDriver: true,
          }),
          Animated.spring(scaleAnim, {
            toValue: 1.08,
            tension: 140,
            friction: 8,
            useNativeDriver: true,
          }),
        ]).start();
      } else if (prefs.dockAnimStyle === 'squish_pop') {
        scaleAnim.setValue(0.78);
        liftAnim.setValue(2);
        Animated.parallel([
          Animated.spring(scaleAnim, {
            toValue: 1.06,
            tension: 210,
            friction: 7,
            useNativeDriver: true,
          }),
          Animated.spring(liftAnim, {
            toValue: -4,
            tension: 190,
            friction: 8,
            useNativeDriver: true,
          }),
          Animated.timing(glowAnim, {
            toValue: 1,
            duration: 180,
            useNativeDriver: true,
          }),
        ]).start();
      } else {
        // spring_bounce
        scaleAnim.setValue(0.86);
        liftAnim.setValue(-5);
        Animated.parallel([
          Animated.spring(scaleAnim, {
            toValue: 1,
            tension: 170,
            friction: 7,
            useNativeDriver: true,
          }),
          Animated.spring(liftAnim, {
            toValue: 0,
            tension: 150,
            friction: 8,
            useNativeDriver: true,
          }),
          Animated.timing(glowAnim, {
            toValue: 1,
            duration: 160,
            useNativeDriver: true,
          }),
        ]).start();
      }
    } else {
      Animated.parallel([
        Animated.timing(scaleAnim, {
          toValue: 0.96,
          duration: 140,
          useNativeDriver: true,
        }),
        Animated.timing(liftAnim, {
          toValue: 0,
          duration: 140,
          useNativeDriver: true,
        }),
        Animated.timing(glowAnim, {
          toValue: 0,
          duration: 140,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [active, prefs.dockAnimStyle, scaleAnim, liftAnim, glowAnim]);

  const isExpanding = prefs.dockBarStyle === 'expanding_pill';
  const isSimple = prefs.dockBarStyle === 'simple_flat';
  const activeColor = isReelsTab ? '#2DD4BF' : palette.primaryTintText;
  const idleColor = isReelsTab ? '#94A3B8' : palette.inkMuted;
  const activePillBg = isReelsTab ? 'rgba(8, 127, 117, 0.34)' : palette.primarySoft;

  const showLabel =
    isExpanding
      ? active
      : prefs.dockStyle !== 'capsule_minimal';

  return (
    <TouchableOpacity
      style={[
        styles.tabSlot,
        isExpanding && { flex: active ? 1.55 : 0.88 },
        !isSimple && active && { backgroundColor: activePillBg },
      ]}
      onPress={() => {
        scaleAnim.setValue(0.84);
        Animated.spring(scaleAnim, {
          toValue: 1,
          tension: 190,
          friction: 7,
          useNativeDriver: true,
        }).start();
        onPress();
      }}
      activeOpacity={0.85}
    >
      {isSimple && active && (
        <View style={[styles.simpleTopIndicator, { backgroundColor: palette.primary }]} />
      )}
      {prefs.dockAnimStyle === 'liquid_glow' && active && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.liquidGlowAura,
            {
              backgroundColor: palette.primary,
              opacity: glowAnim.interpolate({
                inputRange: [0, 1],
                outputRange: [0, 0.18],
              }),
            },
          ]}
        />
      )}
      <Animated.View
        style={[
          styles.tabInnerAnim,
          {
            transform: [{ scale: scaleAnim }, { translateY: liftAnim }],
          },
        ]}
      >
        <View style={styles.iconWrap}>
          <HalaTabIcon
            tab={item.id}
            size={18}
            color={active ? activeColor : idleColor}
            accentColor={palette.gold}
          />
          {item.id === 'chats' && unreadCount > 0 && (
            <View style={[styles.badge, { backgroundColor: palette.primary }]}>
              <Text style={styles.badgeText}>
                {formatHalaDigits(unreadCount > 99 ? '99+' : unreadCount, prefs.numeralStyle)}
              </Text>
            </View>
          )}
        </View>
        {showLabel && (
          <Text
            style={[
              styles.tabLabel,
              {
                color: active ? activeColor : idleColor,
                fontWeight: active ? '800' : '600',
              },
            ]}
            numberOfLines={1}
          >
            {isRtl ? item.ar : item.en}
          </Text>
        )}
      </Animated.View>
    </TouchableOpacity>
  );
}

export function GenZAnimatedDock({
  activeTab,
  isRtl,
  isReelsTab,
  totalUnreadCount,
  bottomOffset,
  onSelectTab,
  onCenterAction,
}: GenZAnimatedDockProps): React.JSX.Element {
  const { palette, prefs } = useHalaTheme();
  const [hubOpen, setHubOpen] = useState(false);
  const hubAnim = useRef(new Animated.Value(0)).current;

  const isSimple = prefs.dockBarStyle === 'simple_flat';
  const isGlass = prefs.dockBarStyle === 'glass_capsule';
  const isElevatedOrb = prefs.dockBarStyle === 'center_orb';
  const dockHeight = prefs.dockStyle === 'capsule_minimal' ? 54 : 64;
  const screenWidth = Dimensions.get('window').width;

  const openHub = () => {
    setHubOpen(true);
    hubAnim.setValue(0);
    Animated.spring(hubAnim, {
      toValue: 1,
      tension: 130,
      friction: 9,
      useNativeDriver: true,
    }).start();
  };

  const closeHub = (afterClose?: () => void) => {
    Animated.timing(hubAnim, {
      toValue: 0,
      duration: 150,
      useNativeDriver: true,
    }).start(() => {
      setHubOpen(false);
      afterClose?.();
    });
  };

  const plusRotation = hubAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '45deg'],
  });

  const haloScale = hubAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.85, 1.32],
  });

  const dockBg = isGlass
    ? isReelsTab || palette.isDark
      ? 'rgba(13, 27, 36, 0.82)'
      : 'rgba(255, 255, 255, 0.85)'
    : isReelsTab
      ? 'rgba(7, 19, 24, 0.94)'
      : palette.tabBarBg;

  const dockBorder = isGlass
    ? isReelsTab || palette.isDark
      ? 'rgba(255, 255, 255, 0.16)'
      : 'rgba(8, 127, 117, 0.18)'
    : isReelsTab
      ? '#1A3440'
      : palette.border;

  const renderRadialMenuModal = () => (
    <Modal
      visible={hubOpen}
      transparent
      animationType="none"
      onRequestClose={() => closeHub()}
    >
      <Pressable
        style={styles.hubOverlay}
        onPress={() => closeHub()}
      >
        {/* Radial Action Pods anchored cleanly above center orb */}
        <View
          pointerEvents="box-none"
          style={[
            styles.radialAnchor,
            {
              bottom: (isSimple ? 14 : bottomOffset) + dockHeight / 2,
              left: screenWidth / 2,
            },
          ]}
        >
          {RADIAL_ACTIONS.map((act) => {
            const rad = (act.angleDeg * Math.PI) / 180;
            const targetX = Math.cos(rad) * act.radius * (isRtl ? -1 : 1);
            const targetY = Math.sin(rad) * act.radius;

            const tx = hubAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [0, targetX],
            });
            const ty = hubAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [0, targetY],
            });
            const sc = hubAnim.interpolate({
              inputRange: [0, 0.4, 1],
              outputRange: [0.2, 0.65, 1],
            });

            return (
              <Animated.View
                key={act.id}
                style={[
                  styles.radialPodWrap,
                  {
                    opacity: hubAnim,
                    transform: [{ translateX: tx }, { translateY: ty }, { scale: sc }],
                  },
                ]}
              >
                <TouchableOpacity
                  style={[
                    styles.radialPodBtn,
                    {
                      backgroundColor: act.accent ? palette.primary : palette.surface,
                      borderColor: act.accent ? palette.gold : palette.border,
                    },
                  ]}
                  onPress={() => closeHub(() => onCenterAction(act.id))}
                  activeOpacity={0.86}
                >
                  {act.id === 'hala_lens' ? (
                    <HalaLensIcon
                      size={18}
                      color={act.accent ? '#FFFFFF' : palette.primaryTintText}
                      accentColor={palette.gold}
                    />
                  ) : (
                    <HalaTabIcon
                      tab={
                        act.id === 'create_reel'
                          ? 'reels'
                          : act.id === 'new_group'
                            ? 'communities'
                            : act.id === 'new_contact'
                              ? 'calls'
                              : 'chats'
                      }
                      size={18}
                      color={act.accent ? '#FFFFFF' : palette.primaryTintText}
                      accentColor={palette.gold}
                    />
                  )}
                  <Text
                    style={[
                      styles.radialPodLabel,
                      { color: act.accent ? '#FFFFFF' : palette.inkPrimary },
                    ]}
                    numberOfLines={1}
                  >
                    {isRtl ? act.ar : act.en}
                  </Text>
                </TouchableOpacity>
              </Animated.View>
            );
          })}

          {/* Rotating Center Close 'X' Orb */}
          <TouchableOpacity
            style={[
              styles.centerOrbModalBtn,
              {
                backgroundColor: palette.primary,
                borderColor: palette.gold,
              },
            ]}
            onPress={() => closeHub()}
            activeOpacity={0.9}
          >
            <Animated.View style={{ transform: [{ rotate: plusRotation }] }}>
              <Text style={styles.centerOrbPlus}>+</Text>
            </Animated.View>
          </TouchableOpacity>
        </View>
      </Pressable>
    </Modal>
  );

  return (
    <>
      <View
        style={[
          isSimple ? styles.simpleDockWrap : styles.floatingDockWrap,
          { bottom: isSimple ? 0 : bottomOffset },
        ]}
        pointerEvents="box-none"
      >
        <View
          style={[
            isSimple ? styles.simpleDockBar : styles.floatingCapsuleDock,
            {
              height: dockHeight,
              backgroundColor: dockBg,
              borderColor: dockBorder,
            },
          ]}
        >
          {/* Slot 1 & 2: Chats + Calls */}
          {LEFT_TABS.map((item) => (
            <AnimatedTabSlot
              key={item.id}
              item={item}
              active={activeTab === item.id}
              isRtl={isRtl}
              isReelsTab={isReelsTab}
              unreadCount={totalUnreadCount}
              onPress={() => onSelectTab(item.id)}
            />
          ))}

          {/* Slot 3: Center (+) Action Orb */}
          <View style={styles.centerSlot}>
            <Animated.View
              pointerEvents="none"
              style={[
                styles.centerHalo,
                {
                  backgroundColor: palette.gold,
                  opacity: hubOpen ? 0.35 : 0.16,
                  transform: [{ scale: hubOpen ? haloScale : 1 }],
                },
              ]}
            />
            <TouchableOpacity
              style={[
                styles.centerOrbBtn,
                isElevatedOrb && styles.centerOrbElevated,
                {
                  backgroundColor: palette.primary,
                  borderColor: palette.gold,
                },
              ]}
              onPress={() => (hubOpen ? closeHub() : openHub())}
              activeOpacity={0.88}
            >
              <Animated.View style={{ transform: [{ rotate: plusRotation }] }}>
                <Text style={styles.centerOrbPlus}>+</Text>
              </Animated.View>
            </TouchableOpacity>
          </View>

          {/* Slot 4 & 5: Reels + Majlis */}
          {RIGHT_TABS.map((item) => (
            <AnimatedTabSlot
              key={item.id}
              item={item}
              active={activeTab === item.id}
              isRtl={isRtl}
              isReelsTab={isReelsTab}
              unreadCount={0}
              onPress={() => onSelectTab(item.id)}
            />
          ))}
        </View>
      </View>

      {renderRadialMenuModal()}
    </>
  );
}

const styles = StyleSheet.create({
  floatingDockWrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    alignItems: 'center',
  },
  simpleDockWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  floatingCapsuleDock: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 5,
    gap: 2,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 11,
  },
  simpleDockBar: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 4,
    gap: 2,
  },
  tabSlot: {
    flex: 1,
    height: '100%',
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  simpleTopIndicator: {
    position: 'absolute',
    top: 0,
    width: 28,
    height: 3,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  liquidGlowAura: {
    position: 'absolute',
    width: 56,
    height: 38,
    borderRadius: 19,
  },
  tabInnerAnim: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  iconWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    paddingHorizontal: 6,
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -5,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
  },
  tabLabel: {
    fontSize: 10,
  },
  centerSlot: {
    width: 60,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  centerHalo: {
    position: 'absolute',
    width: 54,
    height: 54,
    borderRadius: 27,
  },
  centerOrbBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  centerOrbElevated: {
    width: 52,
    height: 52,
    borderRadius: 26,
    marginTop: -16,
  },
  centerOrbPlus: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '700',
    lineHeight: 30,
  },
  hubOverlay: {
    flex: 1,
    backgroundColor: 'rgba(2, 8, 14, 0.56)',
  },
  radialAnchor: {
    position: 'absolute',
    width: 0,
    height: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radialPodWrap: {
    position: 'absolute',
    width: 84,
    marginLeft: -42,
    marginTop: -32,
    alignItems: 'center',
  },
  radialPodBtn: {
    minWidth: 74,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    elevation: 9,
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  radialPodLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    textAlign: 'center',
  },
  centerOrbModalBtn: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 12,
  },
});

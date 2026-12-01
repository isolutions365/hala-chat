import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const HALA_ICON = require('../../assets/icon.png');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const SPLASH_GRADIENT = require('../../assets/splash-gradient.png');

const TOP_SAFE_INSET = Platform.OS === 'android' ? Math.max(StatusBar.currentHeight ?? 24, 18) : 48;

interface SplashWelcomeScreenProps {
  phase: 'splash' | 'welcome' | 'error';
  isRtl: boolean;
  isBusy?: boolean;
  errorMessage?: string;
  onToggleRtl: () => void;
  onSkipSplash?: () => void;
  onStartPhone: () => void;
  onStartEmail: () => void;
  onRetry?: () => void;
}

/**
 * Full-bleed merged emerald gradient splash & welcome experience:
 * Smooth #087F75 -> #066355 -> #04472B image backdrop (zero color-band seams),
 * translucent edge-to-edge StatusBar, subtle 8-point Islamic geometric star watermark,
 * ambient golden-halo logo, "هلا / Hala" wordmark with golden dot, and animated loader dots.
 */
export function SplashWelcomeScreen({
  phase,
  isRtl,
  isBusy = false,
  errorMessage,
  onToggleRtl,
  onSkipSplash,
  onStartPhone,
  onStartEmail,
  onRetry,
}: SplashWelcomeScreenProps): React.JSX.Element {
  const logoScale = useRef(new Animated.Value(0.86)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const haloPulse = useRef(new Animated.Value(0.55)).current;
  const dotPulse = useRef(new Animated.Value(0)).current;
  const welcomeReveal = useRef(new Animated.Value(phase === 'splash' ? 0 : 1)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(logoOpacity, {
        toValue: 1,
        duration: 450,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(logoScale, {
        toValue: 1,
        friction: 7,
        tension: 65,
        useNativeDriver: true,
      }),
    ]).start();
  }, [logoOpacity, logoScale]);

  useEffect(() => {
    const haloAnim = Animated.loop(
      Animated.sequence([
        Animated.timing(haloPulse, {
          toValue: 0.9,
          duration: 1400,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(haloPulse, {
          toValue: 0.5,
          duration: 1400,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    const dotAnim = Animated.loop(
      Animated.sequence([
        Animated.timing(dotPulse, {
          toValue: 1,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(dotPulse, {
          toValue: 0,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    haloAnim.start();
    dotAnim.start();
    return () => {
      haloAnim.stop();
      dotAnim.stop();
    };
  }, [haloPulse, dotPulse]);

  useEffect(() => {
    Animated.timing(welcomeReveal, {
      toValue: phase === 'splash' ? 0 : 1,
      duration: 280,
      easing: Easing.out(Easing.ease),
      useNativeDriver: true,
    }).start();
  }, [phase, welcomeReveal]);

  const ContainerComponent = phase === 'splash' && onSkipSplash ? TouchableOpacity : View;
  const containerExtraProps =
    phase === 'splash' && onSkipSplash
      ? { activeOpacity: 1, onPress: onSkipSplash }
      : {};

  const primaryDotScale = dotPulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.32],
  });
  const secondaryDotOpacity = dotPulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.42, 0.88],
  });

  return (
    <ContainerComponent style={styles.root} {...containerExtraProps}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      {/* Seamless pre-rendered emerald gradient (no color-band seams) */}
      <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
        <Image
          source={SPLASH_GRADIENT}
          style={styles.gradientBackdrop}
          resizeMode="cover"
        />
      </View>

      {/* Subtle 8-Point Islamic Star Geometric Watermark */}
      <View pointerEvents="none" style={styles.starOverlay}>
        <View style={styles.starCircleOuter} />
        <View style={styles.starSquare} />
        <View style={[styles.starSquare, styles.starSquareRotated]} />
        <View style={styles.starCircleInner} />
      </View>

      {/* Top Bar: cleanly hidden during initial splash reveal, visible on Welcome / Error */}
      <View style={styles.topBar}>
        {phase !== 'splash' ? (
          <Animated.View style={[styles.topBarRow, { opacity: welcomeReveal }]}>
            <View style={styles.brandBadge}>
              <View style={styles.badgeDot} />
              <Text style={styles.badgeText}>{isRtl ? 'هلا شات' : 'Hala Chat'}</Text>
            </View>

            <TouchableOpacity
              style={styles.langPill}
              onPress={onToggleRtl}
              activeOpacity={0.8}
            >
              <Text style={styles.langGlobe}>🌐</Text>
              <Text style={styles.langText}>{isRtl ? 'English' : 'العربية'}</Text>
            </TouchableOpacity>
          </Animated.View>
        ) : (
          <View style={styles.topBarSpacer} />
        )}
      </View>

      {/* Center Stage: Brand Icon, Wordmark & Tagline */}
      <View style={styles.centerStage}>
        <Animated.View
          style={[
            styles.logoAnchor,
            { opacity: logoOpacity, transform: [{ scale: logoScale }] },
          ]}
        >
          <Animated.View
            pointerEvents="none"
            style={[styles.logoHaloOuter, { opacity: haloPulse }]}
          />
          <View style={styles.logoFrame}>
            <Image source={HALA_ICON} style={styles.logoImage} resizeMode="cover" />
          </View>
        </Animated.View>

        <View style={styles.wordmarkRow}>
          <Text style={styles.wordmarkText}>{isRtl ? 'هلا' : 'Hala'}</Text>
          <View style={styles.goldDot} />
        </View>

        {phase === 'splash' && (
          <View style={styles.taglinePill}>
            <Text style={styles.taglineText}>
              {isRtl ? 'مساحتك.. بطريقتك.' : 'Your space. Your way.'}
            </Text>
          </View>
        )}

        {phase === 'welcome' && (
          <Animated.View style={[styles.welcomeCopyWrap, { opacity: welcomeReveal }]}>
            <Text style={styles.welcomeHeading}>
              {isRtl ? 'أهلاً بك في عالم هلا' : 'Welcome to Hala'}
            </Text>
            <Text style={styles.welcomeDesc}>
              {isRtl
                ? 'مساحة راقية تجمع أحاديثك، لحظاتك، ومكالماتك بكل سهولة وأمان.'
                : 'A refined space for your conversations, moments, and calls.'}
            </Text>
          </Animated.View>
        )}

        {phase === 'error' && (
          <View style={styles.errorWrap}>
            <Text style={styles.errorText}>
              {errorMessage ||
                (isRtl
                  ? 'تعذر تشغيل التطبيق. اضغط إعادة المحاولة.'
                  : 'Unable to initialize Hala Chat. Tap Retry.')}
            </Text>
            {onRetry && (
              <TouchableOpacity style={styles.primaryCta} onPress={onRetry} activeOpacity={0.85}>
                <Text style={styles.primaryCtaText}>
                  {isRtl ? 'إعادة المحاولة' : 'Retry'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      {/* Bottom Area: Animated Progress Dots on Splash, Golden CTA Buttons on Welcome */}
      <View style={styles.footer}>
        {phase === 'splash' && (
          <View style={styles.dotsRow}>
            <Animated.View
              style={[
                styles.dot,
                styles.dotGold,
                { transform: [{ scale: primaryDotScale }] },
              ]}
            />
            <Animated.View
              style={[styles.dot, styles.dotMid, { opacity: secondaryDotOpacity }]}
            />
            <View style={[styles.dot, styles.dotDim]} />
          </View>
        )}

        {phase === 'welcome' && (
          <Animated.View style={[styles.ctaStack, { opacity: welcomeReveal }]}>
            <TouchableOpacity
              style={[styles.primaryCta, isBusy && styles.ctaDisabled]}
              onPress={onStartPhone}
              disabled={isBusy}
              activeOpacity={0.85}
            >
              {isBusy ? (
                <ActivityIndicator color="#04472B" />
              ) : (
                <Text style={styles.primaryCtaText}>
                  {isRtl ? 'ابدأ الآن (رقم الهاتف)  ←' : 'Get Started with Phone  →'}
                </Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.secondaryCta}
              onPress={onStartEmail}
              disabled={isBusy}
              activeOpacity={0.85}
            >
              <Text style={styles.secondaryCtaText}>
                {isRtl ? 'تسجيل الدخول بالبريد المرتبط' : 'Sign in with Linked Email'}
              </Text>
            </TouchableOpacity>
          </Animated.View>
        )}
      </View>
    </ContainerComponent>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#066355',
    paddingHorizontal: 24,
    paddingTop: TOP_SAFE_INSET + 12,
    paddingBottom: 32,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  gradientBackdrop: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
  },
  starOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.1,
  },
  starCircleOuter: {
    position: 'absolute',
    width: 340,
    height: 340,
    borderRadius: 170,
    borderWidth: 1.2,
    borderColor: '#FFFFFF',
    borderStyle: 'dashed',
  },
  starSquare: {
    position: 'absolute',
    width: 240,
    height: 240,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  starSquareRotated: {
    transform: [{ rotate: '45deg' }],
  },
  starCircleInner: {
    position: 'absolute',
    width: 165,
    height: 165,
    borderRadius: 83,
    borderWidth: 1.2,
    borderColor: '#FFFFFF',
  },
  topBar: {
    minHeight: 38,
    justifyContent: 'center',
    zIndex: 10,
  },
  topBarSpacer: {
    height: 36,
  },
  topBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.2)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  badgeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#F5C451',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  langPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.24)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
  },
  langGlobe: {
    fontSize: 13,
  },
  langText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  centerStage: {
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
    paddingHorizontal: 12,
  },
  logoAnchor: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
  },
  logoHaloOuter: {
    position: 'absolute',
    width: 156,
    height: 156,
    borderRadius: 42,
    backgroundColor: 'rgba(245,196,81,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.28)',
  },
  logoFrame: {
    width: 130,
    height: 130,
    borderRadius: 30,
    overflow: 'hidden',
    backgroundColor: 'transparent',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.28,
    shadowRadius: 18,
    elevation: 10,
  },
  logoImage: {
    width: '104%',
    height: '104%',
    marginLeft: '-2%',
    marginTop: '-2%',
  },
  wordmarkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  wordmarkText: {
    color: '#FFFFFF',
    fontSize: 40,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  goldDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#F5C451',
    marginTop: 8,
  },
  taglinePill: {
    marginTop: 14,
    backgroundColor: 'rgba(0,0,0,0.2)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 999,
  },
  taglineText: {
    color: '#CCFBF1',
    fontSize: 14,
    fontWeight: '700',
  },
  welcomeCopyWrap: {
    alignItems: 'center',
  },
  welcomeHeading: {
    marginTop: 12,
    color: '#CCFBF1',
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
  welcomeDesc: {
    marginTop: 8,
    color: 'rgba(204,251,241,0.88)',
    fontSize: 13.5,
    lineHeight: 21,
    fontWeight: '500',
    textAlign: 'center',
    maxWidth: 300,
  },
  errorWrap: {
    marginTop: 18,
    width: '100%',
    alignItems: 'center',
    gap: 14,
  },
  errorText: {
    color: '#FEE2E2',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  footer: {
    width: '100%',
    alignItems: 'center',
    zIndex: 10,
    minHeight: 118,
    justifyContent: 'flex-end',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 16,
  },
  dot: {
    borderRadius: 999,
  },
  dotGold: {
    width: 9,
    height: 9,
    backgroundColor: '#F5C451',
  },
  dotMid: {
    width: 7,
    height: 7,
    backgroundColor: 'rgba(255,255,255,0.72)',
  },
  dotDim: {
    width: 7,
    height: 7,
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  ctaStack: {
    width: '100%',
    gap: 12,
  },
  primaryCta: {
    width: '100%',
    height: 54,
    borderRadius: 16,
    backgroundColor: '#F5C451',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
  },
  ctaDisabled: {
    opacity: 0.75,
  },
  primaryCtaText: {
    color: '#04472B',
    fontSize: 16,
    fontWeight: '900',
  },
  secondaryCta: {
    width: '100%',
    height: 48,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryCtaText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});

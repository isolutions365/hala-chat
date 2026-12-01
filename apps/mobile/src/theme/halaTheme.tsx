import React, { createContext, useContext, useMemo } from 'react';

export type ThemeMode = 'light' | 'dark';
export type AccentPreset = 'emerald' | 'gold' | 'sapphire' | 'plum';
export type ChatWallpaperPreset = 'default' | 'sand' | 'emerald_mist' | 'obsidian';
export type BubbleStylePreset = 'classic' | 'capsule' | 'compact';
export type RowDensityPreset = 'comfortable' | 'compact';
export type DockStylePreset = 'capsule_labeled' | 'capsule_minimal';
export type DockBarStylePreset =
  | 'center_orb'
  | 'floating_capsule'
  | 'expanding_pill'
  | 'glass_capsule'
  | 'simple_flat';
export type DockAnimPreset = 'spring_bounce' | 'liquid_glow' | 'squish_pop';
export type FilterBarStylePreset = 'capsule' | 'underline' | 'segmented';
export type IconPackStylePreset =
  | 'two_tone'
  | 'bulk_duotone'
  | 'glass_squircle'
  | 'bold_solid'
  | 'monoline'
  | 'crescent_prism';
export type CameraIconStylePreset =
  | 'optical_ring'
  | 'crescent_shutter'
  | 'prism_viewfinder'
  | 'dual_aperture';
export type EndCallStylePreset = 'pill' | 'circle' | 'glass';
export type FontPersonalityPreset = 'geometric' | 'enterprise' | 'rounded' | 'reader';
export type FontSizeScale = 'sm' | 'md' | 'lg' | 'xl';
export type TextWeightPreset = 'regular' | 'bold';
export type NumeralStylePreset = 'western' | 'arabic';
export type ComposerShortcutPreset = 'camera' | 'none';

export interface HalaCustomizationPrefs {
  accentPreset: AccentPreset;
  chatWallpaper: ChatWallpaperPreset;
  bubbleStyle: BubbleStylePreset;
  reactionEmojis: string[];
  showStoriesRow: boolean;
  showGreeting: boolean;
  rowDensity: RowDensityPreset;
  dockStyle: DockStylePreset;
  dockBarStyle: DockBarStylePreset;
  dockAnimStyle: DockAnimPreset;
  filterBarStyle: FilterBarStylePreset;
  iconPackStyle: IconPackStylePreset;
  cameraIconStyle: CameraIconStylePreset;
  endCallStyle: EndCallStylePreset;
  fontPersonality: FontPersonalityPreset;
  fontSizeScale: FontSizeScale;
  textWeight: TextWeightPreset;
  numeralStyle: NumeralStylePreset;
  customGreeting: string;
  vibeChip: string;
  composerShortcut: ComposerShortcutPreset;
  showQuickLensOnRow: boolean;
}

export const VIBE_PRESETS: ReadonlyArray<{
  id: string;
  emoji: string;
  en: string;
  ar: string;
}> = [
  { id: 'none', emoji: '➖', en: 'Off', ar: 'إيقاف' },
  { id: 'zone', emoji: '✨', en: 'In The Zone', ar: 'في المزاج' },
  { id: 'coffee', emoji: '☕', en: 'Coffee Run', ar: 'وقت القهوة' },
  { id: 'night', emoji: '🌙', en: 'Night Owl', ar: 'سهران' },
  { id: 'focus', emoji: '🎧', en: 'Focus Mode', ar: 'وضع التركيز' },
];

export const REACTION_PACK_PRESETS: ReadonlyArray<{
  id: string;
  labelEn: string;
  labelAr: string;
  emojis: readonly string[];
}> = [
  {
    id: 'classic',
    labelEn: 'Classic',
    labelAr: 'كلاسيكي',
    emojis: ['❤️', '😂', '🔥', '👍', '🤲', '😮'],
  },
  {
    id: 'hospitality',
    labelEn: 'Hala Warmth',
    labelAr: 'ضيافة هلا',
    emojis: ['🤍', '🤲', '✨', '🌹', '😊', '👍'],
  },
  {
    id: 'expressive',
    labelEn: 'Gen-Z Vibes',
    labelAr: 'تفاعلي',
    emojis: ['🔥', '🎉', '😍', '👏', '🤯', '💯'],
  },
];

export const CUSTOM_EMOJI_CHOICES: readonly string[] = [
  '❤️',
  '🤍',
  '😂',
  '🔥',
  '👍',
  '🤲',
  '✨',
  '😮',
  '😍',
  '🎉',
  '👏',
  '🌹',
  '😊',
  '💯',
  '🙌',
  '🌟',
  '🕌',
  '🤝',
];

export const DEFAULT_CUSTOMIZATION_PREFS: HalaCustomizationPrefs = {
  accentPreset: 'emerald',
  chatWallpaper: 'default',
  bubbleStyle: 'classic',
  reactionEmojis: ['❤️', '😂', '🔥', '👍', '🤲', '😮'],
  showStoriesRow: true,
  showGreeting: true,
  rowDensity: 'comfortable',
  dockStyle: 'capsule_labeled',
  dockBarStyle: 'center_orb',
  dockAnimStyle: 'spring_bounce',
  filterBarStyle: 'capsule',
  iconPackStyle: 'two_tone',
  cameraIconStyle: 'optical_ring',
  endCallStyle: 'pill',
  fontPersonality: 'geometric',
  fontSizeScale: 'md',
  textWeight: 'regular',
  numeralStyle: 'western',
  customGreeting: '',
  vibeChip: 'zone',
  composerShortcut: 'camera',
  showQuickLensOnRow: false,
};

export function parseCustomizationPrefs(raw: string | null | undefined): HalaCustomizationPrefs {
  if (!raw) return DEFAULT_CUSTOMIZATION_PREFS;
  try {
    const parsed = JSON.parse(raw) as Partial<HalaCustomizationPrefs>;
    const reactions =
      Array.isArray(parsed.reactionEmojis) && parsed.reactionEmojis.length >= 4
        ? parsed.reactionEmojis.slice(0, 6).map(String)
        : DEFAULT_CUSTOMIZATION_PREFS.reactionEmojis;

    return {
      accentPreset:
        parsed.accentPreset === 'gold' ||
        parsed.accentPreset === 'sapphire' ||
        parsed.accentPreset === 'plum' ||
        parsed.accentPreset === 'emerald'
          ? parsed.accentPreset
          : DEFAULT_CUSTOMIZATION_PREFS.accentPreset,
      chatWallpaper:
        parsed.chatWallpaper === 'sand' ||
        parsed.chatWallpaper === 'emerald_mist' ||
        parsed.chatWallpaper === 'obsidian' ||
        parsed.chatWallpaper === 'default'
          ? parsed.chatWallpaper
          : DEFAULT_CUSTOMIZATION_PREFS.chatWallpaper,
      bubbleStyle:
        parsed.bubbleStyle === 'capsule' ||
        parsed.bubbleStyle === 'compact' ||
        parsed.bubbleStyle === 'classic'
          ? parsed.bubbleStyle
          : DEFAULT_CUSTOMIZATION_PREFS.bubbleStyle,
      reactionEmojis: reactions,
      showStoriesRow:
        typeof parsed.showStoriesRow === 'boolean'
          ? parsed.showStoriesRow
          : DEFAULT_CUSTOMIZATION_PREFS.showStoriesRow,
      showGreeting:
        typeof parsed.showGreeting === 'boolean'
          ? parsed.showGreeting
          : DEFAULT_CUSTOMIZATION_PREFS.showGreeting,
      rowDensity:
        parsed.rowDensity === 'compact' || parsed.rowDensity === 'comfortable'
          ? parsed.rowDensity
          : DEFAULT_CUSTOMIZATION_PREFS.rowDensity,
      dockStyle:
        parsed.dockStyle === 'capsule_minimal' || parsed.dockStyle === 'capsule_labeled'
          ? parsed.dockStyle
          : DEFAULT_CUSTOMIZATION_PREFS.dockStyle,
      dockBarStyle:
        parsed.dockBarStyle === 'floating_capsule' ||
        parsed.dockBarStyle === 'expanding_pill' ||
        parsed.dockBarStyle === 'glass_capsule' ||
        parsed.dockBarStyle === 'simple_flat' ||
        parsed.dockBarStyle === 'center_orb'
          ? parsed.dockBarStyle
          : DEFAULT_CUSTOMIZATION_PREFS.dockBarStyle,
      dockAnimStyle:
        parsed.dockAnimStyle === 'liquid_glow' ||
        parsed.dockAnimStyle === 'squish_pop' ||
        parsed.dockAnimStyle === 'spring_bounce'
          ? parsed.dockAnimStyle
          : DEFAULT_CUSTOMIZATION_PREFS.dockAnimStyle,
      filterBarStyle:
        parsed.filterBarStyle === 'underline' ||
        parsed.filterBarStyle === 'segmented' ||
        parsed.filterBarStyle === 'capsule'
          ? parsed.filterBarStyle
          : DEFAULT_CUSTOMIZATION_PREFS.filterBarStyle,
      iconPackStyle:
        parsed.iconPackStyle === 'bulk_duotone' ||
        parsed.iconPackStyle === 'glass_squircle' ||
        parsed.iconPackStyle === 'bold_solid' ||
        parsed.iconPackStyle === 'monoline' ||
        parsed.iconPackStyle === 'crescent_prism' ||
        parsed.iconPackStyle === 'two_tone'
          ? parsed.iconPackStyle
          : DEFAULT_CUSTOMIZATION_PREFS.iconPackStyle,
      cameraIconStyle:
        parsed.cameraIconStyle === 'crescent_shutter' ||
        parsed.cameraIconStyle === 'prism_viewfinder' ||
        parsed.cameraIconStyle === 'dual_aperture' ||
        parsed.cameraIconStyle === 'optical_ring'
          ? parsed.cameraIconStyle
          : DEFAULT_CUSTOMIZATION_PREFS.cameraIconStyle,
      endCallStyle:
        parsed.endCallStyle === 'circle' ||
        parsed.endCallStyle === 'glass' ||
        parsed.endCallStyle === 'pill'
          ? parsed.endCallStyle
          : DEFAULT_CUSTOMIZATION_PREFS.endCallStyle,
      fontPersonality:
        parsed.fontPersonality === 'enterprise' ||
        parsed.fontPersonality === 'rounded' ||
        parsed.fontPersonality === 'reader' ||
        parsed.fontPersonality === 'geometric'
          ? parsed.fontPersonality
          : DEFAULT_CUSTOMIZATION_PREFS.fontPersonality,
      fontSizeScale:
        parsed.fontSizeScale === 'sm' ||
        parsed.fontSizeScale === 'lg' ||
        parsed.fontSizeScale === 'xl' ||
        parsed.fontSizeScale === 'md'
          ? parsed.fontSizeScale
          : DEFAULT_CUSTOMIZATION_PREFS.fontSizeScale,
      textWeight:
        parsed.textWeight === 'bold' || parsed.textWeight === 'regular'
          ? parsed.textWeight
          : DEFAULT_CUSTOMIZATION_PREFS.textWeight,
      numeralStyle:
        parsed.numeralStyle === 'arabic' || parsed.numeralStyle === 'western'
          ? parsed.numeralStyle
          : DEFAULT_CUSTOMIZATION_PREFS.numeralStyle,
      customGreeting:
        typeof parsed.customGreeting === 'string'
          ? parsed.customGreeting.slice(0, 60)
          : DEFAULT_CUSTOMIZATION_PREFS.customGreeting,
      vibeChip:
        typeof parsed.vibeChip === 'string' && parsed.vibeChip.trim()
          ? parsed.vibeChip.slice(0, 28)
          : DEFAULT_CUSTOMIZATION_PREFS.vibeChip,
      composerShortcut:
        parsed.composerShortcut === 'none' || parsed.composerShortcut === 'camera'
          ? parsed.composerShortcut
          : DEFAULT_CUSTOMIZATION_PREFS.composerShortcut,
      showQuickLensOnRow:
        typeof parsed.showQuickLensOnRow === 'boolean'
          ? parsed.showQuickLensOnRow
          : DEFAULT_CUSTOMIZATION_PREFS.showQuickLensOnRow,
    };
  } catch {
    return DEFAULT_CUSTOMIZATION_PREFS;
  }
}

export function getFontScaleMultiplier(scale: FontSizeScale): number {
  if (scale === 'sm') return 0.9;
  if (scale === 'lg') return 1.12;
  if (scale === 'xl') return 1.24;
  return 1;
}

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'] as const;

export function formatHalaDigits(
  value: string | number,
  numeralStyle: NumeralStylePreset
): string {
  const str = String(value);
  if (numeralStyle !== 'arabic') return str;
  return str.replace(/[0-9]/g, (d) => ARABIC_DIGITS[Number(d)] ?? d);
}

export function getTypographyTokens(
  prefs: HalaCustomizationPrefs,
  isRtl: boolean
): {
  bodyFontWeight: '400' | '500' | '600' | '700';
  titleFontWeight: '700' | '800' | '900';
  letterSpacing: number;
  lineHeightBoost: number;
  scale: number;
  fontFamilyHint: string | undefined;
} {
  const scale = getFontScaleMultiplier(prefs.fontSizeScale);
  const isBold = prefs.textWeight === 'bold';
  const bodyFontWeight = isBold ? '600' : prefs.fontPersonality === 'enterprise' ? '500' : '400';
  const titleFontWeight =
    isBold || prefs.fontPersonality === 'geometric' ? '800' : '700';
  // Keep letterSpacing strictly 0 for connected Arabic script so dots/ligatures stay sharp
  const letterSpacing = isRtl
    ? 0
    : prefs.fontPersonality === 'enterprise'
      ? 0.15
      : prefs.fontPersonality === 'reader'
        ? 0.25
        : 0;
  const lineHeightBoost =
    (isRtl ? 3 : 0) + (prefs.fontPersonality === 'reader' ? 3 : prefs.fontPersonality === 'rounded' ? 1.5 : 0);

  let fontFamilyHint: string | undefined;
  if (prefs.fontPersonality === 'enterprise') {
    fontFamilyHint = isRtl ? 'sans-serif' : 'sans-serif-medium';
  } else if (prefs.fontPersonality === 'rounded') {
    fontFamilyHint = 'sans-serif-light';
  } else if (prefs.fontPersonality === 'reader') {
    fontFamilyHint = 'serif';
  }

  return {
    bodyFontWeight,
    titleFontWeight,
    letterSpacing,
    lineHeightBoost,
    scale,
    fontFamilyHint,
  };
}

export interface HalaPalette {
  mode: ThemeMode;
  isDark: boolean;
  canvas: string;
  surface: string;
  surfaceElevated: string;
  surfaceMuted: string;
  surfaceTinted: string;
  chatCanvas: string;
  inkPrimary: string;
  inkSecondary: string;
  inkMuted: string;
  border: string;
  borderSubtle: string;
  primary: string;
  primaryDark: string;
  primarySoft: string;
  primaryTintText: string;
  gold: string;
  goldSoft: string;
  goldInk: string;
  bubbleMine: string;
  bubblePeer: string;
  bubblePeerBorder: string;
  danger: string;
  dangerSoft: string;
  success: string;
  tabBarBg: string;
  statusBarBg: string;
  statusBarStyle: 'light-content' | 'dark-content';
  inputBg: string;
  overlayBg: string;
}

export const LIGHT_PALETTE: HalaPalette = {
  mode: 'light',
  isDark: false,
  canvas: '#F8FAFC',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#E2E8F0',
  surfaceTinted: '#F0FDFA',
  chatCanvas: '#EFEAE2',
  inkPrimary: '#112330',
  inkSecondary: '#475569',
  inkMuted: '#94A3B8',
  border: '#E2E8F0',
  borderSubtle: '#F1F5F9',
  primary: '#087F75',
  primaryDark: '#066355',
  primarySoft: '#CCFBF1',
  primaryTintText: '#087F75',
  gold: '#F5C451',
  goldSoft: '#FEF9C3',
  goldInk: '#04472B',
  bubbleMine: '#087F75',
  bubblePeer: '#FFFFFF',
  bubblePeerBorder: '#E2E8F0',
  danger: '#E11D48',
  dangerSoft: '#FFF1F2',
  success: '#10B981',
  tabBarBg: '#FFFFFF',
  statusBarBg: '#F8FAFC',
  statusBarStyle: 'dark-content',
  inputBg: '#EDF2F7',
  overlayBg: 'rgba(15, 23, 42, 0.55)',
};

export const DARK_PALETTE: HalaPalette = {
  mode: 'dark',
  isDark: true,
  canvas: '#0B141A',
  surface: '#111B21',
  surfaceElevated: '#18242C',
  surfaceMuted: '#1E2C35',
  surfaceTinted: '#0D2B2A',
  chatCanvas: '#0B141A',
  inkPrimary: '#F1F5F9',
  inkSecondary: '#94A3B8',
  inkMuted: '#64748B',
  border: '#1F2D37',
  borderSubtle: '#17232C',
  primary: '#087F75',
  primaryDark: '#065F56',
  primarySoft: '#134E4A',
  primaryTintText: '#2DD4BF',
  gold: '#F5C451',
  goldSoft: '#3B2F0B',
  goldInk: '#04472B',
  bubbleMine: '#087F75',
  bubblePeer: '#1E293B',
  bubblePeerBorder: '#28364A',
  danger: '#FB7185',
  dangerSoft: '#3B1120',
  success: '#34D399',
  tabBarBg: '#111B21',
  statusBarBg: '#0B141A',
  statusBarStyle: 'light-content',
  inputBg: '#1B2832',
  overlayBg: 'rgba(2, 6, 12, 0.72)',
};

const ACCENT_TOKENS: Record<
  AccentPreset,
  {
    primary: string;
    primaryDark: string;
    lightSoft: string;
    darkSoft: string;
    lightText: string;
    darkText: string;
    lightSurfaceTinted: string;
    darkSurfaceTinted: string;
  }
> = {
  emerald: {
    primary: '#087F75',
    primaryDark: '#066355',
    lightSoft: '#CCFBF1',
    darkSoft: '#134E4A',
    lightText: '#087F75',
    darkText: '#2DD4BF',
    lightSurfaceTinted: '#F0FDFA',
    darkSurfaceTinted: '#0D2B2A',
  },
  gold: {
    primary: '#B45309',
    primaryDark: '#92400E',
    lightSoft: '#FEF3C7',
    darkSoft: '#451A03',
    lightText: '#B45309',
    darkText: '#F5C451',
    lightSurfaceTinted: '#FFFBEB',
    darkSurfaceTinted: '#271A08',
  },
  sapphire: {
    primary: '#0F4C81',
    primaryDark: '#0A365C',
    lightSoft: '#DBEAFE',
    darkSoft: '#1E3A5F',
    lightText: '#0F4C81',
    darkText: '#60A5FA',
    lightSurfaceTinted: '#EFF6FF',
    darkSurfaceTinted: '#0F223A',
  },
  plum: {
    primary: '#6D28D9',
    primaryDark: '#5B21B6',
    lightSoft: '#EDE9FE',
    darkSoft: '#3B1D6E',
    lightText: '#6D28D9',
    darkText: '#C4B5FD',
    lightSurfaceTinted: '#F5F3FF',
    darkSurfaceTinted: '#1E1138',
  },
};

export function resolveHalaPalette(
  mode: ThemeMode,
  prefs: HalaCustomizationPrefs = DEFAULT_CUSTOMIZATION_PREFS
): HalaPalette {
  const base = mode === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
  const accent = ACCENT_TOKENS[prefs.accentPreset] || ACCENT_TOKENS.emerald;

  let chatCanvas = base.chatCanvas;
  if (prefs.chatWallpaper === 'sand') {
    chatCanvas = mode === 'dark' ? '#17130E' : '#F4ECE1';
  } else if (prefs.chatWallpaper === 'emerald_mist') {
    chatCanvas = mode === 'dark' ? '#071B1A' : '#E7F4F1';
  } else if (prefs.chatWallpaper === 'obsidian') {
    chatCanvas = mode === 'dark' ? '#05080D' : '#E2E8F0';
  }

  return {
    ...base,
    primary: accent.primary,
    primaryDark: accent.primaryDark,
    primarySoft: mode === 'dark' ? accent.darkSoft : accent.lightSoft,
    primaryTintText: mode === 'dark' ? accent.darkText : accent.lightText,
    surfaceTinted: mode === 'dark' ? accent.darkSurfaceTinted : accent.lightSurfaceTinted,
    bubbleMine: accent.primary,
    chatCanvas,
  };
}

interface HalaThemeContextValue {
  mode: ThemeMode;
  palette: HalaPalette;
  prefs: HalaCustomizationPrefs;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
  updatePrefs: (patch: Partial<HalaCustomizationPrefs>) => void;
  resetPrefs: () => void;
}

const HalaThemeContext = createContext<HalaThemeContextValue>({
  mode: 'light',
  palette: LIGHT_PALETTE,
  prefs: DEFAULT_CUSTOMIZATION_PREFS,
  setMode: () => {},
  toggleMode: () => {},
  updatePrefs: () => {},
  resetPrefs: () => {},
});

export function HalaThemeProvider({
  mode,
  prefs = DEFAULT_CUSTOMIZATION_PREFS,
  setMode,
  toggleMode,
  updatePrefs = () => {},
  resetPrefs = () => {},
  children,
}: {
  mode: ThemeMode;
  prefs?: HalaCustomizationPrefs;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
  updatePrefs?: (patch: Partial<HalaCustomizationPrefs>) => void;
  resetPrefs?: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const value = useMemo<HalaThemeContextValue>(
    () => ({
      mode,
      palette: resolveHalaPalette(mode, prefs),
      prefs,
      setMode,
      toggleMode,
      updatePrefs,
      resetPrefs,
    }),
    [mode, prefs, setMode, toggleMode, updatePrefs, resetPrefs]
  );

  return <HalaThemeContext.Provider value={value}>{children}</HalaThemeContext.Provider>;
}

export function useHalaTheme(): HalaThemeContextValue {
  return useContext(HalaThemeContext);
}

import React, { useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  CUSTOM_EMOJI_CHOICES,
  REACTION_PACK_PRESETS,
  VIBE_PRESETS,
  formatHalaDigits,
  getTypographyTokens,
  useHalaTheme,
  type AccentPreset,
  type BubbleStylePreset,
  type CameraIconStylePreset,
  type ChatWallpaperPreset,
  type DockAnimPreset,
  type DockBarStylePreset,
  type EndCallStylePreset,
  type FilterBarStylePreset,
  type FontPersonalityPreset,
  type FontSizeScale,
  type IconPackStylePreset,
} from '../theme/halaTheme';
import {
  HalaEndCallIcon,
  HalaLensIcon,
  HalaTabIcon,
  HalaVideoCallIcon,
  HalaVoiceCallIcon,
} from './HalaIcons';

type StudioTab = 'emojis' | 'icons' | 'bars' | 'text';

interface PersonalizeSheetProps {
  visible: boolean;
  isRtl: boolean;
  onClose: () => void;
}

const ACCENT_OPTIONS: ReadonlyArray<{
  id: AccentPreset;
  en: string;
  ar: string;
  swatch: string;
}> = [
  { id: 'emerald', en: 'Emerald', ar: 'زمردي', swatch: '#087F75' },
  { id: 'gold', en: 'Desert Gold', ar: 'ذهبي', swatch: '#B45309' },
  { id: 'sapphire', en: 'Sapphire', ar: 'ياقوتي', swatch: '#0F4C81' },
  { id: 'plum', en: 'Royal Plum', ar: 'أرجواني', swatch: '#6D28D9' },
];

const WALLPAPER_OPTIONS: ReadonlyArray<{
  id: ChatWallpaperPreset;
  en: string;
  ar: string;
  previewLight: string;
  previewDark: string;
}> = [
  { id: 'default', en: 'Classic', ar: 'كلاسيكي', previewLight: '#EFEAE2', previewDark: '#0B141A' },
  { id: 'sand', en: 'Warm Sand', ar: 'رملي', previewLight: '#F4ECE1', previewDark: '#17130E' },
  {
    id: 'emerald_mist',
    en: 'Emerald Mist',
    ar: 'ضباب الزمرد',
    previewLight: '#E7F4F1',
    previewDark: '#071B1A',
  },
  { id: 'obsidian', en: 'Obsidian', ar: 'أوبسيديان', previewLight: '#E2E8F0', previewDark: '#05080D' },
];

const BUBBLE_OPTIONS: ReadonlyArray<{
  id: BubbleStylePreset;
  en: string;
  ar: string;
}> = [
  { id: 'classic', en: 'Classic', ar: 'كلاسيكي' },
  { id: 'capsule', en: 'Capsule', ar: 'كبسولة' },
  { id: 'compact', en: 'Compact', ar: 'مدمج' },
];

const ICON_PACK_OPTIONS: ReadonlyArray<{
  id: IconPackStylePreset;
  en: string;
  ar: string;
}> = [
  { id: 'two_tone', en: 'Two-Tone', ar: 'ثنائي اللون' },
  { id: 'bulk_duotone', en: 'Bulk Duotone', ar: 'ناعم مزدوج' },
  { id: 'glass_squircle', en: 'Glass 2.0', ar: 'زجاجي' },
  { id: 'bold_solid', en: 'Bold Solid', ar: 'ممتلئ' },
  { id: 'monoline', en: '2px Line', ar: 'خط رفيع' },
  { id: 'crescent_prism', en: 'Crescent', ar: 'هلال هلا' },
];

const CAMERA_STYLE_OPTIONS: ReadonlyArray<{
  id: CameraIconStylePreset;
  en: string;
  ar: string;
}> = [
  { id: 'optical_ring', en: 'Optical Ring', ar: 'عدسة دائرية' },
  { id: 'crescent_shutter', en: 'Crescent Iris', ar: 'غالق هلالي' },
  { id: 'prism_viewfinder', en: 'Prism Cam', ar: 'منشور بصري' },
  { id: 'dual_aperture', en: 'Dual Aperture', ar: 'فتحة مزدوجة' },
];

const END_CALL_OPTIONS: ReadonlyArray<{
  id: EndCallStylePreset;
  en: string;
  ar: string;
}> = [
  { id: 'pill', en: 'Red Pill', ar: 'كبسولة' },
  { id: 'circle', en: 'Crimson Circle', ar: 'دائري' },
  { id: 'glass', en: 'Glass Tile', ar: 'زجاجي' },
];

const DOCK_BAR_OPTIONS: ReadonlyArray<{
  id: DockBarStylePreset;
  en: string;
  ar: string;
}> = [
  { id: 'center_orb', en: 'Center + Orb', ar: 'شريط + مرتفع' },
  { id: 'floating_capsule', en: 'Capsule', ar: 'كبسولة عائمة' },
  { id: 'expanding_pill', en: 'Expanding', ar: 'متمدد نشط' },
  { id: 'glass_capsule', en: 'Glass Bar', ar: 'كبسولة زجاجية' },
  { id: 'simple_flat', en: 'Simple Flat', ar: 'بسيط مسطح' },
];

const DOCK_ANIM_OPTIONS: ReadonlyArray<{
  id: DockAnimPreset;
  en: string;
  ar: string;
}> = [
  { id: 'spring_bounce', en: 'Spring Bounce', ar: 'ارتداد مرن' },
  { id: 'liquid_glow', en: 'Liquid Glow', ar: 'توهج سائل' },
  { id: 'squish_pop', en: 'Squish Pop', ar: 'ضغطة حيوية' },
];

const FILTER_BAR_OPTIONS: ReadonlyArray<{
  id: FilterBarStylePreset;
  en: string;
  ar: string;
}> = [
  { id: 'capsule', en: 'Capsule', ar: 'كبسولة' },
  { id: 'underline', en: 'Underline', ar: 'خط سفلي' },
  { id: 'segmented', en: 'Segmented', ar: 'بطاقات' },
];

const FONT_PERSONALITIES: ReadonlyArray<{
  id: FontPersonalityPreset;
  en: string;
  ar: string;
  sample: string;
}> = [
  { id: 'geometric', en: 'Geometric', ar: 'هندسي عصري', sample: 'Hala • هلا' },
  { id: 'enterprise', en: 'Clean Crisp', ar: 'واضح دقيق', sample: 'IBM • أسلوب' },
  { id: 'rounded', en: 'Warm Soft', ar: 'ناعم ودود', sample: 'Soft • لطيف' },
  { id: 'reader', en: 'Editorial', ar: 'قراءة مريحة', sample: 'Serif • أنيق' },
];

const FONT_SIZES: ReadonlyArray<{ id: FontSizeScale; label: string }> = [
  { id: 'sm', label: 'S' },
  { id: 'md', label: 'M' },
  { id: 'lg', label: 'L' },
  { id: 'xl', label: 'XL' },
];

export function PersonalizeSheet({
  visible,
  isRtl,
  onClose,
}: PersonalizeSheetProps): React.JSX.Element {
  const { mode, palette, prefs, setMode, updatePrefs, resetPrefs } = useHalaTheme();
  const [tab, setTab] = useState<StudioTab>('emojis');
  const [selectedSlot, setSelectedSlot] = useState<number>(0);

  const typo = getTypographyTokens(prefs, isRtl);

  const handleAssignSlotEmoji = (emoji: string) => {
    const next = [...prefs.reactionEmojis];
    while (next.length < 6) next.push('❤️');
    next[selectedSlot] = emoji;
    updatePrefs({ reactionEmojis: next });
  };

  const previewBubbleRadius =
    prefs.bubbleStyle === 'capsule' ? 22 : prefs.bubbleStyle === 'compact' ? 10 : 18;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <TouchableOpacity
        style={[styles.backdrop, { backgroundColor: palette.overlayBg }]}
        activeOpacity={1}
        onPress={onClose}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={[
            styles.sheet,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
          onPress={() => {}}
        >
          <View style={[styles.handle, { backgroundColor: palette.border }]} />

          <View style={[styles.header, { borderBottomColor: palette.borderSubtle }]}>
            <View>
              <Text style={[styles.title, { color: palette.inkPrimary }]}>
                {isRtl ? 'استوديو تخصيص هلا' : 'Hala Personalize Studio'}
              </Text>
              <Text style={[styles.subtitle, { color: palette.inkSecondary }]}>
                {isRtl
                  ? 'الإيموجي، الأيقونات، الأشرطة، والخطوط'
                  : 'Emojis, 6 icon styles, animated bars & fonts'}
              </Text>
            </View>
            <TouchableOpacity
              style={[styles.closeBtn, { backgroundColor: palette.inputBg }]}
              onPress={onClose}
            >
              <Text style={[styles.closeText, { color: palette.inkSecondary }]}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* 4-Tab Capsule Selector */}
          <View
            style={[
              styles.tabTrack,
              { backgroundColor: palette.inputBg, borderColor: palette.border },
            ]}
          >
            {(
              [
                { id: 'emojis', en: 'Emojis', ar: 'إيموجي' },
                { id: 'icons', en: 'Icons', ar: 'أيقونات' },
                { id: 'bars', en: 'Bars', ar: 'أشرطة' },
                { id: 'text', en: 'Text', ar: 'خطوط' },
              ] as const
            ).map((item) => {
              const active = tab === item.id;
              return (
                <TouchableOpacity
                  key={item.id}
                  style={[styles.tabPill, active && { backgroundColor: palette.primary }]}
                  onPress={() => setTab(item.id)}
                >
                  <Text
                    style={[
                      styles.tabText,
                      { color: active ? '#FFFFFF' : palette.inkSecondary },
                    ]}
                    numberOfLines={1}
                  >
                    {isRtl ? item.ar : item.en}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
            {/* TAB 1: EMOJIS & GEN-Z VIBE CHIPS */}
            {tab === 'emojis' && (
              <>
                <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                  {isRtl ? 'حالة المزاج (Gen-Z Vibe Chip)' : 'Gen-Z Live Vibe Chip'}
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.vibeRow}
                >
                  {VIBE_PRESETS.map((v) => {
                    const active = prefs.vibeChip === v.id;
                    return (
                      <TouchableOpacity
                        key={v.id}
                        style={[
                          styles.vibeChipBtn,
                          {
                            backgroundColor: active ? palette.primarySoft : palette.inputBg,
                            borderColor: active ? palette.primary : palette.border,
                          },
                        ]}
                        onPress={() => updatePrefs({ vibeChip: v.id })}
                      >
                        <Text style={styles.vibeEmoji}>{v.emoji}</Text>
                        <Text
                          style={[
                            styles.vibeText,
                            { color: active ? palette.primaryTintText : palette.inkPrimary },
                          ]}
                        >
                          {isRtl ? v.ar : v.en}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                  {isRtl ? 'باقات التفاعل السريع' : 'Reaction Presets'}
                </Text>
                <View style={styles.presetRow}>
                  {REACTION_PACK_PRESETS.map((pack) => {
                    const isCurrent = pack.emojis.join('|') === prefs.reactionEmojis.join('|');
                    return (
                      <TouchableOpacity
                        key={pack.id}
                        style={[
                          styles.presetCard,
                          {
                            backgroundColor: isCurrent ? palette.primarySoft : palette.inputBg,
                            borderColor: isCurrent ? palette.primary : palette.border,
                          },
                        ]}
                        onPress={() => updatePrefs({ reactionEmojis: [...pack.emojis] })}
                      >
                        <Text
                          style={[
                            styles.presetName,
                            { color: isCurrent ? palette.primaryTintText : palette.inkPrimary },
                          ]}
                        >
                          {isRtl ? pack.labelAr : pack.labelEn}
                        </Text>
                        <Text style={styles.presetSample}>{pack.emojis.slice(0, 4).join(' ')}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                  {isRtl
                    ? 'اضغط على أي خانة لتغيير الإيموجي'
                    : 'Tap any slot to customize your 6 quick reactions'}
                </Text>
                <View style={styles.slotRow}>
                  {prefs.reactionEmojis.map((emoji, idx) => {
                    const active = selectedSlot === idx;
                    return (
                      <TouchableOpacity
                        key={`slot_${idx}`}
                        style={[
                          styles.slotPill,
                          {
                            backgroundColor: active ? palette.primarySoft : palette.inputBg,
                            borderColor: active ? palette.primary : palette.border,
                          },
                        ]}
                        onPress={() => setSelectedSlot(idx)}
                      >
                        <Text style={styles.slotEmoji}>{emoji}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={styles.emojiGrid}>
                  {CUSTOM_EMOJI_CHOICES.map((emoji) => (
                    <TouchableOpacity
                      key={`pick_${emoji}`}
                      style={[
                        styles.emojiTile,
                        {
                          backgroundColor: palette.inputBg,
                          borderColor:
                            prefs.reactionEmojis[selectedSlot] === emoji
                              ? palette.primary
                              : palette.borderSubtle,
                        },
                      ]}
                      onPress={() => handleAssignSlotEmoji(emoji)}
                    >
                      <Text style={styles.emojiTileGlyph}>{emoji}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}

            {/* TAB 2: 6 ICON STYLES, 4 CAMERA LENS, 3 END CALL */}
            {tab === 'icons' && (
              <>
                <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                  {isRtl ? '6 أنماط أيقونات فريدة' : '6 Unique App Icon Styles'}
                </Text>
                <View style={styles.cardGrid2}>
                  {ICON_PACK_OPTIONS.map((opt) => {
                    const active = prefs.iconPackStyle === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        style={[
                          styles.iconStyleCard,
                          {
                            backgroundColor: active ? palette.primarySoft : palette.inputBg,
                            borderColor: active ? palette.primary : palette.border,
                            borderWidth: active ? 2 : 1,
                          },
                        ]}
                        onPress={() => updatePrefs({ iconPackStyle: opt.id })}
                      >
                        <View style={styles.iconPreviewRow}>
                          <HalaTabIcon
                            tab="chats"
                            size={18}
                            color={palette.primaryTintText}
                            accentColor={palette.gold}
                            styleOverride={opt.id}
                          />
                          <HalaVoiceCallIcon
                            size={17}
                            color={palette.primaryTintText}
                            accentColor={palette.gold}
                            styleOverride={opt.id}
                          />
                          <HalaVideoCallIcon
                            size={18}
                            color={palette.primaryTintText}
                            accentColor={palette.gold}
                            styleOverride={opt.id}
                          />
                          <HalaLensIcon
                            size={18}
                            color={palette.primaryTintText}
                            accentColor={palette.gold}
                            styleOverride={opt.id}
                          />
                        </View>
                        <Text
                          style={[
                            styles.cardOptionTitle,
                            { color: active ? palette.primaryTintText : palette.inkPrimary },
                          ]}
                        >
                          {isRtl ? opt.ar : opt.en}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                  {isRtl ? 'أيقونة كاميرا هلا (4 تصاميم)' : 'Hala Camera Lens Style (4 Concepts)'}
                </Text>
                <View style={styles.swatchRow}>
                  {CAMERA_STYLE_OPTIONS.map((cam) => {
                    const active = prefs.cameraIconStyle === cam.id;
                    return (
                      <TouchableOpacity
                        key={cam.id}
                        style={[
                          styles.swatchCard,
                          {
                            backgroundColor: active ? palette.primarySoft : palette.inputBg,
                            borderColor: active ? palette.primary : palette.border,
                            borderWidth: active ? 2 : 1,
                          },
                        ]}
                        onPress={() => updatePrefs({ cameraIconStyle: cam.id })}
                      >
                        <HalaLensIcon
                          size={22}
                          color={palette.primaryTintText}
                          accentColor={palette.gold}
                          cameraStyleOverride={cam.id}
                        />
                        <Text
                          style={[styles.swatchText, { color: palette.inkPrimary }]}
                          numberOfLines={1}
                        >
                          {isRtl ? cam.ar : cam.en}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                  {isRtl ? 'زر إنهاء المكالمة' : 'End Call Button Style'}
                </Text>
                <View style={styles.swatchRow}>
                  {END_CALL_OPTIONS.map((endOpt) => {
                    const active = prefs.endCallStyle === endOpt.id;
                    return (
                      <TouchableOpacity
                        key={endOpt.id}
                        style={[
                          styles.swatchCard,
                          {
                            backgroundColor: active ? palette.primarySoft : palette.inputBg,
                            borderColor: active ? palette.primary : palette.border,
                            borderWidth: active ? 2 : 1,
                          },
                        ]}
                        onPress={() => updatePrefs({ endCallStyle: endOpt.id })}
                      >
                        <View
                          style={[
                            styles.endCallMiniBadge,
                            endOpt.id === 'circle' && { width: 32, borderRadius: 16 },
                            endOpt.id === 'glass' && {
                              backgroundColor: 'rgba(225, 29, 72, 0.22)',
                              borderWidth: 1,
                              borderColor: '#FB7185',
                            },
                          ]}
                        >
                          <HalaEndCallIcon
                            size={16}
                            color={endOpt.id === 'glass' ? '#E11D48' : '#FFFFFF'}
                          />
                        </View>
                        <Text style={[styles.swatchText, { color: palette.inkPrimary }]}>
                          {isRtl ? endOpt.ar : endOpt.en}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}

            {/* TAB 3: BARS, ANIMATIONS & LAYOUTS */}
            {tab === 'bars' && (
              <>
                <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                  {isRtl ? 'نمط شريط التنقل السفلي (5 أنماط)' : 'Bottom Navigation Bar Style (5 Styles)'}
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.vibeRow}
                >
                  {DOCK_BAR_OPTIONS.map((opt) => {
                    const active = prefs.dockBarStyle === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        style={[
                          styles.vibeChipBtn,
                          {
                            backgroundColor: active ? palette.primary : palette.inputBg,
                            borderColor: active ? palette.primary : palette.border,
                          },
                        ]}
                        onPress={() => updatePrefs({ dockBarStyle: opt.id })}
                      >
                        <Text
                          style={[
                            styles.vibeText,
                            { color: active ? '#FFFFFF' : palette.inkPrimary },
                          ]}
                        >
                          {isRtl ? opt.ar : opt.en}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                  {isRtl ? 'حركة النقر على الشريط (Gen-Z Animation)' : 'Tab Click Animation'}
                </Text>
                <View
                  style={[
                    styles.segBar,
                    { backgroundColor: palette.inputBg, borderColor: palette.border },
                  ]}
                >
                  {DOCK_ANIM_OPTIONS.map((animOpt) => {
                    const active = prefs.dockAnimStyle === animOpt.id;
                    return (
                      <TouchableOpacity
                        key={animOpt.id}
                        style={[
                          styles.segItem,
                          active && { backgroundColor: palette.surface },
                        ]}
                        onPress={() => updatePrefs({ dockAnimStyle: animOpt.id })}
                      >
                        <Text
                          style={[
                            styles.segText,
                            { color: active ? palette.primaryTintText : palette.inkSecondary },
                          ]}
                          numberOfLines={1}
                        >
                          {isRtl ? animOpt.ar : animOpt.en}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                  {isRtl ? 'نمط شريط التصنيف (Filter Bar)' : 'Filter Bar Style'}
                </Text>
                <View
                  style={[
                    styles.segBar,
                    { backgroundColor: palette.inputBg, borderColor: palette.border },
                  ]}
                >
                  {FILTER_BAR_OPTIONS.map((fOpt) => {
                    const active = prefs.filterBarStyle === fOpt.id;
                    return (
                      <TouchableOpacity
                        key={fOpt.id}
                        style={[
                          styles.segItem,
                          active && { backgroundColor: palette.surface },
                        ]}
                        onPress={() => updatePrefs({ filterBarStyle: fOpt.id })}
                      >
                        <Text
                          style={[
                            styles.segText,
                            { color: active ? palette.primaryTintText : palette.inkSecondary },
                          ]}
                        >
                          {isRtl ? fOpt.ar : fOpt.en}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                  {isRtl ? 'عرض التسميات والكثافة' : 'Labels & Row Density'}
                </Text>
                <View
                  style={[
                    styles.segBar,
                    { backgroundColor: palette.inputBg, borderColor: palette.border },
                  ]}
                >
                  <TouchableOpacity
                    style={[
                      styles.segItem,
                      prefs.dockStyle === 'capsule_labeled' && { backgroundColor: palette.surface },
                    ]}
                    onPress={() => updatePrefs({ dockStyle: 'capsule_labeled' })}
                  >
                    <Text
                      style={[
                        styles.segText,
                        {
                          color:
                            prefs.dockStyle === 'capsule_labeled'
                              ? palette.primaryTintText
                              : palette.inkSecondary,
                        },
                      ]}
                    >
                      {isRtl ? 'مع أسماء' : 'With Labels'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.segItem,
                      prefs.dockStyle === 'capsule_minimal' && { backgroundColor: palette.surface },
                    ]}
                    onPress={() => updatePrefs({ dockStyle: 'capsule_minimal' })}
                  >
                    <Text
                      style={[
                        styles.segText,
                        {
                          color:
                            prefs.dockStyle === 'capsule_minimal'
                              ? palette.primaryTintText
                              : palette.inkSecondary,
                        },
                      ]}
                    >
                      {isRtl ? 'أيقونات فقط' : 'Icons Only'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={[
                    styles.toggleRow,
                    { backgroundColor: palette.inputBg, borderColor: palette.border },
                  ]}
                  onPress={() =>
                    updatePrefs({
                      rowDensity: prefs.rowDensity === 'compact' ? 'comfortable' : 'compact',
                    })
                  }
                >
                  <Text style={[styles.toggleLabel, { color: palette.inkPrimary }]}>
                    {isRtl ? 'قائمة محادثات مدمجة (Compact Rows)' : 'Compact Chat Rows'}
                  </Text>
                  <View
                    style={[
                      styles.switchTrack,
                      {
                        backgroundColor:
                          prefs.rowDensity === 'compact' ? palette.primary : palette.border,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.switchKnob,
                        prefs.rowDensity === 'compact' ? styles.switchOn : styles.switchOff,
                      ]}
                    />
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.toggleRow,
                    { backgroundColor: palette.inputBg, borderColor: palette.border },
                  ]}
                  onPress={() => updatePrefs({ showGreeting: !prefs.showGreeting })}
                >
                  <Text style={[styles.toggleLabel, { color: palette.inkPrimary }]}>
                    {isRtl ? 'إظهار عبارة الترحيب بالأعلى' : 'Show Top Greeting Banner'}
                  </Text>
                  <View
                    style={[
                      styles.switchTrack,
                      { backgroundColor: prefs.showGreeting ? palette.primary : palette.border },
                    ]}
                  >
                    <View
                      style={[
                        styles.switchKnob,
                        prefs.showGreeting ? styles.switchOn : styles.switchOff,
                      ]}
                    />
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.toggleRow,
                    { backgroundColor: palette.inputBg, borderColor: palette.border },
                  ]}
                  onPress={() => updatePrefs({ showStoriesRow: !prefs.showStoriesRow })}
                >
                  <Text style={[styles.toggleLabel, { color: palette.inkPrimary }]}>
                    {isRtl ? 'إظهار شريط القصص (Stories)' : 'Show Stories Strip'}
                  </Text>
                  <View
                    style={[
                      styles.switchTrack,
                      { backgroundColor: prefs.showStoriesRow ? palette.primary : palette.border },
                    ]}
                  >
                    <View
                      style={[
                        styles.switchKnob,
                        prefs.showStoriesRow ? styles.switchOn : styles.switchOff,
                      ]}
                    />
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.toggleRow,
                    { backgroundColor: palette.inputBg, borderColor: palette.border },
                  ]}
                  onPress={() =>
                    updatePrefs({
                      composerShortcut: prefs.composerShortcut === 'camera' ? 'none' : 'camera',
                    })
                  }
                >
                  <View style={styles.toggleLeftWithIcon}>
                    <View style={[styles.lensBadge, { backgroundColor: palette.primary }]}>
                      <HalaLensIcon size={15} color="#FFFFFF" accentColor={palette.gold} />
                    </View>
                    <Text style={[styles.toggleLabel, { color: palette.inkPrimary }]}>
                      {isRtl ? 'زر عدسة هلا في المحادثة' : 'Hala Lens Button in Chat Bar'}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.switchTrack,
                      {
                        backgroundColor:
                          prefs.composerShortcut === 'camera' ? palette.primary : palette.border,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.switchKnob,
                        prefs.composerShortcut === 'camera' ? styles.switchOn : styles.switchOff,
                      ]}
                    />
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.toggleRow,
                    { backgroundColor: palette.inputBg, borderColor: palette.border },
                  ]}
                  onPress={() => updatePrefs({ showQuickLensOnRow: !prefs.showQuickLensOnRow })}
                >
                  <Text style={[styles.toggleLabel, { color: palette.inkPrimary }]}>
                    {isRtl ? 'أيقونة العدسة بجانب كل محادثة' : 'Quick Lens Icon on Chat Rows'}
                  </Text>
                  <View
                    style={[
                      styles.switchTrack,
                      {
                        backgroundColor: prefs.showQuickLensOnRow ? palette.primary : palette.border,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.switchKnob,
                        prefs.showQuickLensOnRow ? styles.switchOn : styles.switchOff,
                      ]}
                    />
                  </View>
                </TouchableOpacity>
              </>
            )}

            {/* TAB 4: TEXT, FONTS, THEME & WALLPAPER */}
            {tab === 'text' && (
              <>
                <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                  {isRtl ? 'شخصية الخط (Bilingual Font Style)' : 'Font Personality'}
                </Text>
                <View style={styles.swatchRow}>
                  {FONT_PERSONALITIES.map((fp) => {
                    const active = prefs.fontPersonality === fp.id;
                    return (
                      <TouchableOpacity
                        key={fp.id}
                        style={[
                          styles.swatchCard,
                          {
                            backgroundColor: active ? palette.primarySoft : palette.inputBg,
                            borderColor: active ? palette.primary : palette.border,
                            borderWidth: active ? 2 : 1,
                          },
                        ]}
                        onPress={() => updatePrefs({ fontPersonality: fp.id })}
                      >
                        <Text style={[styles.fontSample, { color: palette.primaryTintText }]}>
                          {fp.sample}
                        </Text>
                        <Text
                          style={[styles.swatchText, { color: palette.inkPrimary }]}
                          numberOfLines={1}
                        >
                          {isRtl ? fp.ar : fp.en}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                  {isRtl ? 'حجم النص، الوزن، والأرقام' : 'Font Size, Weight & Numerals'}
                </Text>
                <View style={styles.textControlsRow}>
                  <View
                    style={[
                      styles.segBar,
                      { flex: 1.4, backgroundColor: palette.inputBg, borderColor: palette.border },
                    ]}
                  >
                    {FONT_SIZES.map((fs) => {
                      const active = prefs.fontSizeScale === fs.id;
                      return (
                        <TouchableOpacity
                          key={fs.id}
                          style={[styles.segItem, active && { backgroundColor: palette.surface }]}
                          onPress={() => updatePrefs({ fontSizeScale: fs.id })}
                        >
                          <Text
                            style={[
                              styles.segText,
                              { color: active ? palette.primaryTintText : palette.inkSecondary },
                            ]}
                          >
                            {fs.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <View
                    style={[
                      styles.segBar,
                      { flex: 1, backgroundColor: palette.inputBg, borderColor: palette.border },
                    ]}
                  >
                    <TouchableOpacity
                      style={[
                        styles.segItem,
                        prefs.numeralStyle === 'western' && { backgroundColor: palette.surface },
                      ]}
                      onPress={() => updatePrefs({ numeralStyle: 'western' })}
                    >
                      <Text
                        style={[
                          styles.segText,
                          {
                            color:
                              prefs.numeralStyle === 'western'
                                ? palette.primaryTintText
                                : palette.inkSecondary,
                          },
                        ]}
                      >
                        123
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.segItem,
                        prefs.numeralStyle === 'arabic' && { backgroundColor: palette.surface },
                      ]}
                      onPress={() => updatePrefs({ numeralStyle: 'arabic' })}
                    >
                      <Text
                        style={[
                          styles.segText,
                          {
                            color:
                              prefs.numeralStyle === 'arabic'
                                ? palette.primaryTintText
                                : palette.inkSecondary,
                          },
                        ]}
                      >
                        ١٢٣
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                <View
                  style={[
                    styles.segBar,
                    { backgroundColor: palette.inputBg, borderColor: palette.border },
                  ]}
                >
                  <TouchableOpacity
                    style={[
                      styles.segItem,
                      prefs.textWeight === 'regular' && { backgroundColor: palette.surface },
                    ]}
                    onPress={() => updatePrefs({ textWeight: 'regular' })}
                  >
                    <Text
                      style={[
                        styles.segText,
                        {
                          color:
                            prefs.textWeight === 'regular'
                              ? palette.primaryTintText
                              : palette.inkSecondary,
                        },
                      ]}
                    >
                      {isRtl ? 'عادي أنيق' : 'Clean Regular'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.segItem,
                      prefs.textWeight === 'bold' && { backgroundColor: palette.surface },
                    ]}
                    onPress={() => updatePrefs({ textWeight: 'bold' })}
                  >
                    <Text
                      style={[
                        styles.segText,
                        {
                          color:
                            prefs.textWeight === 'bold'
                              ? palette.primaryTintText
                              : palette.inkSecondary,
                          fontWeight: '900',
                        },
                      ]}
                    >
                      {isRtl ? 'عريض واضح' : 'Crisp Bold'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                  {isRtl ? 'عبارة الترحيب المخصصة' : 'Custom Home Greeting Tagline'}
                </Text>
                <TextInput
                  value={prefs.customGreeting}
                  onChangeText={(txt) => updatePrefs({ customGreeting: txt.slice(0, 60) })}
                  placeholder={
                    isRtl
                      ? 'اكتب عبارة ترحيبك الخاصة...'
                      : 'Enter custom tagline (leave blank for default)...'
                  }
                  placeholderTextColor={palette.inkMuted}
                  style={[
                    styles.greetingInput,
                    {
                      backgroundColor: palette.inputBg,
                      borderColor: palette.border,
                      color: palette.inkPrimary,
                      textAlign: isRtl ? 'right' : 'left',
                    },
                  ]}
                />

                <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                  {isRtl ? 'المظهر ولون الهوية' : 'Mode & Accent Color'}
                </Text>
                <View
                  style={[
                    styles.segBar,
                    { backgroundColor: palette.inputBg, borderColor: palette.border },
                  ]}
                >
                  <TouchableOpacity
                    style={[styles.segItem, mode === 'light' && { backgroundColor: palette.surface }]}
                    onPress={() => setMode('light')}
                  >
                    <Text
                      style={[
                        styles.segText,
                        { color: mode === 'light' ? palette.primaryTintText : palette.inkSecondary },
                      ]}
                    >
                      {isRtl ? '☀️ فاتح' : '☀️ Light'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.segItem, mode === 'dark' && { backgroundColor: palette.surface }]}
                    onPress={() => setMode('dark')}
                  >
                    <Text
                      style={[
                        styles.segText,
                        { color: mode === 'dark' ? palette.primaryTintText : palette.inkSecondary },
                      ]}
                    >
                      {isRtl ? '🌙 داكن' : '🌙 Dark'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.swatchRow}>
                  {ACCENT_OPTIONS.map((opt) => {
                    const active = prefs.accentPreset === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        style={[
                          styles.swatchCard,
                          {
                            backgroundColor: palette.inputBg,
                            borderColor: active ? opt.swatch : palette.border,
                            borderWidth: active ? 2 : 1,
                          },
                        ]}
                        onPress={() => updatePrefs({ accentPreset: opt.id })}
                      >
                        <View style={[styles.swatchDot, { backgroundColor: opt.swatch }]} />
                        <Text
                          style={[styles.swatchText, { color: palette.inkPrimary }]}
                          numberOfLines={1}
                        >
                          {isRtl ? opt.ar : opt.en}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[styles.sectionLabel, { color: palette.inkSecondary }]}>
                  {isRtl ? 'خلفية الدردشة وشكل الفقاعة' : 'Chat Wallpaper & Bubble Shape'}
                </Text>
                <View style={styles.swatchRow}>
                  {WALLPAPER_OPTIONS.map((wp) => {
                    const active = prefs.chatWallpaper === wp.id;
                    const bg = mode === 'dark' ? wp.previewDark : wp.previewLight;
                    return (
                      <TouchableOpacity
                        key={wp.id}
                        style={[
                          styles.swatchCard,
                          {
                            backgroundColor: palette.inputBg,
                            borderColor: active ? palette.primary : palette.border,
                            borderWidth: active ? 2 : 1,
                          },
                        ]}
                        onPress={() => updatePrefs({ chatWallpaper: wp.id })}
                      >
                        <View
                          style={[
                            styles.swatchDot,
                            { backgroundColor: bg, borderWidth: 1, borderColor: palette.border },
                          ]}
                        />
                        <Text
                          style={[styles.swatchText, { color: palette.inkPrimary }]}
                          numberOfLines={1}
                        >
                          {isRtl ? wp.ar : wp.en}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View
                  style={[
                    styles.segBar,
                    { backgroundColor: palette.inputBg, borderColor: palette.border },
                  ]}
                >
                  {BUBBLE_OPTIONS.map((b) => {
                    const active = prefs.bubbleStyle === b.id;
                    return (
                      <TouchableOpacity
                        key={b.id}
                        style={[styles.segItem, active && { backgroundColor: palette.surface }]}
                        onPress={() => updatePrefs({ bubbleStyle: b.id })}
                      >
                        <Text
                          style={[
                            styles.segText,
                            { color: active ? palette.primaryTintText : palette.inkSecondary },
                          ]}
                        >
                          {isRtl ? b.ar : b.en}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Live Chat Typography Preview */}
                <View
                  style={[
                    styles.livePreviewBox,
                    { backgroundColor: palette.chatCanvas, borderColor: palette.border },
                  ]}
                >
                  <View
                    style={[
                      styles.previewBubblePeer,
                      {
                        backgroundColor: palette.bubblePeer,
                        borderColor: palette.bubblePeerBorder,
                        borderRadius: previewBubbleRadius,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: palette.inkPrimary,
                        fontSize: Math.round(13 * typo.scale),
                        fontWeight: typo.bodyFontWeight,
                        letterSpacing: typo.letterSpacing,
                        fontFamily: typo.fontFamilyHint,
                      }}
                    >
                      {isRtl
                        ? `هلا! التوقيت ${formatHalaDigits('10:45', prefs.numeralStyle)}`
                        : `Hey! Meeting at ${formatHalaDigits('10:45', prefs.numeralStyle)}`}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.previewBubbleMine,
                      {
                        backgroundColor: palette.bubbleMine,
                        borderRadius: previewBubbleRadius,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: '#FFFFFF',
                        fontSize: Math.round(13 * typo.scale),
                        fontWeight: typo.bodyFontWeight,
                        letterSpacing: typo.letterSpacing,
                        fontFamily: typo.fontFamilyHint,
                      }}
                    >
                      {isRtl ? 'على ذوقك الشخصي تماماً!' : 'Styled & scaled your way!'}
                    </Text>
                  </View>
                </View>
              </>
            )}

            <TouchableOpacity
              style={[styles.resetBtn, { backgroundColor: palette.dangerSoft }]}
              onPress={resetPrefs}
            >
              <Text style={[styles.resetBtnText, { color: palette.danger }]}>
                {isRtl ? 'استعادة الإعدادات الافتراضية' : 'Reset to Hala Defaults'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 24,
    maxHeight: '88%',
  },
  handle: {
    width: 42,
    height: 5,
    borderRadius: 3,
    alignSelf: 'center',
    marginBottom: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    marginBottom: 12,
  },
  title: {
    fontSize: 17.5,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    fontSize: 15,
    fontWeight: '700',
  },
  tabTrack: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 999,
    borderWidth: 1,
    gap: 4,
    marginBottom: 12,
  },
  tabPill: {
    flex: 1,
    height: 36,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  body: {
    gap: 10,
    paddingBottom: 16,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 4,
  },
  vibeRow: {
    gap: 8,
    paddingVertical: 2,
  },
  vibeChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  vibeEmoji: {
    fontSize: 14,
  },
  vibeText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  presetRow: {
    flexDirection: 'row',
    gap: 8,
  },
  presetCard: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 4,
  },
  presetName: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  presetSample: {
    fontSize: 13,
  },
  slotRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
  },
  slotPill: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotEmoji: {
    fontSize: 21,
  },
  emojiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  emojiTile: {
    width: '14.5%',
    aspectRatio: 1,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiTileGlyph: {
    fontSize: 20,
  },
  cardGrid2: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  iconStyleCard: {
    width: '48.5%',
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: 'center',
    gap: 8,
  },
  iconPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cardOptionTitle: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  endCallMiniBadge: {
    width: 46,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#E11D48',
    alignItems: 'center',
    justifyContent: 'center',
  },
  segBar: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 999,
    borderWidth: 1,
    gap: 4,
  },
  segItem: {
    flex: 1,
    minHeight: 38,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  segText: {
    fontSize: 12,
    fontWeight: '700',
  },
  textControlsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  swatchRow: {
    flexDirection: 'row',
    gap: 8,
  },
  swatchCard: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 6,
  },
  swatchDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
  },
  fontSample: {
    fontSize: 12,
    fontWeight: '800',
  },
  swatchText: {
    fontSize: 11,
    fontWeight: '700',
  },
  greetingInput: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 44,
    fontSize: 13.5,
  },
  livePreviewBox: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 12,
    gap: 8,
    marginTop: 4,
  },
  previewBubblePeer: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    maxWidth: '84%',
  },
  previewBubbleMine: {
    alignSelf: 'flex-end',
    paddingHorizontal: 12,
    paddingVertical: 8,
    maxWidth: '84%',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    minHeight: 50,
    borderRadius: 16,
    borderWidth: 1,
  },
  toggleLeftWithIcon: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  lensBadge: {
    width: 28,
    height: 28,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleLabel: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '700',
  },
  switchTrack: {
    width: 46,
    height: 26,
    borderRadius: 13,
    padding: 3,
    justifyContent: 'center',
  },
  switchKnob: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
  switchOn: {
    alignSelf: 'flex-end',
  },
  switchOff: {
    alignSelf: 'flex-start',
  },
  resetBtn: {
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  resetBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
  },
});

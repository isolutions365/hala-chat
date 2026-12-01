/**
 * Modular Super-App Feature Registry combining Global Best-in-Class Messaging
 * with Saudi / GCC Regional Favorites (Snapchat + WhatsApp + Telegram + Reels).
 */

export type RegionPreset = 'global' | 'saudi_gcc';

export interface SuperAppCapability {
  id: string;
  pillar: 'messaging' | 'snap_social' | 'calls' | 'media_reels' | 'community_map';
  titleEn: string;
  titleAr: string;
  inspiration: string;
  enabledByDefault: boolean;
  requiresNativeModule?: string;
}

export const HALA_SUPER_APP_CAPABILITIES: readonly SuperAppCapability[] = [
  {
    id: 'local_first_e2ee_chat',
    pillar: 'messaging',
    titleEn: 'Instant Local-First E2EE Chat',
    titleAr: 'دردشة مشفرة وفورية بدون انتظار',
    inspiration: 'WhatsApp + Signal',
    enabledByDefault: true,
    requiresNativeModule: 'react-native-quick-crypto + expo-sqlite',
  },
  {
    id: 'channels_polls_scheduled',
    pillar: 'messaging',
    titleEn: 'Broadcast Channels, Polls & Silent/Scheduled Send',
    titleAr: 'قنوات البث، الاستطلاعات والرسائل المجدولة',
    inspiration: 'Telegram',
    enabledByDefault: true,
  },
  {
    id: 'global_voice_ai_translate',
    pillar: 'messaging',
    titleEn: 'Multi-Language Voice Transcribe & Live Translation',
    titleAr: 'تفريغ الرسائل الصوتية والترجمة الفورية',
    inspiration: 'Hala AI Core',
    enabledByDefault: true,
  },
  {
    id: 'camera_first_snaps',
    pillar: 'snap_social',
    titleEn: 'Quick Snap Camera + Arabic/English Filters',
    titleAr: 'كاميرا سناب سريعة مع فلاتر وملصقات',
    inspiration: 'Snapchat (Saudi Top Favorite)',
    enabledByDefault: true,
    requiresNativeModule: 'expo-camera',
  },
  {
    id: 'view_once_ephemeral_snaps',
    pillar: 'snap_social',
    titleEn: 'View-Once & Timed Disappearing Snaps',
    titleAr: 'لقطات العرض لمرة واحدة والمؤقتة',
    inspiration: 'Snapchat + WhatsApp',
    enabledByDefault: true,
  },
  {
    id: 'snap_streaks_and_screenshot_alert',
    pillar: 'snap_social',
    titleEn: 'Snap Streaks & Screenshot Detection Alerts',
    titleAr: 'سلسلة التفاعل اليومية وتنبيه لقطة الشاشة',
    inspiration: 'Snapchat',
    enabledByDefault: true,
    requiresNativeModule: 'expo-screen-capture',
  },
  {
    id: 'native_hd_webrtc_calls',
    pillar: 'calls',
    titleEn: 'OS-Level HD Voice & Video Calls (CallStyle / CallKit)',
    titleAr: 'مكالمات صوت وفيديو أصلية عبر النظام',
    inspiration: 'WhatsApp',
    enabledByDefault: true,
    requiresNativeModule: 'react-native-webrtc + react-native-callkeep',
  },
  {
    id: 'spotlight_native_reels',
    pillar: 'media_reels',
    titleEn: 'Spotlight Reels (3-Video Preload Window)',
    titleAr: 'ريلز سريعة بتحميل ذكي بدون تقطيع',
    inspiration: 'Snapchat Spotlight + TikTok/Reels',
    enabledByDefault: true,
    requiresNativeModule: 'react-native-video',
  },
  {
    id: 'friends_majlis_map',
    pillar: 'community_map',
    titleEn: 'Privacy-First Friends & Majlis Map (Ghost Mode)',
    titleAr: 'خريطة الأصدقاء والمجالس مع وضع التخفي',
    inspiration: 'Snapchat Map + WeChat Nearby',
    enabledByDefault: true,
    requiresNativeModule: 'react-native-maps',
  },
  {
    id: 'regional_prayer_qibla',
    pillar: 'community_map',
    titleEn: 'Adaptive Prayer Times & Qibla Compass',
    titleAr: 'مواقيت الصلاة واتجاه القبلة',
    inspiration: 'GCC & Worldwide Muslim Community',
    enabledByDefault: true,
  },
];

export function getCapabilitiesForRegion(preset: RegionPreset): readonly SuperAppCapability[] {
  if (preset === 'saudi_gcc') {
    return HALA_SUPER_APP_CAPABILITIES;
  }
  return HALA_SUPER_APP_CAPABILITIES;
}

let nativeSyncCallback: ((prefsJson: string) => void) | null = null;

export function registerNativePrefsSync(cb: (prefsJson: string) => void): void {
  nativeSyncCallback = cb;
}

export type GroupNotifyMode = 'all' | 'mentions' | 'off';
export type LockscreenPrivacyMode = 'public' | 'private';
export type MuteDuration = '8h' | '1w' | 'always' | 'unmute';

export interface TonePresetItem {
  id: string;
  rawName: string;
  nameEn: string;
  nameAr: string;
}

export const HALA_MESSAGE_TONES: TonePresetItem[] = [
  { id: 'default', rawName: 'hala_message_tone', nameEn: 'Hala Chime (Default)', nameAr: 'رنين هلا (افتراضي)' },
  { id: 'soft_pop', rawName: 'hala_msg_pop', nameEn: 'Soft Pop', nameAr: 'فقاعة ناعمة' },
  { id: 'harp', rawName: 'hala_msg_harp', nameEn: 'Harp Pluck', nameAr: 'قيثارة' },
  { id: 'ping', rawName: 'hala_msg_ping', nameEn: 'Crystal Ping', nameAr: 'جرس نقي' },
];

export const HALA_GROUP_TONES: TonePresetItem[] = [
  { id: 'default', rawName: 'hala_group_tritone', nameEn: 'Tri-Tone (Default)', nameAr: 'ثلاثي النغمات (افتراضي)' },
  { id: 'marimba', rawName: 'hala_group_marimba', nameEn: 'Warm Marimba', nameAr: 'ماريمبا دافئة' },
  { id: 'harp', rawName: 'hala_msg_harp', nameEn: 'Harp Pluck', nameAr: 'قيثارة' },
];

export const HALA_CALL_TONES: TonePresetItem[] = [
  { id: 'default', rawName: 'hala_call_ringtone', nameEn: 'Hala Marimba (Default)', nameAr: 'ماريمبا هلا (افتراضي)' },
  { id: 'celeste', rawName: 'hala_call_celeste', nameEn: 'Celeste Bells', nameAr: 'أجراس سيليست' },
  { id: 'oud', rawName: 'hala_call_oud', nameEn: 'Oud Chimes', nameAr: 'نغمات العود' },
  { id: 'pulse', rawName: 'hala_call_pulse', nameEn: 'Modern Pulse', nameAr: 'نبض عصري' },
];

export const HALA_RINGBACK_TONES: TonePresetItem[] = [
  { id: 'default', rawName: 'hala_ringback_pulse', nameEn: 'Dual Pulse (Default)', nameAr: 'نبض مزدوج (افتراضي)' },
  { id: 'sonar', rawName: 'hala_ringback_sonar', nameEn: 'Soft Sonar', nameAr: 'سونار ناعم' },
];

export interface NotificationPreferences {
  messagesEnabled: boolean;
  messageToneId: string;
  groupMode: GroupNotifyMode;
  groupToneId: string;
  storiesEnabled: boolean;
  callsEnabled: boolean;
  reelsEnabled: boolean;
  callToneId: string;
  ringbackToneId: string;
  vibrationEnabled: boolean;
  highPriorityWake: boolean;
  inAppBannerEnabled: boolean;
  lockscreenPrivacy: LockscreenPrivacyMode;
  mutedChatIds: Record<string, number>;
}

export const NOTIFICATION_PREFS_STORAGE_KEY = 'hala_notification_prefs_v1';

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  messagesEnabled: true,
  messageToneId: 'default',
  groupMode: 'all',
  groupToneId: 'default',
  storiesEnabled: true,
  callsEnabled: true,
  reelsEnabled: true,
  callToneId: 'default',
  ringbackToneId: 'default',
  vibrationEnabled: true,
  highPriorityWake: true,
  inAppBannerEnabled: true,
  lockscreenPrivacy: 'public',
  mutedChatIds: {},
};

export interface PreferenceStoreLike {
  getPreference(key: string): Promise<string | null>;
  setPreference(key: string, value: string): Promise<void>;
}

function findRawName(list: TonePresetItem[], id: unknown, fallbackRaw: string): string {
  const found = list.find((item) => item.id === id);
  return found ? found.rawName : fallbackRaw;
}

export function resolveCallToneRawName(prefs: NotificationPreferences): string {
  return findRawName(HALA_CALL_TONES, prefs.callToneId, 'hala_call_ringtone');
}

export function resolveRingbackToneRawName(prefs: NotificationPreferences): string {
  return findRawName(HALA_RINGBACK_TONES, prefs.ringbackToneId, 'hala_ringback_pulse');
}

export function resolveMessageToneRawName(prefs: NotificationPreferences, isGroup = false): string {
  return isGroup
    ? findRawName(HALA_GROUP_TONES, prefs.groupToneId, 'hala_group_tritone')
    : findRawName(HALA_MESSAGE_TONES, prefs.messageToneId, 'hala_message_tone');
}

export function normalizeNotificationPreferences(raw: unknown): NotificationPreferences {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const mutedRaw =
    src.mutedChatIds && typeof src.mutedChatIds === 'object'
      ? (src.mutedChatIds as Record<string, unknown>)
      : {};
  const mutedChatIds: Record<string, number> = {};
  for (const [chatId, until] of Object.entries(mutedRaw)) {
    if (typeof until === 'number' && Number.isFinite(until) && (until === -1 || until > 0)) {
      mutedChatIds[chatId] = until;
    }
  }

  return {
    messagesEnabled:
      typeof src.messagesEnabled === 'boolean'
        ? src.messagesEnabled
        : DEFAULT_NOTIFICATION_PREFS.messagesEnabled,
    messageToneId: HALA_MESSAGE_TONES.some((t) => t.id === src.messageToneId)
      ? String(src.messageToneId)
      : DEFAULT_NOTIFICATION_PREFS.messageToneId,
    groupMode:
      src.groupMode === 'all' || src.groupMode === 'mentions' || src.groupMode === 'off'
        ? src.groupMode
        : DEFAULT_NOTIFICATION_PREFS.groupMode,
    groupToneId: HALA_GROUP_TONES.some((t) => t.id === src.groupToneId)
      ? String(src.groupToneId)
      : DEFAULT_NOTIFICATION_PREFS.groupToneId,
    storiesEnabled:
      typeof src.storiesEnabled === 'boolean'
        ? src.storiesEnabled
        : DEFAULT_NOTIFICATION_PREFS.storiesEnabled,
    callsEnabled:
      typeof src.callsEnabled === 'boolean'
        ? src.callsEnabled
        : DEFAULT_NOTIFICATION_PREFS.callsEnabled,
    reelsEnabled:
      typeof src.reelsEnabled === 'boolean'
        ? src.reelsEnabled
        : DEFAULT_NOTIFICATION_PREFS.reelsEnabled,
    callToneId: HALA_CALL_TONES.some((t) => t.id === src.callToneId)
      ? String(src.callToneId)
      : DEFAULT_NOTIFICATION_PREFS.callToneId,
    ringbackToneId: HALA_RINGBACK_TONES.some((t) => t.id === src.ringbackToneId)
      ? String(src.ringbackToneId)
      : DEFAULT_NOTIFICATION_PREFS.ringbackToneId,
    vibrationEnabled:
      typeof src.vibrationEnabled === 'boolean'
        ? src.vibrationEnabled
        : DEFAULT_NOTIFICATION_PREFS.vibrationEnabled,
    highPriorityWake:
      typeof src.highPriorityWake === 'boolean'
        ? src.highPriorityWake
        : DEFAULT_NOTIFICATION_PREFS.highPriorityWake,
    inAppBannerEnabled:
      typeof src.inAppBannerEnabled === 'boolean'
        ? src.inAppBannerEnabled
        : DEFAULT_NOTIFICATION_PREFS.inAppBannerEnabled,
    lockscreenPrivacy:
      src.lockscreenPrivacy === 'private' || src.lockscreenPrivacy === 'public'
        ? src.lockscreenPrivacy
        : DEFAULT_NOTIFICATION_PREFS.lockscreenPrivacy,
    mutedChatIds,
  };
}

export function serializeNativeNotificationPrefs(prefs: NotificationPreferences): string {
  return JSON.stringify({
    messagesEnabled: prefs.messagesEnabled,
    messageTone: resolveMessageToneRawName(prefs, false),
    groupMode: prefs.groupMode,
    groupTone: resolveMessageToneRawName(prefs, true),
    storiesEnabled: prefs.storiesEnabled,
    callsEnabled: prefs.callsEnabled,
    callTone: resolveCallToneRawName(prefs),
    ringbackTone: resolveRingbackToneRawName(prefs),
    vibrationEnabled: prefs.vibrationEnabled,
    highPriorityWake: prefs.highPriorityWake,
    lockscreenPrivacy: prefs.lockscreenPrivacy,
    mutedChatIds: prefs.mutedChatIds,
  });
}

export async function loadNotificationPreferences(
  repo: PreferenceStoreLike
): Promise<NotificationPreferences> {
  try {
    const raw = await repo.getPreference(NOTIFICATION_PREFS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const normalized = normalizeNotificationPreferences(parsed);
    nativeSyncCallback?.(serializeNativeNotificationPrefs(normalized));
    return normalized;
  } catch {
    nativeSyncCallback?.(serializeNativeNotificationPrefs(DEFAULT_NOTIFICATION_PREFS));
    return { ...DEFAULT_NOTIFICATION_PREFS, mutedChatIds: {} };
  }
}

export async function saveNotificationPreferences(
  repo: PreferenceStoreLike,
  prefs: NotificationPreferences
): Promise<NotificationPreferences> {
  const normalized = normalizeNotificationPreferences(prefs);
  nativeSyncCallback?.(serializeNativeNotificationPrefs(normalized));
  try {
    await repo.setPreference(NOTIFICATION_PREFS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {}
  return normalized;
}

export function isChatMuted(
  prefs: NotificationPreferences,
  chatId: string,
  nowMs = Date.now()
): boolean {
  const until = prefs.mutedChatIds[chatId];
  if (!until) return false;
  if (until === -1) return true;
  return until > nowMs;
}

export function applyChatMuteDuration(
  prefs: NotificationPreferences,
  chatId: string,
  duration: MuteDuration,
  nowMs = Date.now()
): NotificationPreferences {
  const nextMuted = { ...prefs.mutedChatIds };
  if (duration === 'unmute') {
    delete nextMuted[chatId];
  } else if (duration === 'always') {
    nextMuted[chatId] = -1;
  } else if (duration === '8h') {
    nextMuted[chatId] = nowMs + 8 * 60 * 60 * 1000;
  } else if (duration === '1w') {
    nextMuted[chatId] = nowMs + 7 * 24 * 60 * 60 * 1000;
  }
  return {
    ...prefs,
    mutedChatIds: nextMuted,
  };
}

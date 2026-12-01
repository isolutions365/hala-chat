import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';

export interface PendingNotificationAction {
  chatId?: string;
  callId?: string;
  storyId?: string;
  callAction?: 'open' | 'answer' | 'decline' | string;
}

interface HalaNotificationsNativeModule {
  ensureChannels?: () => void;
  setNotificationPrefs?: (prefsJson: string) => void;
  previewTone?: (resName: string) => void;
  stopPreviewTone?: () => void;
  startCallRingtone?: (resName: string | null, vibrate: boolean) => void;
  startCallRingback?: (phase: 'calling' | 'ringing', resName: string | null) => void;
  stopCallAudio?: () => void;
  playInAppMessageTone?: (isGroup: boolean) => void;
  setActiveChatId?: (chatId: string | null) => void;
  setAppForeground?: (inForeground: boolean) => void;
  cancelChatNotification?: (chatId: string) => void;
  cancelCallNotification?: (callId: string | null) => void;
  wakeScreen?: (durationMs: number) => void;
  canUseFullScreenIntent?: () => Promise<boolean>;
  openFullScreenIntentSettings?: () => void;
  consumePendingLaunchAction?: () => Promise<PendingNotificationAction | null>;
}

function getNativeModule(): HalaNotificationsNativeModule | null {
  if (Platform.OS !== 'android') return null;
  try {
    return (NativeModules?.HalaNotifications as HalaNotificationsNativeModule | undefined) ?? null;
  } catch {
    return null;
  }
}

export function ensureNativeNotificationChannels(): void {
  try {
    getNativeModule()?.ensureChannels?.();
  } catch {}
}

export function syncNativeNotificationPrefs(prefsJson: string): void {
  try {
    getNativeModule()?.setNotificationPrefs?.(prefsJson);
  } catch {}
}

export function previewNativeTone(resName: string): void {
  try {
    getNativeModule()?.previewTone?.(resName);
  } catch {}
}

export function stopNativePreviewTone(): void {
  try {
    getNativeModule()?.stopPreviewTone?.();
  } catch {}
}

export function startNativeCallRingtone(resName?: string | null, vibrate = true): void {
  try {
    getNativeModule()?.startCallRingtone?.(resName ?? null, vibrate);
  } catch {}
}

export function startNativeCallRingback(
  phase: 'calling' | 'ringing',
  resName?: string | null
): void {
  try {
    getNativeModule()?.startCallRingback?.(phase, resName ?? null);
  } catch {}
}

export function stopNativeCallAudio(): void {
  try {
    getNativeModule()?.stopCallAudio?.();
  } catch {}
}

export function playInAppNativeMessageTone(isGroup = false): void {
  try {
    getNativeModule()?.playInAppMessageTone?.(isGroup);
  } catch {}
}

export function setActiveNotificationChatId(chatId: string | null): void {
  try {
    getNativeModule()?.setActiveChatId?.(chatId);
  } catch {}
}

export function setNativeAppForeground(inForeground: boolean): void {
  try {
    getNativeModule()?.setAppForeground?.(inForeground);
  } catch {}
}

export function cancelNativeChatNotification(chatId: string): void {
  if (!chatId) return;
  try {
    getNativeModule()?.cancelChatNotification?.(chatId);
  } catch {}
}

export function cancelNativeCallNotification(callId?: string | null): void {
  try {
    getNativeModule()?.cancelCallNotification?.(callId ?? null);
  } catch {}
}

export function wakeDeviceScreen(durationMs = 5000): void {
  try {
    getNativeModule()?.wakeScreen?.(durationMs);
  } catch {}
}

export async function canUseAndroidFullScreenCalls(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  try {
    const mod = getNativeModule();
    if (!mod?.canUseFullScreenIntent) return true;
    return Boolean(await mod.canUseFullScreenIntent());
  } catch {
    return true;
  }
}

export function openAndroidFullScreenCallSettings(): void {
  try {
    getNativeModule()?.openFullScreenIntentSettings?.();
  } catch {}
}

export async function consumePendingNotificationAction(): Promise<PendingNotificationAction | null> {
  try {
    const mod = getNativeModule();
    if (!mod?.consumePendingLaunchAction) return null;
    const res = await mod.consumePendingLaunchAction();
    if (!res || (!res.chatId && !res.callId && !res.storyId)) return null;
    return res;
  } catch {
    return null;
  }
}

export function subscribeToNotificationActions(
  listener: (action: PendingNotificationAction) => void
): () => void {
  if (Platform.OS !== 'android') return () => {};
  try {
    const sub = DeviceEventEmitter.addListener(
      'HalaNotificationAction',
      (payload: PendingNotificationAction) => {
        if (payload && (payload.chatId || payload.callId || payload.storyId)) {
          listener(payload);
        }
      }
    );
    return () => {
      try {
        sub.remove();
      } catch {}
    };
  } catch {
    return () => {};
  }
}

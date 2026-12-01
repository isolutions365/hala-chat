/**
 * Native OS Call UI & Background/Killed Push Wakeup Bridge:
 * - Android: `react-native-callkeep` (ConnectionService / CallStyle) + High-Priority FCM data push
 * - iOS: CallKit + PushKit / APNs remote notification wakeup
 * - Also syncs FCM token into `users/{uid}/fcmTokens/{token}` so Cloud Functions (`sendCallNotification`)
 *   routes data-only high-priority wakeups on Android and APNs pushes on iOS.
 */

export interface NativePushCallData {
  type?: string;
  callId?: string;
  callType?: string;
  callerName?: string;
}

export interface CallKeepModuleLike {
  setup(options: Record<string, unknown>): Promise<void> | void;
  displayIncomingCall(
    callUUID: string,
    handle: string,
    localizedCallerName?: string,
    handleType?: string,
    hasVideo?: boolean
  ): void;
  startCall?(callUUID: string, handle: string, contactIdentifier?: string, handleType?: string, hasVideo?: boolean): void;
  answerIncomingCall?(callUUID: string): void;
  endCall?(callUUID: string): void;
  endAllCalls?(): void;
  setMutedCall?(callUUID: string, muted: boolean): void;
  addEventListener(event: string, cb: (payload: any) => void): void;
  removeEventListener?(event: string): void;
}

export interface MessagingModuleLike {
  requestPermission?(): Promise<number>;
  getToken(): Promise<string>;
  onTokenRefresh?(cb: (token: string) => void): () => void;
  onMessage?(cb: (remoteMessage: { data?: NativePushCallData }) => void): () => void;
  getInitialNotification?(): Promise<{ data?: NativePushCallData } | null>;
  onNotificationOpenedApp?(cb: (remoteMessage: { data?: NativePushCallData }) => void): () => void;
}

export interface NativeCallKitCallbacks {
  onAnswerCall?: (callId: string) => void;
  onEndCall?: (callId: string) => void;
  onMuteToggled?: (callId: string, muted: boolean) => void;
  onIncomingCallPush?: (payload: {
    callId: string;
    callerName: string;
    callType: 'voice' | 'video';
  }) => void;
  onForegroundPush?: (data: Record<string, unknown>) => void;
}

export interface NativeCallKitDeps {
  platform: 'android' | 'ios' | 'web';
  saveFcmToken: (uid: string, token: string, platform: 'android' | 'ios') => Promise<void>;
  callKeep?: CallKeepModuleLike | null;
  messaging?: MessagingModuleLike | null;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Android ConnectionService & iOS CallKit require valid RFC-4122 UUIDs.
 * Maps arbitrary Firestore call IDs deterministically to a valid v4-shaped UUID so
 * Answer/Decline callbacks resolve back cleanly to the original Firestore `callId`.
 */
export function toDeterministicCallUuid(callId: string): string {
  if (UUID_REGEX.test(callId)) return callId.toLowerCase();
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  let h3 = 0xdeadbeef;
  let h4 = 0xcafebabe;
  for (let i = 0; i < callId.length; i += 1) {
    const ch = callId.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (ch * 31), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 ^ (ch + 7), 0x27d4eb2f) >>> 0;
  }
  const hex =
    h1.toString(16).padStart(8, '0') +
    h2.toString(16).padStart(8, '0') +
    h3.toString(16).padStart(8, '0') +
    h4.toString(16).padStart(8, '0');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export class NativeCallKitService {
  private readonly deps: NativeCallKitDeps;
  private readonly uuidToCallId = new Map<string, string>();
  private initialized = false;
  private callKeepSetupDone = false;
  private callbacks: NativeCallKitCallbacks = {};
  private unsubs: Array<() => void> = [];
  private tokenRefreshUnsub: (() => void) | null = null;
  private registeredTokenUid: string | null = null;

  constructor(deps: NativeCallKitDeps) {
    this.deps = deps;
  }

  async ensureCallKeepSetup(): Promise<void> {
    if (this.callKeepSetupDone) return;
    this.callKeepSetupDone = true;
    const callKeep = this.deps.callKeep;
    if (!callKeep) return;

    try {
      await callKeep.setup({
        ios: {
          appName: 'Hala Chat',
          supportsVideo: true,
          maximumCallGroups: '1',
          maximumCallsPerCallGroup: '1',
        },
        android: {
          alertTitle: 'Phone Account Permission',
          alertDescription:
            'Hala Chat needs calling account access to show full-screen incoming calls cleanly on Android 12–17.',
          cancelButton: 'Cancel',
          okButton: 'Allow',
          additionalPermissions: [],
          selfManaged: true,
        },
      });

      callKeep.addEventListener('answerCall', ({ callUUID }: { callUUID?: string }) => {
        const id = this.resolveCallId(callUUID);
        if (id) this.callbacks.onAnswerCall?.(id);
      });
      callKeep.addEventListener('endCall', ({ callUUID }: { callUUID?: string }) => {
        const id = this.resolveCallId(callUUID);
        if (id) this.callbacks.onEndCall?.(id);
      });
      callKeep.addEventListener(
        'didPerformSetMutedCallAction',
        ({ callUUID, muted }: { callUUID?: string; muted?: boolean }) => {
          const id = this.resolveCallId(callUUID);
          if (id) this.callbacks.onMuteToggled?.(id, Boolean(muted));
        }
      );
    } catch {
      // Native CallKeep optional if TelecomManager is restricted on device
    }
  }

  async initialize(
    callbacks: NativeCallKitCallbacks = {},
    options: { deferCallKeepSetup?: boolean } = {}
  ): Promise<void> {
    this.callbacks = callbacks;
    if (!options.deferCallKeepSetup) {
      await this.ensureCallKeepSetup();
    }
    if (this.initialized) return;
    this.initialized = true;

    const messaging = this.deps.messaging;
    if (messaging) {
      const handleRemoteData = (data?: NativePushCallData) => {
        if (!data || data.type !== 'call' || !data.callId) return;
        const callType = data.callType === 'video' ? 'video' : 'voice';
        const callerName = data.callerName || 'Hala Contact';
        this.displayIncomingCall({
          callId: data.callId,
          callerName,
          callType,
        });
        this.callbacks.onIncomingCallPush?.({
          callId: data.callId,
          callerName,
          callType,
        });
      };

      if (messaging.onMessage) {
        this.unsubs.push(
          messaging.onMessage((msg) => {
            const raw = msg?.data as Record<string, unknown> | undefined;
            if (raw && raw.type !== 'call') {
              this.callbacks.onForegroundPush?.(raw);
            }
            handleRemoteData(msg?.data);
          })
        );
      }
      if (messaging.onNotificationOpenedApp) {
        this.unsubs.push(
          messaging.onNotificationOpenedApp((msg) => handleRemoteData(msg?.data))
        );
      }
      if (messaging.getInitialNotification) {
        try {
          const initial = await Promise.race([
            messaging.getInitialNotification(),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
          ]);
          if (initial?.data) {
            handleRemoteData(initial.data);
          }
        } catch {}
      }
    }
  }

  updateCallbacks(callbacks: NativeCallKitCallbacks): void {
    this.callbacks = callbacks;
  }

  resolveCallId(callUuid?: string): string | null {
    if (!callUuid) return null;
    return this.uuidToCallId.get(callUuid.toLowerCase()) ?? callUuid;
  }

  async registerPushTokenForUser(uid: string): Promise<string | null> {
    const messaging = this.deps.messaging;
    if (!messaging || !uid) return null;
    const osPlatform = this.deps.platform === 'ios' ? 'ios' : 'android';
    try {
      if (osPlatform === 'android') {
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const rn = require('react-native');
          const apiLevel = Number(rn?.Platform?.Version ?? 0);
          if (apiLevel >= 33 && rn?.PermissionsAndroid?.request) {
            const postNotifPerm =
              rn.PermissionsAndroid.PERMISSIONS?.POST_NOTIFICATIONS ||
              'android.permission.POST_NOTIFICATIONS';
            await rn.PermissionsAndroid.request(postNotifPerm);
          }
        } catch {}
      }
      try {
        await messaging.requestPermission?.();
      } catch {}

      const token = (await messaging.getToken())?.trim() || '';
      if (token) {
        await this.deps.saveFcmToken(uid, token, osPlatform);
      }
      if (messaging.onTokenRefresh && this.registeredTokenUid !== uid) {
        try {
          this.tokenRefreshUnsub?.();
        } catch {}
        this.tokenRefreshUnsub = messaging.onTokenRefresh((nextToken) => {
          const cleanNext = typeof nextToken === 'string' ? nextToken.trim() : '';
          if (cleanNext) {
            void this.deps.saveFcmToken(uid, cleanNext, osPlatform).catch((err) => {
              console.warn('[HalaCallKit] Refresh token save failed:', err);
            });
          }
        });
        this.registeredTokenUid = uid;
      }
      return token || null;
    } catch (err) {
      console.warn('[HalaCallKit] registerPushTokenForUser failed:', err);
      return null;
    }
  }

  displayIncomingCall(params: {
    callId: string;
    callerName: string;
    callType: 'voice' | 'video';
    handle?: string;
  }): string {
    const uuid = toDeterministicCallUuid(params.callId);
    this.uuidToCallId.set(uuid.toLowerCase(), params.callId);
    try {
      this.deps.callKeep?.displayIncomingCall(
        uuid,
        params.handle || params.callerName,
        params.callerName,
        'generic',
        params.callType === 'video'
      );
    } catch {}
    return uuid;
  }

  reportOutgoingCall(callId: string, calleeName: string, hasVideo: boolean): void {
    const uuid = toDeterministicCallUuid(callId);
    this.uuidToCallId.set(uuid.toLowerCase(), callId);
    try {
      this.deps.callKeep?.startCall?.(uuid, calleeName, calleeName, 'generic', hasVideo);
    } catch {}
  }

  reportCallEnded(callId: string): void {
    const uuid = toDeterministicCallUuid(callId);
    try {
      this.deps.callKeep?.endCall?.(uuid);
    } catch {}
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const rn = require('react-native');
      rn?.NativeModules?.HalaNotifications?.cancelCallNotification?.(callId);
    } catch {}
    this.uuidToCallId.delete(uuid.toLowerCase());
  }

  setMuted(callId: string, muted: boolean): void {
    const uuid = toDeterministicCallUuid(callId);
    try {
      this.deps.callKeep?.setMutedCall?.(uuid, muted);
    } catch {}
  }

  dispose(): void {
    try {
      this.tokenRefreshUnsub?.();
    } catch {}
    this.tokenRefreshUnsub = null;
    this.registeredTokenUid = null;
    for (const unsub of this.unsubs) {
      try {
        unsub();
      } catch {}
    }
    this.unsubs = [];
    try {
      this.deps.callKeep?.removeEventListener?.('answerCall');
      this.deps.callKeep?.removeEventListener?.('endCall');
      this.deps.callKeep?.removeEventListener?.('didPerformSetMutedCallAction');
    } catch {}
  }
}

/**
 * Safely creates a NativeCallKitService bound to `react-native-callkeep` and `@react-native-firebase/messaging`
 * when inside a prebuilt native binary, falling back cleanly otherwise.
 */
export function createNativeCallKitService(deps: {
  platform: 'android' | 'ios' | 'web';
  saveFcmToken: (uid: string, token: string, platform: 'android' | 'ios') => Promise<void>;
  messagingInstance?: MessagingModuleLike | null;
}): NativeCallKitService {
  let callKeep: CallKeepModuleLike | null = null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-callkeep');
    callKeep = (mod?.default || mod) as CallKeepModuleLike;
  } catch {
    callKeep = null;
  }
  return new NativeCallKitService({
    platform: deps.platform,
    saveFcmToken: deps.saveFcmToken,
    callKeep,
    messaging: deps.messagingInstance ?? null,
  });
}

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  Image,
  Modal,
  Platform,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  createMobileRuntime,
  type MobileRuntimeBundle,
  type MobileStoryItem,
} from './src/firebase/rnFirebaseAdapters';
import type { MobileAuthUser } from './src/auth/authService';
import type { CallMediaType, MobileCallRecord } from './src/calls/callSignalingService';
import type { ChatContextInfo } from './src/messaging/chatMessagingService';
import type { LocalChatRow } from './src/storage/sqliteRepo';
import type { RegionPreset } from './src/features/featureRegistry';
import {
  DEFAULT_CUSTOMIZATION_PREFS,
  HalaThemeProvider,
  parseCustomizationPrefs,
  resolveHalaPalette,
  type HalaCustomizationPrefs,
  type ThemeMode,
} from './src/theme/halaTheme';
import { SplashWelcomeScreen } from './src/screens/SplashWelcomeScreen';
import { AuthScreen } from './src/screens/AuthScreen';
import { RestorePinScreen } from './src/screens/RestorePinScreen';
import { ChatsHomeScreen } from './src/screens/ChatsHomeScreen';
import { ConversationScreen } from './src/screens/ConversationScreen';
import { SnapCameraScreen } from './src/screens/SnapCameraScreen';
import { CallScreen } from './src/screens/CallScreen';
import { CallHistoryScreen } from './src/screens/CallHistoryScreen';
import { ReelsScreen } from './src/screens/ReelsScreen';
import { CommunitiesScreen } from './src/screens/CommunitiesScreen';
import { SnapMapScreen } from './src/screens/SnapMapScreen';
import { PrayerQiblaScreen } from './src/screens/PrayerQiblaScreen';
import { MoreToolsSheet, SettingsSheet } from './src/components/HomeSheets';
import { PersonalizeSheet } from './src/components/PersonalizeSheet';
import {
  GenZAnimatedDock,
  type CenterActionKind,
  type HomeTab,
} from './src/components/GenZAnimatedDock';
import { ChatCreationModal, type CreationStep } from './src/components/ChatCreationSheets';
import { NotificationsSettingsSheet } from './src/components/NotificationsSettingsSheet';
import { MyQrModal, QrScannerModal } from './src/components/QrCodeSheets';
import { TwoStepPinSheet } from './src/components/TwoStepPinSheet';
import { PermissionOnboardingModal } from './src/components/PermissionOnboardingModal';
import { checkAllPermissions } from './src/features/permissionService';
import { getAndroidSystemInsets } from './src/features/deviceMediaPicker';
import {
  cancelNativeCallNotification,
  canUseAndroidFullScreenCalls,
  consumePendingNotificationAction,
  ensureNativeNotificationChannels,
  playInAppNativeMessageTone,
  setActiveNotificationChatId,
  setNativeAppForeground,
  subscribeToNotificationActions,
  syncNativeNotificationPrefs,
  type PendingNotificationAction,
} from './src/notifications/nativeNotificationBridge';
import {
  DEFAULT_NOTIFICATION_PREFS,
  applyChatMuteDuration,
  isChatMuted,
  loadNotificationPreferences,
  registerNativePrefsSync,
  saveNotificationPreferences,
  type MuteDuration,
  type NotificationPreferences,
} from './src/notifications/notificationPreferences';

type MobileRoute =
  | { name: 'splash' }
  | { name: 'welcome' }
  | { name: 'boot_error'; message: string }
  | { name: 'auth'; initialMode: 'phone' | 'email' }
  | {
      name: 'restore';
      uid: string;
      mode: 'restore_required' | 'pin_gate' | 'key_mismatch';
      twoFactorEnabled: boolean;
    }
  | { name: 'home'; uid: string }
  | { name: 'conversation'; uid: string; chat: LocalChatRow; ctx: ChatContextInfo }
  | { name: 'snap_camera'; uid: string; chat: LocalChatRow; ctx: ChatContextInfo }
  | { name: 'tool_map'; uid: string }
  | { name: 'tool_prayer'; uid: string };

const ANDROID_TOP_PAD = Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0;

function SafeContainer({
  style,
  children,
}: {
  style?: object | object[];
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <SafeAreaView style={[style, ANDROID_TOP_PAD > 0 ? { paddingTop: ANDROID_TOP_PAD } : null]}>
      {children}
    </SafeAreaView>
  );
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const HALA_ICON = require('./assets/icon.png');

interface ErrorBoundaryState {
  errorMessage: string | null;
}

class MobileErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { errorMessage: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      errorMessage: error instanceof Error ? error.message : String(error || 'Unexpected error'),
    };
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <View style={styles.errorBoundaryWrap}>
          <StatusBar barStyle="light-content" backgroundColor="#087F75" />
          <Image source={HALA_ICON} style={styles.errorBoundaryLogo} />
          <Text style={styles.errorBoundaryTitle}>هلا شات • Hala Chat</Text>
          <Text style={styles.errorBoxText}>{this.state.errorMessage}</Text>
          <TouchableOpacity
            style={styles.retryBtn}
            onPress={() => this.setState({ errorMessage: null })}
          >
            <Text style={styles.retryBtnText}>إعادة المحاولة • Retry</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return this.props.children;
  }
}

function AppShell(): React.JSX.Element {
  const [runtime, setRuntime] = useState<MobileRuntimeBundle | null>(null);
  const [route, setRoute] = useState<MobileRoute>({ name: 'splash' });
  const [bootNonce, setBootNonce] = useState(0);
  const [homeTab, setHomeTab] = useState<HomeTab>('chats');
  const [chats, setChats] = useState<LocalChatRow[]>([]);
  const [stories, setStories] = useState<MobileStoryItem[]>([]);
  const [senderName, setSenderName] = useState<string>('Hala User');
  const [userPhone, setUserPhone] = useState<string>('');
  const [twoFactorEnabled, setTwoFactorEnabled] = useState<boolean>(false);
  const [recoveryEmail, setRecoveryEmail] = useState<string>('');
  const [activeCall, setActiveCall] = useState<MobileCallRecord | null>(null);
  const [isRtl, setIsRtl] = useState<boolean>(true);
  const [themeMode, setThemeModeState] = useState<ThemeMode>('light');
  const [customPrefs, setCustomPrefs] = useState<HalaCustomizationPrefs>(DEFAULT_CUSTOMIZATION_PREFS);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFS);
  const [regionPreset, setRegionPreset] = useState<RegionPreset>('saudi_gcc');
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [moreToolsOpen, setMoreToolsOpen] = useState<boolean>(false);
  const [personalizeOpen, setPersonalizeOpen] = useState<boolean>(false);
  const [notifSettingsOpen, setNotifSettingsOpen] = useState<boolean>(false);
  const [myQrOpen, setMyQrOpen] = useState<boolean>(false);
  const [qrScannerOpen, setQrScannerOpen] = useState<boolean>(false);
  const [twoStepOpen, setTwoStepOpen] = useState<boolean>(false);
  const [muteTargetChat, setMuteTargetChat] = useState<LocalChatRow | null>(null);
  const [toastBanner, setToastBanner] = useState<{
    id: string;
    title: string;
    body: string;
    chatId?: string;
    storyId?: string;
  } | null>(null);
  const [permissionsOpen, setPermissionsOpen] = useState<boolean>(false);
  const [creationOpen, setCreationOpen] = useState<boolean>(false);
  const [creationStep, setCreationStep] = useState<CreationStep>('menu');
  const [createReelNonce, setCreateReelNonce] = useState<number>(0);
  const [androidNavInset, setAndroidNavInset] = useState<number>(0);

  const palette = useMemo(
    () => resolveHalaPalette(themeMode, customPrefs),
    [themeMode, customPrefs]
  );

  const routeRef = useRef<MobileRoute>(route);
  routeRef.current = route;

  const chatsRef = useRef<LocalChatRow[]>(chats);
  chatsRef.current = chats;

  const notifPrefsRef = useRef<NotificationPreferences>(notifPrefs);
  notifPrefsRef.current = notifPrefs;

  const handlingUidRef = useRef<string | null>(null);
  const pendingPostSplashRef = useRef<MobileRoute | null>(null);
  const splashTimerDoneRef = useRef<boolean>(false);
  const permCheckInitiatedRef = useRef<boolean>(false);
  const ackedCallIdsRef = useRef<Set<string>>(new Set());
  const prevChatMsgRef = useRef<Map<string, string>>(new Map());
  const chatSyncSeededRef = useRef<boolean>(false);
  const shownToastKeysRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showInAppBanner = useCallback(
    (banner: { id: string; title: string; body: string; chatId?: string; storyId?: string }) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setToastBanner(banner);
      toastTimerRef.current = setTimeout(() => {
        setToastBanner((cur) => (cur?.id === banner.id ? null : cur));
      }, 4200);
    },
    []
  );

  const updateNotifPrefs = useCallback(
    (patch: Partial<NotificationPreferences>) => {
      setNotifPrefs((prev) => {
        const next: NotificationPreferences = { ...prev, ...patch };
        if (runtime) {
          void saveNotificationPreferences(runtime.repo, next);
        }
        return next;
      });
    },
    [runtime]
  );

  const resetNotifPrefs = useCallback(() => {
    setNotifPrefs(DEFAULT_NOTIFICATION_PREFS);
    if (runtime) {
      void saveNotificationPreferences(runtime.repo, DEFAULT_NOTIFICATION_PREFS);
    }
  }, [runtime]);

  const handleMuteChatDuration = useCallback(
    (duration: MuteDuration) => {
      if (!muteTargetChat) return;
      const chatId = muteTargetChat.id;
      setMuteTargetChat(null);
      setNotifPrefs((prev) => {
        const next = applyChatMuteDuration(prev, chatId, duration);
        if (runtime) {
          void saveNotificationPreferences(runtime.repo, next);
        }
        return next;
      });
    },
    [muteTargetChat, runtime]
  );

  const toggleRtl = useCallback(() => {
    setIsRtl((prev) => {
      const next = !prev;
      if (runtime) {
        void runtime.repo.setPreference('lang', next ? 'ar' : 'en').catch(() => {});
      }
      return next;
    });
  }, [runtime]);

  const setThemeMode = useCallback(
    (next: ThemeMode) => {
      setThemeModeState(next);
      if (runtime) {
        void runtime.repo.setPreference('theme', next).catch(() => {});
      }
    },
    [runtime]
  );

  const toggleThemeMode = useCallback(() => {
    setThemeModeState((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      if (runtime) {
        void runtime.repo.setPreference('theme', next).catch(() => {});
      }
      return next;
    });
  }, [runtime]);

  const updateCustomPrefs = useCallback(
    (patch: Partial<HalaCustomizationPrefs>) => {
      setCustomPrefs((prev) => {
        const next: HalaCustomizationPrefs = { ...prev, ...patch };
        if (runtime) {
          void runtime.repo
            .setPreference('hala_custom_prefs_v1', JSON.stringify(next))
            .catch(() => {});
        }
        return next;
      });
    },
    [runtime]
  );

  const resetCustomPrefs = useCallback(() => {
    setCustomPrefs(DEFAULT_CUSTOMIZATION_PREFS);
    if (runtime) {
      void runtime.repo
        .setPreference('hala_custom_prefs_v1', JSON.stringify(DEFAULT_CUSTOMIZATION_PREFS))
        .catch(() => {});
    }
  }, [runtime]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let mounted = true;
    void getAndroidSystemInsets()
      .then((insets) => {
        if (mounted && insets.bottom > 0) {
          setAndroidNavInset(Math.round(insets.bottom));
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const commitOrQueueRoute = useCallback((nextRoute: MobileRoute) => {
    if (routeRef.current.name === 'splash' && !splashTimerDoneRef.current) {
      pendingPostSplashRef.current = nextRoute;
      return;
    }
    pendingPostSplashRef.current = null;
    setRoute(nextRoute);
  }, []);

  const handleSkipSplash = useCallback(() => {
    splashTimerDoneRef.current = true;
    if (pendingPostSplashRef.current) {
      const next = pendingPostSplashRef.current;
      pendingPostSplashRef.current = null;
      setRoute(next);
    }
  }, []);

  const handleSignedInUser = useCallback(
    async (bundle: MobileRuntimeBundle, user: MobileAuthUser, isStillActive: () => boolean) => {
      if (!isStillActive()) return;

      // Avoid redundant key reconciliation when already signed in on this uid
      const cur = routeRef.current;
      if (
        (cur.name === 'home' ||
          cur.name === 'conversation' ||
          cur.name === 'snap_camera' ||
          cur.name === 'tool_map' ||
          cur.name === 'tool_prayer' ||
          cur.name === 'restore') &&
        cur.uid === user.uid
      ) {
        return;
      }

      if (handlingUidRef.current === user.uid) {
        return;
      }
      handlingUidRef.current = user.uid;

      setSenderName(user.phoneNumber || user.email || 'Hala User');
      setUserPhone(user.phoneNumber || '');
      void bundle.callKit.registerPushTokenForUser(user.uid).catch(() => {});
      void bundle.callKit.ensureCallKeepSetup().catch(() => {});

      void bundle.authService
        .fetchUserProfile(user.uid)
        .then((profile) => {
          if (!isStillActive() || !profile) return;
          setSenderName(profile.name || user.phoneNumber || user.email || 'Hala User');
          setUserPhone(profile.phone || user.phoneNumber || '');
          setTwoFactorEnabled(profile.two_factor?.enabled === true);
          setRecoveryEmail(profile.two_factor?.recoveryEmail || '');
        })
        .catch(() => {});

      try {
        const keyStatus = await Promise.race([
          bundle.authService.reconcileIdentityKeys(user.uid),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 4500)),
        ]);
        if (!isStillActive()) return;

        if (keyStatus?.status === 'restore_required') {
          commitOrQueueRoute({
            name: 'restore',
            uid: user.uid,
            mode: 'restore_required',
            twoFactorEnabled: keyStatus.twoFactorEnabled,
          });
          return;
        }
        if (keyStatus?.status === 'key_mismatch') {
          commitOrQueueRoute({
            name: 'restore',
            uid: user.uid,
            mode: 'key_mismatch',
            twoFactorEnabled: keyStatus.twoFactorEnabled,
          });
          return;
        }
      } catch {
        // Proceed into home if key reconciliation hits transient offline or crypto issue
      } finally {
        if (handlingUidRef.current === user.uid) {
          handlingUidRef.current = null;
        }
      }

      if (isStillActive()) {
        commitOrQueueRoute({ name: 'home', uid: user.uid });
      }
    },
    [commitOrQueueRoute]
  );

  useEffect(() => {
    let active = true;
    let unsubAuth: (() => void) | null = null;
    let createdBundle: MobileRuntimeBundle | null = null;
    let settled = false;

    splashTimerDoneRef.current = false;
    pendingPostSplashRef.current = null;
    handlingUidRef.current = null;

    ensureNativeNotificationChannels();
    registerNativePrefsSync(syncNativeNotificationPrefs);
    setNativeAppForeground(AppState.currentState === 'active');

    // Brief 950ms Capacitor-style splash reveal while runtime initializes in parallel
    const splashTimer = setTimeout(() => {
      if (!active) return;
      splashTimerDoneRef.current = true;
      if (pendingPostSplashRef.current) {
        const next = pendingPostSplashRef.current;
        pendingPostSplashRef.current = null;
        setRoute(next);
      }
    }, 950);

    const watchdog = setTimeout(() => {
      if (active && !settled) {
        splashTimerDoneRef.current = true;
        setRoute({
          name: 'boot_error',
          message: 'Startup took longer than expected. Tap Retry to continue.',
        });
      }
    }, 6000);

    createMobileRuntime()
      .then((bundle) => {
        if (!active) return;
        settled = true;
        clearTimeout(watchdog);
        createdBundle = bundle;
        setRuntime(bundle);

        // Restore saved language, theme, notification & customization preferences immediately without blocking
        void Promise.all([
          bundle.repo.getPreference('lang'),
          bundle.repo.getPreference('theme'),
          bundle.repo.getPreference('hala_custom_prefs_v1'),
          loadNotificationPreferences(bundle.repo),
        ])
          .then(([savedLang, savedTheme, savedCustom, savedNotifPrefs]) => {
            if (!active) return;
            if (savedLang === 'en') setIsRtl(false);
            else if (savedLang === 'ar') setIsRtl(true);
            if (savedTheme === 'dark' || savedTheme === 'light') {
              setThemeModeState(savedTheme);
            }
            if (savedCustom) {
              setCustomPrefs(parseCustomizationPrefs(savedCustom));
            }
            setNotifPrefs(savedNotifPrefs);
          })
          .catch(() => {});

        // Instant local SQLite hydration with zero splash blocking
        void bundle.chatSync
          .loadCachedChats()
          .then((cached) => {
            if (active && cached.length > 0) {
              setChats(cached);
            }
          })
          .catch(() => {});

        // Compute post-splash route in parallel with the 950ms splash animation
        const currentUser = bundle.authAdapter.getCurrentUser();
        if (currentUser) {
          void handleSignedInUser(bundle, currentUser, () => active);
        } else if (bundle.mode === 'preview-offline') {
          commitOrQueueRoute({ name: 'home', uid: 'preview_user' });
        } else {
          commitOrQueueRoute({ name: 'welcome' });
        }

        // Initialize messaging listeners after first frame renders
        setTimeout(() => {
          if (!active) return;
          void bundle.callKit
            .initialize(
              {
                onAnswerCall: (callId) => {
                  void bundle.callSignaling.answerCall(callId).catch(() => {});
                  void bundle.callSignaling
                    .fetchCallById(callId)
                    .then((rec) => {
                      if (active && rec) setActiveCall({ ...rec, status: 'ongoing' });
                    })
                    .catch(() => {});
                },
                onEndCall: (callId) => {
                  void bundle.callSignaling.endCall(callId).catch(() => {});
                  if (active) {
                    setActiveCall((prev) => (prev?.id === callId ? null : prev));
                  }
                },
                onIncomingCallPush: ({ callId }) => {
                  void bundle.callSignaling
                    .fetchCallById(callId)
                    .then((rec) => {
                      if (!active || !rec) return;
                      if (rec.status === 'calling' && !ackedCallIdsRef.current.has(rec.id)) {
                        ackedCallIdsRef.current.add(rec.id);
                        void bundle.callSignaling.markCallRinging(rec.id).catch(() => {});
                      }
                      if (rec.status === 'calling' || rec.status === 'ringing') {
                        setActiveCall((prev) => prev ?? rec);
                      }
                    })
                    .catch(() => {});
                },
                onForegroundPush: (raw) => {
                  if (!active) return;
                  const np = notifPrefsRef.current;
                  if (!np.inAppBannerEnabled) return;
                  const pType = String(raw.type || '');
                  const chatId = raw.chatId ? String(raw.chatId) : '';
                  const storyId = raw.storyId ? String(raw.storyId) : '';
                  if (pType === 'story') {
                    if (!np.storiesEnabled) return;
                    const toastKey = `story:${storyId || Date.now()}`;
                    if (shownToastKeysRef.current.has(toastKey)) return;
                    shownToastKeysRef.current.add(toastKey);
                    showInAppBanner({
                      id: toastKey,
                      title: String(raw.authorName || 'Hala Story'),
                      body: String(raw.caption || 'Shared a new story'),
                      storyId,
                    });
                    playInAppNativeMessageTone(false);
                    return;
                  }
                  if (chatId) {
                    const cur = routeRef.current;
                    if (cur.name === 'conversation' && cur.chat.id === chatId) return;
                    if (isChatMuted(np, chatId)) return;
                    const isGroup = String(raw.chatType || '') === 'group';
                    if (isGroup && np.groupMode === 'off') return;
                    if (!isGroup && !np.messagesEnabled) return;
                    const msgId = raw.messageId ? String(raw.messageId) : '';
                    const toastKey = msgId ? `${chatId}:${msgId}` : `${chatId}:${Date.now()}`;
                    if (msgId && shownToastKeysRef.current.has(toastKey)) return;
                    if (msgId) shownToastKeysRef.current.add(toastKey);
                    showInAppBanner({
                      id: toastKey,
                      title: String(raw.senderName || raw.title || 'Hala Chat'),
                      body:
                        np.lockscreenPrivacy === 'private'
                          ? 'New encrypted message'
                          : String(raw.body || raw.preview || 'New message'),
                      chatId,
                    });
                    playInAppNativeMessageTone(isGroup);
                  }
                },
              },
              { deferCallKeepSetup: true }
            )
            .catch(() => {});
        }, 350);

        try {
          unsubAuth = bundle.authAdapter.onAuthStateChanged((user) => {
            if (!active) return;
            if (!user) {
              handlingUidRef.current = null;
              bundle.chatSync.stop();
              setActiveCall(null);
              setStories([]);
              if (routeRef.current.name !== 'auth') {
                commitOrQueueRoute({ name: 'welcome' });
              }
              return;
            }
            void handleSignedInUser(bundle, user, () => active);
          });
        } catch {
          // Keep current route cleanly if listener registration fails
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        settled = true;
        clearTimeout(watchdog);
        splashTimerDoneRef.current = true;
        setRoute({
          name: 'boot_error',
          message: err instanceof Error ? err.message : 'Unable to initialize Hala Chat.',
        });
      });

    return () => {
      active = false;
      clearTimeout(splashTimer);
      clearTimeout(watchdog);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      unsubAuth?.();
      createdBundle?.callKit.dispose();
    };
  }, [handleSignedInUser, commitOrQueueRoute, showInAppBanner, bootNonce]);

  const activeUid =
    route.name === 'home' ||
    route.name === 'conversation' ||
    route.name === 'snap_camera' ||
    route.name === 'tool_map' ||
    route.name === 'tool_prayer' ||
    route.name === 'restore'
      ? route.uid
      : null;

  const signedInHomeUid =
    route.name === 'home' ||
    route.name === 'conversation' ||
    route.name === 'snap_camera' ||
    route.name === 'tool_map' ||
    route.name === 'tool_prayer'
      ? route.uid
      : null;

  // Keep Firestore chats, stories & calls listeners alive seamlessly across all signed-in screens
  useEffect(() => {
    if (!runtime || !signedInHomeUid || runtime.mode === 'preview-offline') {
      return;
    }
    let mounted = true;
    chatSyncSeededRef.current = false;
    prevChatMsgRef.current = new Map();

    const stopSync = runtime.chatSync.start(signedInHomeUid, (updated) => {
      if (!mounted) return;
      setChats(updated);

      const np = notifPrefsRef.current;
      const curRoute = routeRef.current;
      const openChatId = curRoute.name === 'conversation' ? curRoute.chat.id : null;

      if (!chatSyncSeededRef.current) {
        chatSyncSeededRef.current = true;
        for (const c of updated) {
          if (c.last_message_id) prevChatMsgRef.current.set(c.id, c.last_message_id);
        }
        return;
      }

      for (const c of updated) {
        const lastId = c.last_message_id || '';
        const prevId = prevChatMsgRef.current.get(c.id) || '';
        if (lastId) prevChatMsgRef.current.set(c.id, lastId);
        if (!lastId || lastId === prevId || c.unread_count <= 0) continue;
        if (c.id === openChatId) continue;
        if (!np.inAppBannerEnabled || isChatMuted(np, c.id)) continue;
        const isGroup = c.type === 'group';
        if (isGroup && np.groupMode === 'off') continue;
        if (!isGroup && !np.messagesEnabled) continue;

        const toastKey = `${c.id}:${lastId}`;
        if (shownToastKeysRef.current.has(toastKey)) continue;
        shownToastKeysRef.current.add(toastKey);

        showInAppBanner({
          id: toastKey,
          title: c.title || 'Hala Chat',
          body:
            np.lockscreenPrivacy === 'private'
              ? isRtl
                ? 'رسالة مشفرة جديدة'
                : 'New encrypted message'
              : c.last_message_preview || (isRtl ? 'رسالة جديدة' : 'New message'),
          chatId: c.id,
        });
        playInAppNativeMessageTone(isGroup);
        break;
      }
    });

    const stopCalls = runtime.callSignaling.subscribeToIncomingCalls(
      signedInHomeUid,
      (incoming) => {
        if (!incoming) return;
        if (incoming.status === 'calling' && !ackedCallIdsRef.current.has(incoming.id)) {
          ackedCallIdsRef.current.add(incoming.id);
          void runtime.callSignaling.markCallRinging(incoming.id).catch(() => {});
        }
        void runtime.callKit.ensureCallKeepSetup().catch(() => {});
        runtime.callKit.displayIncomingCall({
          callId: incoming.id,
          callerName: incoming.callerName,
          callType: incoming.type,
        });
        setActiveCall((prev) => prev ?? incoming);
      }
    );

    void runtime
      .fetchActiveStories(signedInHomeUid)
      .then((items) => {
        if (mounted) setStories(items);
      })
      .catch(() => {});

    return () => {
      mounted = false;
      stopSync();
      stopCalls();
    };
  }, [runtime, signedInHomeUid, isRtl, showInAppBanner]);

  const totalUnreadCount = useMemo(
    () => chats.reduce((acc, c) => acc + (c.unread_count > 0 ? c.unread_count : 0), 0),
    [chats]
  );

  const handleOpenChat = useCallback(
    async (uid: string, chat: LocalChatRow, target: 'conversation' | 'snap_camera') => {
      if (!runtime) return;
      const ctx = await runtime.resolveChatContext(uid, chat.id, chat.type);
      if (target === 'snap_camera') {
        setRoute({ name: 'snap_camera', uid, chat, ctx });
      } else {
        setRoute({ name: 'conversation', uid, chat, ctx });
      }
    },
    [runtime]
  );

  // Sync AppState foreground/background & active conversation ID to native Android notifications
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      const isActive = nextState === 'active';
      setNativeAppForeground(isActive);
      if (isActive) {
        ensureNativeNotificationChannels();
        if (runtime && signedInHomeUid && runtime.mode !== 'preview-offline') {
          void runtime.callKit.registerPushTokenForUser(signedInHomeUid).catch(() => {});
        }
      }
    });
    return () => {
      sub.remove();
    };
  }, [runtime, signedInHomeUid]);

  useEffect(() => {
    const openChatId = route.name === 'conversation' ? route.chat.id : null;
    setActiveNotificationChatId(openChatId);
  }, [route]);

  // Prompt WhatsApp/Telegram-style essential runtime permissions automatically on first launch
  useEffect(() => {
    if (!runtime || permCheckInitiatedRef.current) return;
    if (route.name !== 'welcome' && route.name !== 'home') return;
    permCheckInitiatedRef.current = true;
    let active = true;

    void (async () => {
      try {
        const prompted = await runtime.repo.getPreference('permissions_prompted_v1');
        if (prompted === '1' || !active) return;
        const [perms, canFullScreen] = await Promise.all([
          checkAllPermissions(),
          canUseAndroidFullScreenCalls(),
        ]);
        if (!active) return;
        const missingAny =
          !perms.notifications ||
          !perms.camera ||
          !perms.microphone ||
          !perms.location ||
          !canFullScreen;
        if (missingAny) {
          setPermissionsOpen(true);
        } else {
          await runtime.repo.setPreference('permissions_prompted_v1', '1');
        }
      } catch {}
    })();

    return () => {
      active = false;
    };
  }, [runtime, route.name]);

  const handlePermissionsComplete = useCallback(() => {
    setPermissionsOpen(false);
    ensureNativeNotificationChannels();
    if (runtime) {
      void runtime.repo.setPreference('permissions_prompted_v1', '1').catch(() => {});
      if (signedInHomeUid) {
        void runtime.callKit.registerPushTokenForUser(signedInHomeUid).catch(() => {});
      }
    }
  }, [runtime, signedInHomeUid]);

  // Handle native Android notification taps, CallStyle Answer/Decline, and FullScreenIntent launches
  const handleNativeNotificationAction = useCallback(
    async (action: PendingNotificationAction, uid: string) => {
      if (!runtime) return;
      if (action.callId) {
        cancelNativeCallNotification(action.callId);
        if (action.callAction === 'decline') {
          await runtime.callSignaling.declineCall(action.callId).catch(() => {});
          setActiveCall((prev) => (prev?.id === action.callId ? null : prev));
          return;
        }
        const rec = await runtime.callSignaling.fetchCallById(action.callId).catch(() => null);
        if (!rec) return;
        if (action.callAction === 'answer') {
          await runtime.callSignaling.answerCall(action.callId).catch(() => {});
          setActiveCall({ ...rec, status: 'ongoing' });
          return;
        }
        if (rec.status === 'calling' || rec.status === 'ringing' || rec.status === 'ongoing') {
          if (rec.status === 'calling' && !ackedCallIdsRef.current.has(rec.id)) {
            ackedCallIdsRef.current.add(rec.id);
            void runtime.callSignaling.markCallRinging(rec.id).catch(() => {});
          }
          setActiveCall((prev) => prev ?? rec);
        }
        return;
      }

      if (action.storyId) {
        setHomeTab('chats');
        setRoute({ name: 'home', uid });
        void runtime
          .fetchActiveStories(uid)
          .then((items) => setStories(items))
          .catch(() => {});
        return;
      }

      if (action.chatId) {
        const existing = chatsRef.current.find((c) => c.id === action.chatId);
        const nowMs = Date.now();
        const targetChat: LocalChatRow = existing ?? {
          id: action.chatId,
          type: '1-1',
          title: 'Hala Chat',
          avatar_url: null,
          last_message_id: null,
          last_message_preview: null,
          last_message_at: nowMs,
          unread_count: 0,
          pinned: 0,
          archived: 0,
          streak_count: 0,
          streak_expires_at: 0,
          updated_at: nowMs,
        };
        await handleOpenChat(uid, targetChat, 'conversation').catch(() => {});
      }
    },
    [runtime, handleOpenChat]
  );

  useEffect(() => {
    if (!runtime || !signedInHomeUid || runtime.mode === 'preview-offline') return;
    let active = true;

    void consumePendingNotificationAction().then((pending) => {
      if (active && pending) {
        void handleNativeNotificationAction(pending, signedInHomeUid);
      }
    });

    const unsub = subscribeToNotificationActions((action) => {
      if (active) {
        void handleNativeNotificationAction(action, signedInHomeUid);
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, [runtime, signedInHomeUid, handleNativeNotificationAction]);

  const handleStartCall = useCallback(
    async (uid: string, chat: LocalChatRow, ctx: ChatContextInfo, type: CallMediaType) => {
      if (!runtime || ctx.type !== '1-1') return;
      await runtime.callKit.ensureCallKeepSetup().catch(() => {});
      const calleeId = ctx.peerUid || `peer_${chat.id}`;
      const record = await runtime.callSignaling.initiateCall({
        chatId: chat.id,
        callerId: uid,
        callerName: senderName,
        calleeId,
        calleeName: ctx.peerName || chat.title || 'Hala Contact',
        type,
      });
      runtime.callKit.reportOutgoingCall(record.id, record.calleeName, type === 'video');
      setActiveCall(record);
    },
    [runtime, senderName]
  );

  const handleRedialFromHistory = useCallback(
    async (
      uid: string,
      peer: { peerId: string; peerName: string; chatId?: string },
      type: CallMediaType
    ) => {
      if (!runtime) return;
      await runtime.callKit.ensureCallKeepSetup().catch(() => {});
      const record = await runtime.callSignaling.initiateCall({
        chatId: peer.chatId || `direct_${uid}_${peer.peerId}`,
        callerId: uid,
        callerName: senderName,
        calleeId: peer.peerId,
        calleeName: peer.peerName || 'Hala Contact',
        type,
      });
      runtime.callKit.reportOutgoingCall(record.id, record.calleeName, type === 'video');
      setActiveCall(record);
    },
    [runtime, senderName]
  );

  const handleLogout = useCallback(async () => {
    if (!runtime) return;
    handlingUidRef.current = null;
    setSettingsOpen(false);
    setMoreToolsOpen(false);
    runtime.messagingService.stop();
    runtime.chatSync.stop();
    setActiveCall(null);
    await runtime.authService.logout();
    setChats([]);
    setStories([]);
    setRoute({ name: 'welcome' });
  }, [runtime]);

  // Dynamic StatusBar & SafeArea chrome matching active route/tab
  const chromeStyle = useMemo(() => {
    if (route.name === 'restore') {
      return { bg: '#03070A', barStyle: 'light-content' as const };
    }
    if (route.name === 'snap_camera') {
      return { bg: '#000000', barStyle: 'light-content' as const };
    }
    if (route.name === 'home' && homeTab === 'reels') {
      return { bg: '#071318', barStyle: 'light-content' as const };
    }
    if (route.name === 'conversation' || route.name === 'tool_map') {
      return {
        bg: palette.isDark ? palette.surface : palette.primary,
        barStyle: 'light-content' as const,
      };
    }
    return {
      bg: palette.statusBarBg,
      barStyle: palette.statusBarStyle,
    };
  }, [route.name, homeTab, palette]);

  const isReelsTab = route.name === 'home' && homeTab === 'reels';
  const floatingDockBottom = Math.max(12, androidNavInset + 8);
  const isSimpleFlatDock = customPrefs.dockBarStyle === 'simple_flat';
  const dockHeight = customPrefs.dockStyle === 'capsule_minimal' ? 54 : 64;
  const isElevatedOrb = customPrefs.dockBarStyle === 'center_orb';
  const dockClearance =
    (isSimpleFlatDock ? 0 : floatingDockBottom) + dockHeight + (isElevatedOrb ? 18 : 8);

  return (
    <HalaThemeProvider
      mode={themeMode}
      prefs={customPrefs}
      setMode={setThemeMode}
      toggleMode={toggleThemeMode}
      updatePrefs={updateCustomPrefs}
      resetPrefs={resetCustomPrefs}
    >
      {runtime && activeCall && activeUid ? (
        <SafeContainer style={styles.rootDark}>
          <StatusBar barStyle="light-content" backgroundColor="#0A1918" />
          <CallScreen
            uid={activeUid}
            isRtl={isRtl}
            initialCall={activeCall}
            callSignaling={runtime.callSignaling}
            callKit={runtime.callKit}
            fetchIceServers={runtime.fetchIceServers}
            notifPrefs={notifPrefs}
            onCallFinished={() => {
              cancelNativeCallNotification(activeCall?.id);
              setActiveCall(null);
            }}
          />
        </SafeContainer>
      ) : route.name === 'boot_error' ? (
        <View style={styles.rootSplash}>
          <SplashWelcomeScreen
            phase="error"
            isRtl={isRtl}
            errorMessage={route.message}
            onToggleRtl={toggleRtl}
            onStartPhone={() => setRoute({ name: 'auth', initialMode: 'phone' })}
            onStartEmail={() => setRoute({ name: 'auth', initialMode: 'email' })}
            onRetry={() => {
              setRoute({ name: 'splash' });
              setBootNonce((n) => n + 1);
            }}
          />
        </View>
      ) : !runtime || route.name === 'splash' ? (
        <View style={styles.rootSplash}>
          <SplashWelcomeScreen
            phase="splash"
            isRtl={isRtl}
            onToggleRtl={toggleRtl}
            onSkipSplash={handleSkipSplash}
            onStartPhone={() => setRoute({ name: 'auth', initialMode: 'phone' })}
            onStartEmail={() => setRoute({ name: 'auth', initialMode: 'email' })}
          />
        </View>
      ) : route.name === 'welcome' ? (
        <View style={styles.rootSplash}>
          <SplashWelcomeScreen
            phase="welcome"
            isRtl={isRtl}
            onToggleRtl={toggleRtl}
            onStartPhone={() => setRoute({ name: 'auth', initialMode: 'phone' })}
            onStartEmail={() => setRoute({ name: 'auth', initialMode: 'email' })}
          />
        </View>
      ) : (
        <SafeContainer style={[styles.root, { backgroundColor: chromeStyle.bg }]}>
          <StatusBar barStyle={chromeStyle.barStyle} backgroundColor={chromeStyle.bg} />

          {route.name === 'auth' && (
            <AuthScreen
              isRtl={isRtl}
              initialMode={route.initialMode}
              authService={runtime.authService}
              onToggleRtl={toggleRtl}
              onBack={() => setRoute({ name: 'welcome' })}
              onAuthenticated={(user) => void handleSignedInUser(runtime, user, () => true)}
            />
          )}

          {route.name === 'restore' && (
            <RestorePinScreen
              uid={route.uid}
              isRtl={isRtl}
              mode={route.mode}
              twoFactorEnabled={route.twoFactorEnabled}
              authService={runtime.authService}
              onToggleRtl={toggleRtl}
              onUnlocked={() => {
                runtime.messagingService.clearKeyCache();
                void runtime.authService
                  .fetchUserProfile(route.uid)
                  .then((p) => {
                    if (p) {
                      setTwoFactorEnabled(p.two_factor?.enabled === true);
                      setRecoveryEmail(p.two_factor?.recoveryEmail || '');
                    }
                  })
                  .catch(() => {});
                setRoute({ name: 'home', uid: route.uid });
              }}
              onLogout={() => void handleLogout()}
            />
          )}

          {route.name === 'home' && (
            <View
              style={[
                styles.homeShell,
                { backgroundColor: isReelsTab ? '#071318' : palette.canvas },
              ]}
            >
              <View
                style={[
                  styles.homeBody,
                  homeTab !== 'chats' && { paddingBottom: dockClearance },
                ]}
              >
                {homeTab === 'chats' && (
                  <ChatsHomeScreen
                    isRtl={isRtl}
                    userName={senderName}
                    chats={chats}
                    stories={stories}
                    mutedChatIds={notifPrefs.mutedChatIds}
                    bottomDockInset={dockClearance}
                    onSelectChat={(chat) => void handleOpenChat(route.uid, chat, 'conversation')}
                    onLongPressChat={(chat) => setMuteTargetChat(chat)}
                    onQuickLens={(chat) => void handleOpenChat(route.uid, chat, 'snap_camera')}
                    onOpenSettings={() => setSettingsOpen(true)}
                    onOpenMoreTools={() => setMoreToolsOpen(true)}
                    onOpenPersonalize={() => setPersonalizeOpen(true)}
                    onOpenCreate={(step = 'menu') => {
                      setCreationStep(step);
                      setCreationOpen(true);
                    }}
                  />
                )}
                {homeTab === 'communities' && (
                  <CommunitiesScreen
                    uid={route.uid}
                    userName={senderName}
                    isRtl={isRtl}
                    socialService={runtime.socialService}
                    onOpenSettings={() => setSettingsOpen(true)}
                  />
                )}
                {homeTab === 'reels' && (
                  <ReelsScreen
                    uid={route.uid}
                    senderName={senderName}
                    isRtl={isRtl}
                    socialService={runtime.socialService}
                    chats={chats}
                    repo={runtime.repo}
                    openStudioNonce={createReelNonce}
                    onSendReelToChat={async (targetChat, reel) => {
                      const ctx = await runtime.resolveChatContext(
                        route.uid,
                        targetChat.id,
                        targetChat.type
                      );
                      const captionSnippet = reel.caption
                        ? `\n${reel.caption.slice(0, 140)}`
                        : '';
                      await runtime.messagingService.sendEncryptedText({
                        uid: route.uid,
                        senderName,
                        ctx,
                        text: `🎬 ${reel.authorName || 'Hala Stage'}${captionSnippet}\n${reel.videoUrl}`,
                      });
                    }}
                  />
                )}
                {homeTab === 'calls' && (
                  <CallHistoryScreen
                    uid={route.uid}
                    isRtl={isRtl}
                    callSignaling={runtime.callSignaling}
                    onRedial={(peer, type) => void handleRedialFromHistory(route.uid, peer, type)}
                    onOpenSettings={() => setSettingsOpen(true)}
                  />
                )}
              </View>

              {/* Gen-Z Animated 5-Slot Navigation Dock (Chats | Calls | (+) Hub | Reels | Majlis) */}
              <GenZAnimatedDock
                activeTab={homeTab}
                isRtl={isRtl}
                isReelsTab={isReelsTab}
                totalUnreadCount={totalUnreadCount}
                bottomOffset={floatingDockBottom}
                onSelectTab={setHomeTab}
                onCenterAction={(action: CenterActionKind) => {
                  if (action === 'create_reel') {
                    setHomeTab('reels');
                    setCreateReelNonce((n) => n + 1);
                  } else if (action === 'hala_lens') {
                    if (chats[0]) {
                      void handleOpenChat(route.uid, chats[0], 'snap_camera');
                    } else {
                      setCreationStep('new_chat');
                      setCreationOpen(true);
                    }
                  } else {
                    setCreationStep(action);
                    setCreationOpen(true);
                  }
                }}
              />
            </View>
          )}

          {route.name === 'tool_map' && (
            <SnapMapScreen
              isRtl={isRtl}
              onBack={() => setRoute({ name: 'home', uid: route.uid })}
              onShareLocationToFirstChat={
                chats[0]
                  ? (city) => {
                      void runtime.resolveChatContext(route.uid, chats[0].id, chats[0].type).then(
                        async (ctx) => {
                          await runtime.messagingService.sendEncryptedLocation({
                            uid: route.uid,
                            senderName,
                            ctx,
                            lat: city.lat,
                            lng: city.lng,
                            locationName: isRtl ? city.nameAr : city.nameEn,
                          });
                          setRoute({
                            name: 'conversation',
                            uid: route.uid,
                            chat: chats[0],
                            ctx,
                          });
                        }
                      );
                    }
                  : undefined
              }
            />
          )}

          {route.name === 'tool_prayer' && (
            <PrayerQiblaScreen
              isRtl={isRtl}
              onBack={() => setRoute({ name: 'home', uid: route.uid })}
            />
          )}

          {route.name === 'conversation' && (
            <ConversationScreen
              uid={route.uid}
              senderName={senderName}
              isRtl={isRtl}
              chat={route.chat}
              chatContext={route.ctx}
              messagingService={runtime.messagingService}
              mediaService={runtime.mediaService}
              onBack={() => setRoute({ name: 'home', uid: route.uid })}
              onStartCall={(type) => void handleStartCall(route.uid, route.chat, route.ctx, type)}
            />
          )}

          {route.name === 'snap_camera' && (
            <SnapCameraScreen
              uid={route.uid}
              senderName={senderName}
              isRtl={isRtl}
              chat={route.chat}
              chatContext={route.ctx}
              messagingService={runtime.messagingService}
              mediaService={runtime.mediaService}
              onCancel={() =>
                setRoute({
                  name: 'conversation',
                  uid: route.uid,
                  chat: route.chat,
                  ctx: route.ctx,
                })
              }
              onSnapSent={() =>
                setRoute({
                  name: 'conversation',
                  uid: route.uid,
                  chat: route.chat,
                  ctx: route.ctx,
                })
              }
            />
          )}

          {signedInHomeUid && (
            <>
              <SettingsSheet
                visible={settingsOpen}
                isRtl={isRtl}
                senderName={senderName}
                userPhone={userPhone}
                twoFactorEnabled={twoFactorEnabled}
                regionPreset={regionPreset}
                onClose={() => setSettingsOpen(false)}
                onToggleRtl={toggleRtl}
                onChangeRegion={setRegionPreset}
                onOpenPersonalize={() => setPersonalizeOpen(true)}
                onOpenNotifications={() => setNotifSettingsOpen(true)}
                onOpenTwoStep={() => setTwoStepOpen(true)}
                onOpenMyQr={() => setMyQrOpen(true)}
                onOpenSnapMap={() => setRoute({ name: 'tool_map', uid: signedInHomeUid })}
                onOpenPrayer={() => setRoute({ name: 'tool_prayer', uid: signedInHomeUid })}
                onOpenPermissions={() => setPermissionsOpen(true)}
                onLogout={() => void handleLogout()}
              />
              <MoreToolsSheet
                visible={moreToolsOpen}
                isRtl={isRtl}
                onClose={() => setMoreToolsOpen(false)}
                onOpenSnapMap={() => setRoute({ name: 'tool_map', uid: signedInHomeUid })}
                onOpenPrayer={() => setRoute({ name: 'tool_prayer', uid: signedInHomeUid })}
                onOpenPersonalize={() => setPersonalizeOpen(true)}
                onOpenSettings={() => setSettingsOpen(true)}
              />
              <PersonalizeSheet
                visible={personalizeOpen}
                isRtl={isRtl}
                onClose={() => setPersonalizeOpen(false)}
              />
              <NotificationsSettingsSheet
                visible={notifSettingsOpen}
                isRtl={isRtl}
                prefs={notifPrefs}
                onUpdatePrefs={updateNotifPrefs}
                onResetPrefs={resetNotifPrefs}
                onClose={() => setNotifSettingsOpen(false)}
              />
              <MyQrModal
                visible={myQrOpen}
                isRtl={isRtl}
                uid={signedInHomeUid}
                senderName={senderName}
                userPhone={userPhone}
                onClose={() => setMyQrOpen(false)}
                onOpenScanner={() => setQrScannerOpen(true)}
              />
              <QrScannerModal
                visible={qrScannerOpen}
                isRtl={isRtl}
                selfUid={signedInHomeUid}
                senderName={senderName}
                onClose={() => setQrScannerOpen(false)}
                onLookupById={runtime.lookupUserById}
                onSaveContact={runtime.saveContact}
                onCreateDirectChat={runtime.findOrCreateDirectChat}
                onOpenChatRow={(chatRow) => void handleOpenChat(signedInHomeUid, chatRow, 'conversation')}
              />
              <TwoStepPinSheet
                visible={twoStepOpen}
                isRtl={isRtl}
                uid={signedInHomeUid}
                twoFactorEnabled={twoFactorEnabled}
                recoveryEmail={recoveryEmail}
                authService={runtime.authService}
                onClose={() => setTwoStepOpen(false)}
                onStatusChanged={(enabled, nextEmail) => {
                  setTwoFactorEnabled(enabled);
                  if (typeof nextEmail === 'string') setRecoveryEmail(nextEmail);
                }}
              />
              <ChatCreationModal
                visible={creationOpen}
                initialStep={creationStep}
                uid={signedInHomeUid}
                senderName={senderName}
                isRtl={isRtl}
                chats={chats}
                onClose={() => setCreationOpen(false)}
                onListContacts={runtime.listContactsAndDirectory}
                onLookupById={runtime.lookupUserById}
                onSaveContact={runtime.saveContact}
                onCreateDirectChat={runtime.findOrCreateDirectChat}
                onCreateGroupChat={runtime.createGroupChat}
                onOpenChatRow={(chatRow) => void handleOpenChat(signedInHomeUid, chatRow, 'conversation')}
                onOpenQrScanner={() => setQrScannerOpen(true)}
                onOpenMyQr={() => setMyQrOpen(true)}
              />

              {/* Per-Chat Mute Duration Sheet */}
              <Modal
                visible={Boolean(muteTargetChat)}
                transparent
                animationType="fade"
                onRequestClose={() => setMuteTargetChat(null)}
              >
                <TouchableOpacity
                  style={styles.muteBackdrop}
                  activeOpacity={1}
                  onPress={() => setMuteTargetChat(null)}
                >
                  <TouchableOpacity
                    activeOpacity={1}
                    style={[
                      styles.muteSheet,
                      { backgroundColor: palette.surface, borderColor: palette.border },
                    ]}
                    onPress={() => {}}
                  >
                    <Text style={[styles.muteTitle, { color: palette.inkPrimary }]}>
                      {isRtl
                        ? `كتم إشعارات "${muteTargetChat?.title || ''}"`
                        : `Mute "${muteTargetChat?.title || ''}"`}
                    </Text>
                    <TouchableOpacity
                      style={[styles.muteOption, { backgroundColor: palette.inputBg }]}
                      onPress={() => handleMuteChatDuration('8h')}
                    >
                      <Text style={[styles.muteOptionText, { color: palette.inkPrimary }]}>
                        🔕 {isRtl ? 'كتم لمدة 8 ساعات' : 'Mute for 8 Hours'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.muteOption, { backgroundColor: palette.inputBg }]}
                      onPress={() => handleMuteChatDuration('1w')}
                    >
                      <Text style={[styles.muteOptionText, { color: palette.inkPrimary }]}>
                        🔕 {isRtl ? 'كتم لمدة أسبوع' : 'Mute for 1 Week'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.muteOption, { backgroundColor: palette.inputBg }]}
                      onPress={() => handleMuteChatDuration('always')}
                    >
                      <Text style={[styles.muteOptionText, { color: palette.inkPrimary }]}>
                        🔇 {isRtl ? 'كتم دائماً' : 'Mute Always'}
                      </Text>
                    </TouchableOpacity>
                    {muteTargetChat && isChatMuted(notifPrefs, muteTargetChat.id) && (
                      <TouchableOpacity
                        style={[styles.muteOption, { backgroundColor: palette.primarySoft }]}
                        onPress={() => handleMuteChatDuration('unmute')}
                      >
                        <Text style={[styles.muteOptionText, { color: palette.primaryTintText }]}>
                          🔔 {isRtl ? 'إلغاء الكتم' : 'Unmute Notifications'}
                        </Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      style={[styles.muteCancel, { backgroundColor: palette.dangerSoft }]}
                      onPress={() => setMuteTargetChat(null)}
                    >
                      <Text style={[styles.muteCancelText, { color: palette.danger }]}>
                        {isRtl ? 'إلغاء' : 'Cancel'}
                      </Text>
                    </TouchableOpacity>
                  </TouchableOpacity>
                </TouchableOpacity>
              </Modal>
            </>
          )}
        </SafeContainer>
      )}

      {/* Snapchat / Telegram Style Foreground In-App Notification Banner */}
      {toastBanner && signedInHomeUid && !activeCall && (
        <TouchableOpacity
          activeOpacity={0.92}
          style={[
            styles.toastBanner,
            {
              top: Math.max(ANDROID_TOP_PAD + 10, 44),
              backgroundColor: palette.isDark ? '#0B2420' : '#04472B',
              borderColor: palette.gold,
            },
          ]}
          onPress={() => {
            const target = toastBanner;
            setToastBanner(null);
            if (target.chatId) {
              const found = chatsRef.current.find((c) => c.id === target.chatId);
              if (found) {
                void handleOpenChat(signedInHomeUid, found, 'conversation');
              }
            } else if (target.storyId) {
              setHomeTab('chats');
              setRoute({ name: 'home', uid: signedInHomeUid });
            }
          }}
        >
          <Image source={HALA_ICON} style={styles.toastIcon} />
          <View style={{ flex: 1 }}>
            <Text style={styles.toastTitle} numberOfLines={1}>
              {toastBanner.title}
            </Text>
            <Text style={styles.toastBody} numberOfLines={1}>
              {toastBanner.body}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => setToastBanner(null)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text style={styles.toastClose}>✕</Text>
          </TouchableOpacity>
        </TouchableOpacity>
      )}

      <PermissionOnboardingModal
        visible={permissionsOpen}
        isRtl={isRtl}
        onComplete={handlePermissionsComplete}
      />
    </HalaThemeProvider>
  );
}

export default function App(): React.JSX.Element {
  return (
    <MobileErrorBoundary>
      <AppShell />
    </MobileErrorBoundary>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  rootSplash: {
    flex: 1,
    backgroundColor: '#066355',
  },
  rootDark: {
    flex: 1,
    backgroundColor: '#0A1918',
  },
  errorBoundaryWrap: {
    flex: 1,
    backgroundColor: '#087F75',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  errorBoundaryLogo: {
    width: 112,
    height: 112,
    borderRadius: 26,
    marginBottom: 18,
  },
  errorBoundaryTitle: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '800',
  },
  errorBoxText: {
    color: '#FEE2E2',
    fontSize: 13,
    textAlign: 'center',
    marginTop: 14,
    marginBottom: 18,
  },
  retryBtn: {
    backgroundColor: '#F5C451',
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 12,
  },
  retryBtnText: {
    color: '#04472B',
    fontSize: 14,
    fontWeight: '800',
  },
  homeShell: {
    flex: 1,
  },
  homeBody: {
    flex: 1,
  },
  muteBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 10, 8, 0.58)',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  muteSheet: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 18,
    gap: 10,
  },
  muteTitle: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 4,
    textAlign: 'center',
  },
  muteOption: {
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderRadius: 14,
  },
  muteOptionText: {
    fontSize: 14.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  muteCancel: {
    paddingVertical: 12,
    borderRadius: 14,
    marginTop: 2,
  },
  muteCancelText: {
    fontSize: 14,
    fontWeight: '800',
    textAlign: 'center',
  },
  toastBanner: {
    position: 'absolute',
    left: 14,
    right: 14,
    borderRadius: 18,
    borderWidth: 1.2,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 9,
  },
  toastIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
  },
  toastTitle: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  toastBody: {
    color: '#CCFBF1',
    fontSize: 12.5,
    marginTop: 1,
  },
  toastClose: {
    color: '#99F6E4',
    fontSize: 14,
    fontWeight: '800',
    paddingHorizontal: 4,
  },
});

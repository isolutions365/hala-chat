import { Platform } from 'react-native';
import { registerRootComponent } from 'expo';
import App from './App';
import { toDeterministicCallUuid } from './src/calls/nativeCallKitService';

// Headless background/killed-state incoming call wakeup:
// - Android: Native HalaFirebaseMessagingService handles WakeLock + CallStyle FullScreenIntent
//   + MessagingStyle grouped notifications immediately in <10ms without waiting for JS.
// - iOS: RNCallKeep bridges incoming call push into native CallKit UI.
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const messaging = require('@react-native-firebase/messaging').default;

  messaging().setBackgroundMessageHandler(async (remoteMessage) => {
    const data = remoteMessage?.data;
    if (Platform.OS === 'ios' && data?.type === 'call' && data?.callId) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const RNCallKeep = require('react-native-callkeep').default;
        const uuid = toDeterministicCallUuid(String(data.callId));
        const callerName = String(data.callerName || 'Hala Contact');
        const hasVideo = String(data.callType || 'voice') === 'video';
        RNCallKeep.displayIncomingCall(uuid, callerName, callerName, 'generic', hasVideo);
      } catch {
        // Ignore if CallKeep is unavailable in background wakeup
      }
    }
  });
} catch {
  // Safe no-op in preview-offline or non-native test environments
}

registerRootComponent(App);

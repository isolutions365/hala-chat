import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, beforeEach, afterEach } from 'node:test';

const storage = new Map();
globalThis.localStorage = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k),
  clear: () => storage.clear(),
  get length() {
    return storage.size;
  },
  key: (i) => Array.from(storage.keys())[i] ?? null,
};

let oscCount = 0;
globalThis.AudioContext = class {
  constructor() {
    this.state = 'running';
    this.currentTime = 0;
    this.destination = {};
  }
  createOscillator() {
    oscCount += 1;
    return {
      type: 'sine',
      frequency: { setValueAtTime() {} },
      connect() {},
      disconnect() {},
      start() {},
      stop() {},
    };
  }
  createGain() {
    return {
      gain: {
        setValueAtTime() {},
        linearRampToValueAtTime() {},
        exponentialRampToValueAtTime() {},
        cancelScheduledValues() {},
      },
      connect() {},
      disconnect() {},
    };
  }
  resume() {
    return Promise.resolve();
  }
};

const {
  looksLikeEncryptedPayload,
  formatNotificationMessagePreview,
  triggerFilteredNotification,
} = await import('../src/lib/notifications.ts');
const {
  setNotificationAdapter,
  getAndroidNotificationDiagnostics,
  scheduleAndroidTestIncomingCall,
} = await import('../src/services/notifications.ts');

let nativeCalls = [];
let scheduledTestCallDelays = [];

beforeEach(() => {
  storage.clear();
  oscCount = 0;
  nativeCalls = [];
  scheduledTestCallDelays = [];
  setNotificationAdapter(null);
  globalThis.window = {
    HalaAndroidNotifications: {
      isSupported: () => true,
      getPermissionStatus: () => 'granted',
      requestPermission: () => {},
      showNotification: (title, body, tag, chatId) => {
        nativeCalls.push({ title, body, tag, chatId });
      },
      cancelMessageNotification: () => {},
      showIncomingCallNotification: () => {},
      cancelCallNotification: () => {},
      getFcmToken: () => 'fake-android-token',
      consumePendingActions: () => '[]',
      getNotificationDiagnostics: () =>
        JSON.stringify({
          sdkInt: 35,
          androidRelease: '15',
          manufacturer: 'Google',
          model: 'Pixel',
          notificationsEnabled: true,
          canUseFullScreenIntent: true,
          channels: {
            calls: {
              id: 'hala_calls_v5',
              exists: true,
              importance: 4,
              importanceLabel: 'IMPORTANCE_HIGH (4)',
              soundUri: 'android.resource://com.halachat.app/raw/hala_call_ringtone',
              lockscreenVisibility: 1,
              lockscreenVisibilityLabel: 'PUBLIC (1)',
            },
            messages: {
              id: 'hala_messages_v5',
              exists: true,
              importance: 4,
              importanceLabel: 'IMPORTANCE_HIGH (4)',
              soundUri: 'android.resource://com.halachat.app/raw/hala_message_tone',
              lockscreenVisibility: 1,
              lockscreenVisibilityLabel: 'PUBLIC (1)',
            },
          },
          isIgnoringBatteryOptimizations: false,
          appStandbyBucket: 10,
          appStandbyBucketLabel: 'ACTIVE (10)',
          fcmTokenPresent: true,
          lastFcmMessage: {
            received: true,
            timeMs: 1700000000000,
            priority: 1,
            priorityLabel: 'HIGH (1)',
            originalPriority: 1,
            originalPriorityLabel: 'HIGH (1)',
            type: 'call',
          },
        }),
      scheduleTestIncomingCall: (delaySeconds) => {
        scheduledTestCallDelays.push(delaySeconds);
      },
    },
  };
});

afterEach(() => {
  delete globalThis.window;
});

test('1. looksLikeEncryptedPayload detects E2EE ciphertext blobs without false positives on normal text', () => {
  assert.equal(looksLikeEncryptedPayload('{"iv":"abc123","ciphertext":"XYZ987"}'), true);
  assert.equal(looksLikeEncryptedPayload('E2EE:dGVzdA=='), true);
  assert.equal(
    looksLikeEncryptedPayload('U2FsdGVkX19aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789+/=='),
    true
  );

  assert.equal(looksLikeEncryptedPayload('Assalam o Alaikum bhai kaise ho?'), false);
  assert.equal(looksLikeEncryptedPayload('مرحبا كيف حالك؟'), false);
  assert.equal(looksLikeEncryptedPayload('Ok'), false);
});

test('2. formatNotificationMessagePreview shows decrypted text and clean voice/media previews without leaking ciphertext', () => {
  assert.equal(
    formatNotificationMessagePreview({
      type: 'text',
      content: '{"iv":"123","ciphertext":"SECRET_BLOB"}',
      decryptedText: 'Kahan pohanch gaye?',
    }),
    'Kahan pohanch gaye?'
  );

  // If decryption failed, raw ciphertext MUST NOT leak
  assert.equal(
    formatNotificationMessagePreview({
      type: 'text',
      content: '{"iv":"123","ciphertext":"SECRET_BLOB"}',
      decryptedText: null,
    }),
    'New message'
  );

  assert.equal(
    formatNotificationMessagePreview({
      type: 'voice',
      content: 'https://storage.example/voice.webm',
      duration: 14,
    }),
    '🎤 Voice message (0:14)'
  );

  assert.equal(
    formatNotificationMessagePreview({
      type: 'voice',
      duration: 9,
      language: 'ar',
    }),
    '🎤 رسالة صوتية (0:09)'
  );

  assert.equal(
    formatNotificationMessagePreview({
      type: 'image',
      caption: 'Sunset view',
    }),
    '📷 Sunset view'
  );

  assert.equal(
    formatNotificationMessagePreview({
      type: 'video',
    }),
    '🎥 Video'
  );

  assert.equal(
    formatNotificationMessagePreview({
      type: 'file',
      fileName: 'invoice.pdf',
    }),
    '📎 invoice.pdf'
  );
});

test('3. Android native notification forwards chatId for Direct Reply, blocks ciphertext, and avoids double Web Audio tone', () => {
  triggerFilteredNotification({
    chatType: '1-1',
    chatId: 'chat_abc_123',
    messageContent: 'Salam bhai!',
    senderName: 'Ahmed',
    currentUserName: 'Ali',
  });

  assert.equal(nativeCalls.length, 1);
  assert.equal(nativeCalls[0].title, 'Ahmed');
  assert.equal(nativeCalls[0].body, 'Salam bhai!');
  assert.equal(nativeCalls[0].chatId, 'chat_abc_123');
  assert.equal(nativeCalls[0].tag, 'chat-chat_abc_123');
  assert.equal(oscCount, 0, 'Web Audio must not double-play on native Android APK');

  // Even if raw encrypted payload somehow passed directly, guard blocks it
  triggerFilteredNotification({
    chatType: '1-1',
    chatId: 'chat_abc_123',
    messageContent: '{"iv":"abc","ciphertext":"deadbeef1234567890"}',
    senderName: 'Ahmed',
    currentUserName: 'Ali',
  });

  assert.equal(nativeCalls.length, 2);
  assert.equal(nativeCalls[1].body, 'New message');
});

test('4. getAndroidNotificationDiagnostics and scheduleAndroidTestIncomingCall wrap native bridge safely', () => {
  const diag = getAndroidNotificationDiagnostics();
  assert.ok(diag);
  assert.equal(diag.sdkInt, 35);
  assert.equal(diag.manufacturer, 'Google');
  assert.equal(diag.notificationsEnabled, true);
  assert.equal(diag.canUseFullScreenIntent, true);
  assert.equal(diag.channels.calls.id, 'hala_calls_v5');
  assert.equal(diag.channels.messages.id, 'hala_messages_v5');
  assert.equal(diag.appStandbyBucketLabel, 'ACTIVE (10)');
  assert.equal(diag.fcmTokenPresent, true);
  assert.equal(diag.lastFcmMessage.type, 'call');

  const ok = scheduleAndroidTestIncomingCall(10);
  assert.equal(ok, true);
  assert.deepEqual(scheduledTestCallDelays, [10]);
});

test('5. NotificationHelper bumps channels to v5 and deletes v4 channels at startup', () => {
  const helperSrc = fs.readFileSync(
    path.join(process.cwd(), 'android/app/src/main/java/com/halachat/app/NotificationHelper.java'),
    'utf8'
  );
  assert.match(helperSrc, /CHANNEL_MESSAGES\s*=\s*"hala_messages_v5"/);
  assert.match(helperSrc, /CHANNEL_CALLS\s*=\s*"hala_calls_v5"/);
  assert.match(helperSrc, /"hala_messages_v4"/);
  assert.match(helperSrc, /"hala_calls_v4"/);
  assert.match(helperSrc, /showIncomingCallNotification\(/);

  const manifestSrc = fs.readFileSync(
    path.join(process.cwd(), 'android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );
  assert.match(manifestSrc, /hala_messages_v5/);
});

test('6. Mobile prebuild plugin, Firestore rules, Cloud Functions, and 12 copyright-free WAV assets enable native tones, story pushes, and v6 channels', () => {
  const rulesSrc = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(rulesSrc, /match \/fcmTokens\/\{tokenId\}/);
  assert.match(rulesSrc, /isValidFcmTokenId/);
  assert.match(rulesSrc, /\['calling','ringing','ongoing','ended','declined','missed','cancelled'\]/);

  const functionsSrc = fs.readFileSync(path.join(process.cwd(), 'functions/index.js'), 'utf8');
  assert.match(functionsSrc, /exports\.sendStoryNotification\s*=\s*onDocumentCreated/);
  assert.match(functionsSrc, /directBootOk:\s*true/);
  assert.match(functionsSrc, /const chatType\s*=\s*String\(chatData\.type/);

  const pluginSrc = fs.readFileSync(
    path.join(process.cwd(), 'apps/mobile/plugins/withAndroidCallKeep.cjs'),
    'utf8'
  );
  assert.match(pluginSrc, /ic_hala_notification/);
  assert.match(pluginSrc, /showStoryNotification/);
  assert.match(pluginSrc, /android:allowBackup'\]\s*=\s*'false'/);
  assert.match(pluginSrc, /windowSplashScreenBackground',\s*'#066355'/);
  assert.match(pluginSrc, /hala_messages_v6/);
  assert.match(pluginSrc, /HalaAudioEngine/);
  assert.match(pluginSrc, /fun setNotificationPrefs/);
  assert.match(pluginSrc, /fun startCallRingback/);
  assert.match(pluginSrc, /fun startCallRingtone/);

  const expectedWavs = [
    'hala_call_ringtone.wav',
    'hala_call_celeste.wav',
    'hala_call_oud.wav',
    'hala_call_pulse.wav',
    'hala_message_tone.wav',
    'hala_msg_pop.wav',
    'hala_msg_harp.wav',
    'hala_msg_ping.wav',
    'hala_group_tritone.wav',
    'hala_group_marimba.wav',
    'hala_ringback_sonar.wav',
    'hala_ringback_pulse.wav',
  ];
  for (const fileName of expectedWavs) {
    const full = path.join(process.cwd(), 'apps/mobile/assets/sounds', fileName);
    assert.ok(fs.existsSync(full), `Missing audio asset: ${fileName}`);
    const buf = fs.readFileSync(full);
    assert.ok(buf.length > 10000, `Audio asset too small: ${fileName}`);
    assert.equal(buf.toString('ascii', 0, 4), 'RIFF', `Invalid RIFF header: ${fileName}`);
    assert.equal(buf.toString('ascii', 8, 12), 'WAVE', `Invalid WAVE header: ${fileName}`);
  }
});


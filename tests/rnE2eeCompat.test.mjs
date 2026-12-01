import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

// Provide browser globals for Web crypto.ts cross-interoperability verification
if (!globalThis.window) {
  globalThis.window = globalThis;
}
if (!globalThis.window.crypto) {
  Object.defineProperty(globalThis.window, 'crypto', {
    configurable: true,
    value: webcrypto,
  });
}
if (!globalThis.window.btoa) {
  globalThis.window.btoa = (str) => Buffer.from(str, 'binary').toString('base64');
}
if (!globalThis.window.atob) {
  globalThis.window.atob = (b64) => Buffer.from(b64, 'base64').toString('binary');
}

const rnCrypto = await import('../apps/mobile/src/crypto/e2eeProtocol.ts');
const rnDb = await import('../apps/mobile/src/storage/localDb.ts');
const rnFeatures = await import('../apps/mobile/src/features/featureRegistry.ts');
const rnConfig = await import('../apps/mobile/src/config/firebaseConfig.ts');
const webCrypto = await import('../src/lib/crypto.ts');

test('RN e2eeProtocol interoperates byte-for-byte with Web crypto.ts (1-on-1 & fingerprint)', async () => {
  const aliceKeys = await rnCrypto.generateIdentityKeyPair(webcrypto);
  const bobKeys = await webCrypto.generateUserKeyPair();

  const rnFingerprint = await rnCrypto.computePublicKeyFingerprint(aliceKeys.publicKeyJwk, webcrypto);
  const webFingerprint = await webCrypto.computePublicKeyFingerprint(aliceKeys.publicKeyJwk);
  assert.equal(rnFingerprint.length, 8);
  assert.equal(rnFingerprint, webFingerprint);

  // Alice (React Native) derives shared key & encrypts Arabic + Emoji text
  const rnShared = await rnCrypto.derive1on1AesKey(
    aliceKeys.privateKeyJwk,
    bobKeys.publicKeyJwk,
    webcrypto
  );
  const cipherFromRn = await rnCrypto.encryptE2eeTextV1('مرحبا من التطبيق الجديد 🔥', rnShared, webcrypto);
  assert.ok(cipherFromRn.startsWith('e2ee:v1:'));

  // Bob (Web) imports Alice's public key, derives AES-GCM key using WebCrypto, and decrypts
  const bobPrivCryptoKey = await webcrypto.subtle.importKey(
    'jwk',
    JSON.parse(bobKeys.privateKeyJwk),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey', 'deriveBits']
  );
  const alicePubCryptoKey = await webCrypto.importPeerPublicKey(aliceKeys.publicKeyJwk);
  assert.ok(alicePubCryptoKey);

  const webShared = await webcrypto.subtle.deriveKey(
    { name: 'ECDH', public: alicePubCryptoKey },
    bobPrivCryptoKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  const plainAtWeb = await webCrypto.decryptTextContent(cipherFromRn, webShared, 'ar', 'msg_test_1');
  assert.equal(plainAtWeb, 'مرحبا من التطبيق الجديد 🔥');

  // Reverse direction: Web encrypts -> RN decrypts
  const cipherFromWeb = await webCrypto.encryptTextContent('Hello from Hala Web!', webShared);
  assert.ok(cipherFromWeb?.encryptedString.startsWith('e2ee:v1:'));
  const plainAtRn = await rnCrypto.decryptE2eeTextV1(
    cipherFromWeb.encryptedString,
    rnShared,
    webcrypto
  );
  assert.equal(plainAtRn, 'Hello from Hala Web!');
});

test('RN group key wrap/unwrap and PBKDF2 600k PIN key backup roundtrip', async () => {
  const sender = await rnCrypto.generateIdentityKeyPair(webcrypto);
  const member = await rnCrypto.generateIdentityKeyPair(webcrypto);

  const groupKey = await rnCrypto.generateGroupAesKey(webcrypto);
  const wrapped = await rnCrypto.wrapGroupKeyForMember(
    sender.privateKeyJwk,
    sender.publicKeyJwk,
    member.publicKeyJwk,
    groupKey.rawBase64,
    webcrypto
  );

  const unwrappedAtMember = await rnCrypto.unwrapGroupKey(
    member.privateKeyJwk,
    wrapped,
    webcrypto
  );

  const groupCipher = await rnCrypto.encryptE2eeTextV1('Saudi Majlis Group Msg', groupKey.key, webcrypto);
  const groupPlain = await rnCrypto.decryptE2eeTextV1(groupCipher, unwrappedAtMember, webcrypto);
  assert.equal(groupPlain, 'Saudi Majlis Group Msg');

  // PBKDF2 600,000-iteration PIN backup roundtrip + compatibility with Web deriveKeyFromPin
  const backup = await rnCrypto.encryptKeyBackupWithPin(sender, '246810', webcrypto);
  const restored = await rnCrypto.decryptKeyBackupWithPin('246810', backup, webcrypto);
  assert.deepEqual(restored, sender);

  const wrongPin = await rnCrypto.decryptKeyBackupWithPin('000000', backup, webcrypto);
  assert.equal(wrongPin, null);

  const webDerivedPinKey = await webCrypto.deriveKeyFromPin('246810', backup.salt);
  const decryptedByWeb = await webcrypto.subtle.decrypt(
    { name: 'AES-GCM', iv: rnCrypto.base64ToBytes(backup.iv) },
    webDerivedPinKey,
    rnCrypto.base64ToBytes(backup.blob)
  );
  const parsedByWeb = JSON.parse(new TextDecoder().decode(decryptedByWeb));
  assert.equal(parsedByWeb.priv, sender.privateKeyJwk);
});

test('Local SQLite WAL schema executes statements in order and registry includes Saudi + Global pillars', async () => {
  const executed = [];
  await rnDb.initializeLocalSchema({
    async execAsync(sql) {
      executed.push(sql);
    },
  });
  assert.ok(executed.some((s) => s.includes('PRAGMA journal_mode = WAL')));
  assert.ok(executed.some((s) => s.includes('CREATE TABLE IF NOT EXISTS chats')));
  assert.ok(executed.some((s) => s.includes('streak_count')));
  assert.ok(executed.some((s) => s.includes('ephemeral_ttl_sec')));
  assert.ok(executed.some((s) => s.includes('CREATE TABLE IF NOT EXISTS media_transfers')));

  const caps = rnFeatures.getCapabilitiesForRegion('saudi_gcc');
  const ids = new Set(caps.map((c) => c.id));
  assert.ok(ids.has('camera_first_snaps'));
  assert.ok(ids.has('view_once_ephemeral_snaps'));
  assert.ok(ids.has('snap_streaks_and_screenshot_alert'));
  assert.ok(ids.has('friends_majlis_map'));
  assert.ok(ids.has('native_hd_webrtc_calls'));
  assert.ok(ids.has('spotlight_native_reels'));
  assert.equal(rnConfig.HALA_FIREBASE_CONFIG.projectId, 'gen-lang-client-0446181078');
  assert.equal(
    rnConfig.HALA_FIREBASE_CONFIG.firestoreDatabaseId,
    'ai-studio-hala-efac1993-f3c4-44ed-b676-ccb87cb486aa'
  );
});

test('Mobile app.json and Zero-Waste CI workflow enforce New Arch, minSdk 24, valid plugins, and manual-only triggers', () => {
  const appJsonPath = path.resolve(process.cwd(), 'apps/mobile/app.json');
  const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
  assert.equal(appJson.expo.newArchEnabled, true);
  assert.equal(appJson.expo.jsEngine, 'hermes');
  assert.equal(appJson.expo.android.package, 'com.halachat.app');
  assert.equal(appJson.expo.ios.bundleIdentifier, 'com.halachat.app');
  assert.equal(appJson.expo.icon, './assets/icon.png');
  assert.equal(appJson.expo.splash?.image, './assets/splash-icon.png');
  assert.equal(appJson.expo.splash?.backgroundColor, '#066355');
  assert.equal(appJson.expo.android.adaptiveIcon?.foregroundImage, './assets/adaptive-icon.png');
  assert.equal(appJson.expo.android.adaptiveIcon?.backgroundColor, '#066355');
  assert.ok(!appJson.expo.plugins.includes('expo-screen-capture'));
  assert.ok(appJson.expo.plugins.includes('./plugins/withAndroidCallKeep.cjs'));

  for (const relAsset of [
    'apps/mobile/assets/icon.png',
    'apps/mobile/assets/splash-icon.png',
    'apps/mobile/assets/splash-gradient.png',
    'apps/mobile/assets/adaptive-icon.png',
    'apps/mobile/assets/sounds/hala_call_ringtone.wav',
    'apps/mobile/assets/sounds/hala_message_tone.wav',
    'apps/mobile/plugins/withAndroidCallKeep.cjs',
    'apps/mobile/src/screens/SplashWelcomeScreen.tsx',
    'apps/mobile/src/theme/halaTheme.tsx',
    'apps/mobile/src/screens/CallHistoryScreen.tsx',
    'apps/mobile/src/components/HomeSheets.tsx',
    'apps/mobile/src/features/permissionService.ts',
    'apps/mobile/src/components/PermissionOnboardingModal.tsx',
    'apps/mobile/src/notifications/nativeNotificationBridge.ts',
  ]) {
    assert.ok(fs.existsSync(path.resolve(process.cwd(), relAsset)), `Missing ${relAsset}`);
  }

  const callKeepPlugin = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/mobile/plugins/withAndroidCallKeep.cjs'),
    'utf8'
  );
  assert.match(callKeepPlugin, /io\.wazo\.callkeep\.VoiceConnectionService/);
  assert.match(callKeepPlugin, /xmlns:tools/);
  assert.match(callKeepPlugin, /tools:replace/);
  assert.match(callKeepPlugin, /windowSplashScreenAnimatedIcon/);
  assert.match(callKeepPlugin, /HalaNativeCryptoModule/);
  assert.match(callKeepPlugin, /HalaNativeCryptoPackage/);
  assert.match(callKeepPlugin, /PBKDF2WithHmacSHA256/);
  assert.match(callKeepPlugin, /HalaFirebaseMessagingService/);
  assert.match(callKeepPlugin, /HalaNotificationHelper/);
  assert.match(callKeepPlugin, /HalaNotificationModule/);
  assert.match(callKeepPlugin, /CallStyle\.forIncomingCall/);
  assert.match(callKeepPlugin, /MessagingStyle/);
  assert.match(callKeepPlugin, /ACQUIRE_CAUSES_WAKEUP/);
  assert.match(callKeepPlugin, /android:showWhenLocked/);
  assert.match(callKeepPlugin, /android:turnScreenOn/);

  const polyfillSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/mobile/src/crypto/rnWebCryptoPolyfill.ts'),
    'utf8'
  );
  assert.match(polyfillSrc, /HalaNativeCrypto/);
  assert.match(polyfillSrc, /pbkdf2Sha256/);

  const sqliteRepoSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/mobile/src/storage/sqliteRepo.ts'),
    'utf8'
  );
  assert.match(sqliteRepoSrc, /ORDER BY created_at DESC\s+LIMIT/);

  const msgSvcSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/mobile/src/messaging/chatMessagingService.ts'),
    'utf8'
  );
  assert.match(msgSvcSrc, /decryptMediaToDataUri/);

  const appTsx = fs.readFileSync(path.resolve(process.cwd(), 'apps/mobile/App.tsx'), 'utf8');
  assert.doesNotMatch(appTsx, /SafeAreaProvider/);
  assert.match(appTsx, /SplashWelcomeScreen/);
  assert.match(appTsx, /HalaThemeProvider/);
  assert.match(appTsx, /CallHistoryScreen/);
  assert.match(appTsx, /SettingsSheet/);
  assert.match(appTsx, /MoreToolsSheet/);
  assert.match(appTsx, /PermissionOnboardingModal/);
  assert.match(appTsx, /ensureNativeNotificationChannels/);

  const buildProps = appJson.expo.plugins.find(
    (p) => Array.isArray(p) && p[0] === 'expo-build-properties'
  );
  assert.ok(buildProps);
  assert.equal(buildProps[1].android.minSdkVersion, 24);
  assert.equal(buildProps[1].android.targetSdkVersion, 35);
  assert.equal(buildProps[1].android.kotlinVersion, '1.9.25');

  const mobilePkg = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'apps/mobile/package.json'), 'utf8')
  );
  assert.ok(mobilePkg.dependencies['expo-asset']);
  assert.ok(mobilePkg.dependencies['expo-system-ui']);
  assert.ok(mobilePkg.dependencies['@noble/ciphers']);
  assert.ok(mobilePkg.dependencies['@noble/curves']);
  assert.ok(mobilePkg.dependencies['@noble/hashes']);
  assert.equal(mobilePkg.dependencies['expo-updates'], undefined);
  assert.equal(mobilePkg.dependencies['react-native-quick-crypto'], undefined);
  assert.equal(mobilePkg.dependencies['react-native-safe-area-context'], undefined);

  const workflowPath = path.resolve(process.cwd(), 'apps/mobile/.github/workflows/mobile-build.yml');
  const workflow = fs.readFileSync(workflowPath, 'utf8');
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /branches:\s*\n\s*-\s*main/);

  const rootMobileWf = fs.readFileSync(
    path.resolve(process.cwd(), '.github/workflows/mobile-build.yml'),
    'utf8'
  );
  assert.match(rootMobileWf, /workflow_dispatch:/);
  assert.match(rootMobileWf, /working-directory:\s*apps\/mobile/);
  assert.doesNotMatch(rootMobileWf, /branches:\s*\n\s*-\s*main/);

  const rootLegacyWf = fs.readFileSync(
    path.resolve(process.cwd(), '.github/workflows/android.yml'),
    'utf8'
  );
  assert.match(rootLegacyWf, /workflow_dispatch:/);
  assert.doesNotMatch(rootLegacyWf, /branches:\s*\n\s*-\s*main/);
});

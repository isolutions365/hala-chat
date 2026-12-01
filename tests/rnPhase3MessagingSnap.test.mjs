import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { test } from 'node:test';

const rnCrypto = await import('../apps/mobile/src/crypto/e2eeProtocol.ts');
const {
  createInMemoryKeyValueStore,
  LocalChatRepository,
} = await import('../apps/mobile/src/storage/sqliteRepo.ts');
const {
  createInMemorySqliteFallback,
} = await import('../apps/mobile/src/firebase/rnFirebaseAdapters.ts');
const {
  encodeSnapCaptionEnvelope,
  decodeSnapCaptionEnvelope,
  computeDailyStreakFromMessages,
} = await import('../apps/mobile/src/messaging/snapEnvelope.ts');
const {
  buildStorageMediaPath,
  encryptMediaBytes,
  MAX_CHAT_MEDIA_BYTES,
  ResumableMediaService,
} = await import('../apps/mobile/src/media/resumableMediaService.ts');
const {
  MobileChatMessagingService,
} = await import('../apps/mobile/src/messaging/chatMessagingService.ts');
const {
  FirestoreChatSyncEngine,
} = await import('../apps/mobile/src/sync/firestoreChatSync.ts');

const FIRESTORE_ALLOWED_MSG_KEYS = new Set([
  'senderId',
  'senderName',
  'content',
  'type',
  'status',
  'timestamp',
  'caption',
  'duration',
  'stickerUrl',
  'pollData',
  'expiresAt',
  'mediaIv',
  'reactions',
  'reactionsBy',
  'pollVotes',
  'readBy',
  'deliveredTo',
  'deletedFor',
  'isPinned',
  'pinnedAt',
  'pinnedBy',
  'isEdited',
  'editedAt',
  'isDeletedForEveryone',
  'deletedAt',
  'fileName',
  'fileSize',
  'fileType',
]);

const FIRESTORE_ALLOWED_MSG_TYPES = new Set([
  'text',
  'image',
  'video',
  'voice',
  'sticker',
  'poll',
  'file',
  'location',
]);

test('snapEnvelope encodes/decodes View-Once Snaps and computes consecutive daily mutual streaks', () => {
  const encoded = encodeSnapCaptionEnvelope({
    viewOnce: true,
    ttlSec: 10,
    filter: 'riyadh_gold',
    captionText: 'قهوة المساء في الرياض ☕',
  });
  assert.ok(encoded.startsWith('hala:snap:v1:'));

  const decoded = decodeSnapCaptionEnvelope(encoded);
  assert.deepEqual(decoded, {
    viewOnce: true,
    ttlSec: 10,
    filter: 'riyadh_gold',
    captionText: 'قهوة المساء في الرياض ☕',
  });
  assert.equal(decodeSnapCaptionEnvelope('plain caption'), null);

  const dayMs = 24 * 60 * 60 * 1000;
  const baseDay = 20700 * dayMs + 12 * 60 * 60 * 1000;

  // 3 consecutive mutual UTC days (today, today-1, today-2) -> streak = 3
  const activeStreak = computeDailyStreakFromMessages(
    [
      { senderId: 'u1', createdAtMs: baseDay - 2 * dayMs },
      { senderId: 'u2', createdAtMs: baseDay - 2 * dayMs + 60_000 },
      { senderId: 'u1', createdAtMs: baseDay - 1 * dayMs },
      { senderId: 'u2', createdAtMs: baseDay - 1 * dayMs + 60_000 },
      { senderId: 'u1', createdAtMs: baseDay },
      { senderId: 'u2', createdAtMs: baseDay + 60_000 },
    ],
    'u1',
    baseDay + 5000
  );
  assert.equal(activeStreak.streakCount, 3);
  assert.ok(activeStreak.expiresAtMs > baseDay);

  // Only one sender replied -> streak = 0
  const oneSided = computeDailyStreakFromMessages(
    [
      { senderId: 'u1', createdAtMs: baseDay },
      { senderId: 'u1', createdAtMs: baseDay - dayMs },
    ],
    'u1',
    baseDay + 5000
  );
  assert.equal(oneSided.streakCount, 0);

  // Gap > 1 full UTC day -> broken streak = 0
  const broken = computeDailyStreakFromMessages(
    [
      { senderId: 'u1', createdAtMs: baseDay - 3 * dayMs },
      { senderId: 'u2', createdAtMs: baseDay - 3 * dayMs + 5000 },
    ],
    'u1',
    baseDay
  );
  assert.equal(broken.streakCount, 0);
});

test('ResumableMediaService encrypts media with AES-GCM, enforces 20MB storage.rules limit, and tracks SQLite progress', async () => {
  const me = await rnCrypto.generateIdentityKeyPair(webcrypto);
  const peer = await rnCrypto.generateIdentityKeyPair(webcrypto);
  const aesKey = await rnCrypto.derive1on1AesKey(me.privateKeyJwk, peer.publicKeyJwk, webcrypto);

  // Storage path stays valid for storage.rules assetId <= 100
  const path = buildStorageMediaPath(
    'user_sa_966',
    'msg_super_long_identifier_'.repeat(6),
    'enc'
  );
  const assetSegment = path.split('/')[2];
  assert.ok(path.startsWith('media/user_sa_966/'));
  assert.ok(assetSegment.length <= 100);

  // Oversize check (> 20 MB)
  const oversized = new Uint8Array(MAX_CHAT_MEDIA_BYTES + 1);
  await assert.rejects(
    () => encryptMediaBytes(oversized, aesKey, webcrypto),
    /20 MB storage\.rules limit/
  );

  // Successful upload + decryption verification
  const db = createInMemorySqliteFallback();
  const repo = new LocalChatRepository(db, createInMemoryKeyValueStore());
  const sampleBytes = new TextEncoder().encode('binary-snap-image-payload-riyadh');
  const progressEvents = [];
  let uploadedCipherBytes = null;

  const mediaService = new ResumableMediaService({
    repo,
    cryptoProvider: webcrypto,
    storage: {
      startEncryptedMediaUpload({ storagePath, encryptedBytes, contentType }) {
        assert.equal(contentType, 'application/octet-stream');
        assert.ok(storagePath.startsWith('media/uid_1/'));
        uploadedCipherBytes = encryptedBytes;
        let progressCb = null;
        return {
          onProgress(cb) {
            progressCb = cb;
          },
          async waitForDownloadUrl() {
            progressCb?.(Math.floor(encryptedBytes.byteLength / 2), encryptedBytes.byteLength);
            progressCb?.(encryptedBytes.byteLength, encryptedBytes.byteLength);
            return `https://firebasestorage.googleapis.com/v0/b/gen-lang-client-0446181078.firebasestorage.app/o/${encodeURIComponent(storagePath)}`;
          },
        };
      },
    },
  });

  const result = await mediaService.uploadEncryptedMedia({
    uid: 'uid_1',
    messageId: 'snap_101',
    localUri: 'file:///tmp/snap_101.jpg',
    rawBytes: sampleBytes,
    aesKey,
    onProgress: (pct) => progressEvents.push(pct),
  });

  assert.deepEqual(progressEvents, [50, 100]);
  assert.ok(result.downloadUrl.includes('gen-lang-client-0446181078'));
  assert.ok(uploadedCipherBytes);

  // Decrypt uploaded bytes using peer's derived AES key + returned IV
  const peerAesKey = await rnCrypto.derive1on1AesKey(peer.privateKeyJwk, me.publicKeyJwk, webcrypto);
  const decryptedBuf = await webcrypto.subtle.decrypt(
    { name: 'AES-GCM', iv: rnCrypto.base64ToBytes(result.mediaIvB64) },
    peerAesKey,
    uploadedCipherBytes
  );
  assert.equal(new TextDecoder().decode(decryptedBuf), 'binary-snap-image-payload-riyadh');

  const transferRow = await repo.getMediaTransfer(result.transferId);
  assert.equal(transferRow.status, 'completed');
  assert.equal(transferRow.remote_url, result.downloadUrl);
});

test('MobileChatMessagingService enforces firestore.rules schema, E2EE text, View-Once burn immunity, screenshot alert, and streak persistence', async () => {
  const me = await rnCrypto.generateIdentityKeyPair(webcrypto);
  const peer = await rnCrypto.generateIdentityKeyPair(webcrypto);

  const db = createInMemorySqliteFallback();
  const repo = new LocalChatRepository(db, createInMemoryKeyValueStore());
  await repo.saveIdentityKeys('uid_me', me);

  const chatId = 'chat_snap_test';
  await repo.upsertChats([
    {
      id: chatId,
      type: '1-1',
      title: 'Sultan',
      avatar_url: null,
      last_message_id: null,
      last_message_preview: null,
      last_message_at: 1700000000000,
      unread_count: 0,
      pinned: 0,
      archived: 0,
      streak_count: 0,
      streak_expires_at: 0,
      updated_at: 1700000000000,
    },
  ]);

  const remoteStore = [];
  let emitRemote = null;

  const messaging = new MobileChatMessagingService({
    repo,
    cryptoProvider: webcrypto,
    firestore: {
      subscribeToMessages(_cid, onSnap) {
        emitRemote = onSnap;
        return () => {};
      },
      async createMessage(_cid, messageId, payload) {
        // Strict firestore.rules validation
        assert.ok(
          FIRESTORE_ALLOWED_MSG_TYPES.has(payload.type),
          `Forbidden Firestore message type: ${payload.type}`
        );
        for (const key of Object.keys(payload)) {
          assert.ok(
            FIRESTORE_ALLOWED_MSG_KEYS.has(key),
            `Forbidden Firestore message key: ${key}`
          );
        }
        remoteStore.push({ id: messageId, ...payload });
      },
      async updateChatLastMessage() {},
    },
  });

  const ctx = {
    chatId,
    type: '1-1',
    peerPublicKeyJwk: peer.publicKeyJwk,
  };

  // Seed pre-cached mutual messages from yesterday for 0ms open + 2-day mutual streak verification
  const yesterdayMs = Date.now() - 24 * 60 * 60 * 1000;
  await repo.upsertMessages([
    {
      id: 'm_cached',
      chat_id: chatId,
      sender_id: 'uid_peer',
      type: 'text',
      ciphertext: 'e2ee:v1:abc',
      plaintext_cache: 'Cached instant open message',
      media_local_uri: null,
      media_remote_url: null,
      media_iv: null,
      blurhash: null,
      ephemeral_ttl_sec: null,
      viewed_at: null,
      created_at: yesterdayMs,
      delivery_status: 'sent',
    },
    {
      id: 'm_cached_me_yesterday',
      chat_id: chatId,
      sender_id: 'uid_me',
      type: 'text',
      ciphertext: 'e2ee:v1:def',
      plaintext_cache: 'Yesterday reply',
      media_local_uri: null,
      media_remote_url: null,
      media_iv: null,
      blurhash: null,
      ephemeral_ttl_sec: null,
      viewed_at: null,
      created_at: yesterdayMs + 60_000,
      delivery_status: 'sent',
    },
  ]);

  const receivedUpdates = [];
  const stop = messaging.subscribeChatMessages('uid_me', ctx, (rows, streak) => {
    receivedUpdates.push({ rows, streak });
  });

  await new Promise((r) => setTimeout(r, 15));
  assert.equal(receivedUpdates[0].rows[0].plaintext_cache, 'Cached instant open message');

  // 1. Send encrypted text
  const sentText = await messaging.sendEncryptedText({
    uid: 'uid_me',
    senderName: 'Faisal',
    ctx,
    text: 'السلام عليكم، جاهز للطلعة؟',
  });
  assert.ok(sentText.ciphertext.startsWith('e2ee:v1:'));

  // 2. Peer sends View-Once Snap -> decrypts envelope, then view & burn locally
  const peerKey = await rnCrypto.derive1on1AesKey(peer.privateKeyJwk, me.publicKeyJwk, webcrypto);
  const snapEnvelope = encodeSnapCaptionEnvelope({
    viewOnce: true,
    ttlSec: 7,
    filter: 'jeddah_sunset',
    captionText: 'Corniche view 🌅',
  });
  const encryptedSnapCaption = await rnCrypto.encryptE2eeTextV1(snapEnvelope, peerKey, webcrypto);

  const nowIso = new Date().toISOString();
  const snapRemoteDoc = {
    id: 'snap_from_peer',
    senderId: 'uid_peer',
    senderName: 'Sultan',
    content: 'https://firebasestorage.googleapis.com/v0/b/hala/o/snap_enc.bin',
    type: 'image',
    status: 'sent',
    timestamp: nowIso,
    caption: encryptedSnapCaption,
    mediaIv: 'AAAAAAAAAAAAAA==',
    expiresAt: new Date(Date.now() + 7000).toISOString(),
  };
  remoteStore.push(snapRemoteDoc);
  emitRemote(remoteStore);

  await new Promise((r) => setTimeout(r, 30));
  let latest = receivedUpdates[receivedUpdates.length - 1];
  const snapRow = latest.rows.find((r) => r.id === 'snap_from_peer');
  assert.equal(snapRow.ephemeral_ttl_sec, 7);
  assert.equal(snapRow.plaintext_cache, 'Corniche view 🌅');
  assert.equal(snapRow.media_remote_url, snapRemoteDoc.content);
  assert.equal(latest.streak, 2); // mutual yesterday (m_cached) + today (sentText / snap_from_peer)

  // Consume / burn the View-Once Snap
  await messaging.consumeViewOnceSnap('snap_from_peer');
  const afterBurn = await messaging.loadCachedMessages(chatId);
  const burnedRow = afterBurn.find((r) => r.id === 'snap_from_peer');
  assert.ok(burnedRow.viewed_at);
  assert.equal(burnedRow.media_remote_url, null);
  assert.equal(burnedRow.plaintext_cache, '[Viewed Snap]');

  // Subsequent Firestore snapshot MUST NOT resurrect burned Snap media URI
  emitRemote(remoteStore);
  await new Promise((r) => setTimeout(r, 25));
  latest = receivedUpdates[receivedUpdates.length - 1];
  const stillBurned = latest.rows.find((r) => r.id === 'snap_from_peer');
  assert.ok(stillBurned.viewed_at);
  assert.equal(stillBurned.media_remote_url, null);

  // 3. Screenshot Alert sends E2EE notification message
  const alertRow = await messaging.sendScreenshotAlert({
    uid: 'uid_me',
    senderName: 'Faisal',
    ctx,
  });
  assert.ok(alertRow.plaintext_cache.includes('screenshot'));
  assert.ok(alertRow.ciphertext.startsWith('e2ee:v1:'));

  // 4. Outbound Snap also writes Firestore-compliant 'image' type
  const outSnap = await messaging.sendEncryptedSnap({
    uid: 'uid_me',
    senderName: 'Faisal',
    ctx,
    mediaType: 'image',
    downloadUrl: 'https://firebasestorage.googleapis.com/v0/b/hala/o/out.enc',
    mediaIvB64: 'BBBBBBBBBBBBBB==',
    viewOnce: true,
    ttlSec: 10,
    filter: 'emerald_glow',
    captionText: 'Riyadh Boulevard',
  });
  assert.equal(outSnap.type, 'image');
  assert.equal(outSnap.ephemeral_ttl_sec, 10);

  stop();
});

test('FirestoreChatSyncEngine caches ChatContextInfo for Phase 3 Conversation handoff', async () => {
  const me = await rnCrypto.generateIdentityKeyPair(webcrypto);
  const peer = await rnCrypto.generateIdentityKeyPair(webcrypto);
  const db = createInMemorySqliteFallback();
  const repo = new LocalChatRepository(db, createInMemoryKeyValueStore());
  await repo.saveIdentityKeys('uid_me', me);

  let emitChats = null;
  const syncEngine = new FirestoreChatSyncEngine({
    repo,
    cryptoProvider: webcrypto,
    source: {
      subscribeToUserChats(_uid, onSnap) {
        emitChats = onSnap;
        return () => {};
      },
      fetchPeerPublicKey: async () => peer.publicKeyJwk,
    },
  });

  const stop = syncEngine.start('uid_me', () => {});
  emitChats([
    {
      id: 'c_1on1',
      type: '1-1',
      participants: ['uid_me', 'uid_peer'],
      participantDetails: {
        uid_peer: { name: 'Reem', publicKey: peer.publicKeyJwk },
      },
      updatedAt: new Date().toISOString(),
    },
  ]);

  await new Promise((r) => setTimeout(r, 20));
  stop();

  const ctx = syncEngine.getCachedChatContext('c_1on1');
  assert.equal(ctx.chatId, 'c_1on1');
  assert.equal(ctx.type, '1-1');
  assert.equal(ctx.peerPublicKeyJwk, peer.publicKeyJwk);
});

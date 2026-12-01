import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { test } from 'node:test';

const {
  MobileAuthService,
  normalizePhoneToE164,
} = await import('../apps/mobile/src/auth/authService.ts');
const {
  createInMemoryKeyValueStore,
  LocalChatRepository,
} = await import('../apps/mobile/src/storage/sqliteRepo.ts');
const {
  FirestoreChatSyncEngine,
} = await import('../apps/mobile/src/sync/firestoreChatSync.ts');
const rnCrypto = await import('../apps/mobile/src/crypto/e2eeProtocol.ts');

function createMockSqliteDb() {
  const chats = new Map();
  const cursors = new Map();
  const statements = [];

  return {
    statements,
    async execAsync(sql) {
      statements.push(sql);
    },
    async runAsync(sql, params = []) {
      if (sql.includes('INSERT INTO chats')) {
        const [
          id,
          type,
          title,
          avatar_url,
          last_message_id,
          last_message_preview,
          last_message_at,
          unread_count,
          pinned,
          archived,
          streak_count,
          streak_expires_at,
          updated_at,
        ] = params;
        chats.set(String(id), {
          id,
          type,
          title,
          avatar_url,
          last_message_id,
          last_message_preview,
          last_message_at,
          unread_count,
          pinned,
          archived,
          streak_count,
          streak_expires_at,
          updated_at,
        });
      } else if (sql.includes('INSERT INTO sync_cursors')) {
        const [key, value] = params;
        cursors.set(String(key), String(value));
      }
    },
    async getAllAsync(sql, params = []) {
      if (sql.includes('FROM sync_cursors')) {
        const val = cursors.get(String(params[0]));
        return val ? [{ cursor_value: val }] : [];
      }
      return Array.from(chats.values())
        .filter((r) => Number(r.archived ?? 0) === 0)
        .sort((a, b) => {
          const pinDiff = Number(b.pinned ?? 0) - Number(a.pinned ?? 0);
          if (pinDiff !== 0) return pinDiff;
          return Number(b.last_message_at ?? 0) - Number(a.last_message_at ?? 0);
        });
    },
  };
}

test('normalizePhoneToE164 formats Saudi local numbers and international numbers accurately', () => {
  assert.equal(normalizePhoneToE164('0501234567', '+966'), '+966501234567');
  assert.equal(normalizePhoneToE164('501234567', '+966'), '+966501234567');
  assert.equal(normalizePhoneToE164('+966501234567'), '+966501234567');
  assert.equal(normalizePhoneToE164('+1 (415) 555-0199'), '+14155550199');
  assert.throws(() => normalizePhoneToE164('123', '+966'));
});

test('MobileAuthService handles OTP sign-in, 2FA PIN backup restore, and KEY_MISMATCH protection', async () => {
  const originalKeys = await rnCrypto.generateIdentityKeyPair(webcrypto);
  const backupOnServer = await rnCrypto.encryptKeyBackupWithPin(originalKeys, '654321', webcrypto);

  const serverDocs = new Map([
    [
      'user_sa_1',
      {
        id: 'user_sa_1',
        name: 'Faisal',
        phone: '+966501234567',
        public_key: originalKeys.publicKeyJwk,
        two_factor: { enabled: true },
      },
    ],
  ]);

  const db = createMockSqliteDb();
  const kv = createInMemoryKeyValueStore();
  const repo = new LocalChatRepository(db, kv);

  const authService = new MobileAuthService({
    auth: {
      getCurrentUser: () => null,
      onAuthStateChanged: () => () => {},
      signInWithPhoneNumber: async (e164) => ({
        confirm: async (code) => {
          assert.equal(e164, '+966501234567');
          assert.equal(code, '112233');
          return {
            uid: 'user_sa_1',
            phoneNumber: e164,
            email: null,
            emailVerified: false,
          };
        },
      }),
      signInWithEmailAndPassword: async () => {
        throw new Error('unused');
      },
      createUserWithEmailAndPassword: async () => {
        throw new Error('unused');
      },
      signOut: async () => {},
    },
    profiles: {
      fetchUserDoc: async (uid) => serverDocs.get(uid) ?? null,
      publishPublicKey: async (uid, pub) => {
        const existing = serverDocs.get(uid) ?? { id: uid, name: 'New', phone: '' };
        serverDocs.set(uid, { ...existing, public_key: pub });
      },
    },
    vault: {
      verifyPin: async (pin) => {
        assert.equal(pin, '654321');
        return { sessionToken: 'vault_tok_abc' };
      },
      getKeyBackup: async (tok) => {
        assert.equal(tok, 'vault_tok_abc');
        return backupOnServer;
      },
      saveKeyBackup: async () => {},
    },
    repo,
    cryptoProvider: webcrypto,
  });

  // 1. Phone OTP Sign-In
  const confirmHandle = await authService.sendPhoneOtp('0501234567', '+966');
  const user = await authService.confirmPhoneOtp(confirmHandle, '112233');
  assert.equal(user.uid, 'user_sa_1');

  // 2. Fresh device detects server public key -> RESTORE_REQUIRED (does NOT overwrite!)
  const firstStatus = await authService.reconcileIdentityKeys('user_sa_1');
  assert.equal(firstStatus.status, 'restore_required');

  // 3. Verify 2FA PIN + Restore Encrypted Key Backup
  const restoreRes = await authService.verifyPinAndRestoreKeys('user_sa_1', '654321');
  assert.equal(restoreRes.restored, true);
  assert.deepEqual(restoreRes.keys, originalKeys);

  // 4. Subsequent check returns READY with matching fingerprint
  const readyStatus = await authService.reconcileIdentityKeys('user_sa_1');
  assert.equal(readyStatus.status, 'ready');
  assert.equal(readyStatus.keys.publicKeyJwk, originalKeys.publicKeyJwk);

  // 5. Key mismatch protection if local key differs from server key
  const rogueKeys = await rnCrypto.generateIdentityKeyPair(webcrypto);
  await repo.saveIdentityKeys('user_sa_1', rogueKeys);
  const mismatchStatus = await authService.reconcileIdentityKeys('user_sa_1');
  assert.equal(mismatchStatus.status, 'key_mismatch');
});

test('FirestoreChatSyncEngine hydrates cached SQLite immediately and decrypts batched 1-on-1 & group snapshots', async () => {
  const me = await rnCrypto.generateIdentityKeyPair(webcrypto);
  const peer = await rnCrypto.generateIdentityKeyPair(webcrypto);
  const shared1on1 = await rnCrypto.derive1on1AesKey(
    peer.privateKeyJwk,
    me.publicKeyJwk,
    webcrypto
  );
  const encrypted1on1 = await rnCrypto.encryptE2eeTextV1(
    'هلا والله، متى نطلع؟',
    shared1on1,
    webcrypto
  );

  const grp = await rnCrypto.generateGroupAesKey(webcrypto);
  const wrappedForMe = await rnCrypto.wrapGroupKeyForMember(
    peer.privateKeyJwk,
    peer.publicKeyJwk,
    me.publicKeyJwk,
    grp.rawBase64,
    webcrypto
  );
  const encryptedGroupMsg = await rnCrypto.encryptE2eeTextV1(
    'Majlis tonight at 9 PM',
    grp.key,
    webcrypto
  );

  const db = createMockSqliteDb();
  const kv = createInMemoryKeyValueStore();
  const repo = new LocalChatRepository(db, kv);
  await repo.saveIdentityKeys('uid_me', me);

  // Seed pre-existing cached chat to verify instant 0ms local read
  await repo.upsertChats([
    {
      id: 'cached_chat_1',
      type: '1-1',
      title: 'Cached Friend',
      avatar_url: null,
      last_message_id: 'm0',
      last_message_preview: 'Cached offline preview',
      last_message_at: 1700000000000,
      unread_count: 0,
      pinned: 0,
      archived: 0,
      streak_count: 3,
      streak_expires_at: 0,
      updated_at: 1700000000000,
    },
  ]);

  let emitSnapshot = null;
  const syncEngine = new FirestoreChatSyncEngine({
    repo,
    cryptoProvider: webcrypto,
    source: {
      subscribeToUserChats(_uid, onSnap) {
        emitSnapshot = onSnap;
        return () => {};
      },
      fetchPeerPublicKey: async (peerId) => (peerId === 'uid_peer' ? peer.publicKeyJwk : null),
    },
  });

  const updates = [];
  const stop = syncEngine.start('uid_me', (rows) => {
    updates.push(rows);
  });

  // Allow 0ms cached hydration microtask
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(updates.length, 1);
  assert.equal(updates[0][0].title, 'Cached Friend');

  // Emit remote Firestore snapshot with 1-on-1 encrypted, group encrypted (pinned), and archived chat
  emitSnapshot([
    {
      id: 'chat_1on1',
      type: '1-1',
      participants: ['uid_me', 'uid_peer'],
      participantDetails: {
        uid_peer: { name: 'Noura', avatarUrl: null },
      },
      streakCount: 14,
      lastMessage: {
        id: 'm1',
        senderId: 'uid_peer',
        type: 'text',
        content: encrypted1on1,
        timestamp: '2026-11-28T08:00:00.000Z',
      },
      updatedAt: '2026-11-28T08:00:00.000Z',
    },
    {
      id: 'chat_group_pinned',
      type: 'group',
      name: 'Riyadh Majlis',
      participants: ['uid_me', 'uid_peer'],
      pinnedBy: ['uid_me'],
      encryptedGroupKeys: { uid_me: wrappedForMe },
      lastMessage: {
        id: 'm2',
        senderId: 'uid_peer',
        type: 'text',
        content: encryptedGroupMsg,
        timestamp: '2026-11-27T20:00:00.000Z',
      },
      updatedAt: '2026-11-27T20:00:00.000Z',
    },
    {
      id: 'chat_archived',
      type: '1-1',
      participants: ['uid_me', 'uid_old'],
      archivedBy: ['uid_me'],
      participantDetails: { uid_old: { name: 'Archived User' } },
      updatedAt: '2026-11-20T00:00:00.000Z',
    },
  ]);

  await new Promise((r) => setTimeout(r, 40));
  stop();

  const latest = updates[updates.length - 1];
  assert.equal(latest.length, 3); // archived excluded, cached_chat_1 + 2 active
  // Pinned group sorts first
  assert.equal(latest[0].id, 'chat_group_pinned');
  assert.equal(latest[0].last_message_preview, 'Majlis tonight at 9 PM');
  // 1-on-1 Arabic E2EE preview decrypted + streak preserved
  const oneOnOne = latest.find((c) => c.id === 'chat_1on1');
  assert.equal(oneOnOne.title, 'Noura');
  assert.equal(oneOnOne.last_message_preview, 'هلا والله، متى نطلع؟');
  assert.equal(oneOnOne.streak_count, 14);
  // Sync cursor saved
  const cursor = await repo.getSyncCursor('chats_uid_me');
  assert.ok(cursor);
});

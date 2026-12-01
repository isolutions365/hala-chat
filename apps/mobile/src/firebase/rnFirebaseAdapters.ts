import { HALA_FIREBASE_CONFIG } from '../config/firebaseConfig';
import {
  MobileAuthService,
  type MobileAuthAdapter,
  type MobileUserRecord,
  type UserProfileStoreAdapter,
  type VaultFunctionsAdapter,
} from '../auth/authService';
import {
  FirestoreChatSyncEngine,
  type ChatSyncSource,
  type RemoteChatDoc,
} from '../sync/firestoreChatSync';
import {
  MobileChatMessagingService,
  type ChatContextInfo,
  type FirestoreMessageWritePayload,
  type MessageFirestoreAdapter,
  type RemoteMessageDoc,
} from '../messaging/chatMessagingService';
import {
  ResumableMediaService,
  type StorageAdapter,
} from '../media/resumableMediaService';
import {
  MobileCallSignalingService,
  type CallSignalingAdapter,
  type CallSignalPayload,
  type MobileCallRecord,
} from '../calls/callSignalingService';
import {
  createNativeCallKitService,
  type MessagingModuleLike,
  type NativeCallKitService,
} from '../calls/nativeCallKitService';
import {
  FALLBACK_ICE_SERVERS,
  type IceServerConfig,
} from '../calls/mobileWebRtcManager';
import {
  SuperAppSocialService,
  type CommunityGroupItem,
  type CommunityPostItem,
  type PublicChannelItem,
  type SpotlightReelItem,
} from '../social/superAppSocialService';
import {
  createInMemoryKeyValueStore,
  LocalChatRepository,
  type KeyValueStore,
  type LocalChatRow,
  type SqliteStatementExecutor,
} from '../storage/sqliteRepo';
import {
  bytesToBase64,
  generateGroupAesKey,
  wrapGroupKeyForMember,
  type EncryptedGroupKeyPackage,
  type EncryptedPinBackup,
} from '../crypto/e2eeProtocol';
import { ensureReactNativeWebCrypto } from '../crypto/rnWebCryptoPolyfill';
import { LOCAL_DB_NAME } from '../storage/localDb';

export interface MobileStoryItem {
  id: string;
  userId: string;
  userName: string;
  userAvatar?: string | null;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  caption?: string;
  createdAt: string;
  expiresAt: string;
}

export interface MobileContactItem {
  id: string;
  name: string;
  phone: string;
  avatar_url?: string | null;
  status?: string;
  public_key?: string | null;
  source?: 'saved' | 'recent' | 'directory';
  registered?: boolean;
}

export interface MobileRuntimeBundle {
  mode: 'native-firebase' | 'preview-offline';
  repo: LocalChatRepository;
  authService: MobileAuthService;
  chatSync: FirestoreChatSyncEngine;
  messagingService: MobileChatMessagingService;
  mediaService: ResumableMediaService;
  callSignaling: MobileCallSignalingService;
  callKit: NativeCallKitService;
  socialService: SuperAppSocialService;
  fetchIceServers: () => Promise<IceServerConfig[]>;
  fetchActiveStories: (uid: string) => Promise<MobileStoryItem[]>;
  listContactsAndDirectory: (uid: string) => Promise<MobileContactItem[]>;
  lookupUserById: (halaId: string) => Promise<MobileContactItem | null>;
  saveContact: (
    uid: string,
    input: { id?: string; name: string; phone?: string }
  ) => Promise<MobileContactItem>;
  findOrCreateDirectChat: (
    uid: string,
    selfName: string,
    contact: MobileContactItem
  ) => Promise<LocalChatRow>;
  createGroupChat: (
    uid: string,
    selfName: string,
    groupName: string,
    members: MobileContactItem[]
  ) => Promise<LocalChatRow>;
  authAdapter: MobileAuthAdapter;
  resolveChatContext: (
    uid: string,
    chatId: string,
    fallbackType?: '1-1' | 'group' | 'channel'
  ) => Promise<ChatContextInfo>;
}

export function createInMemorySqliteFallback(): SqliteStatementExecutor {
  const chats = new Map<string, Record<string, unknown>>();
  const messages = new Map<string, Record<string, unknown>>();
  const mediaTransfers = new Map<string, Record<string, unknown>>();
  const cursors = new Map<string, string>();

  return {
    async execAsync() {},
    async runAsync(sql: string, params: readonly (string | number | null)[] = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('INSERT INTO chats')) {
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
        const key = String(id);
        const prev = chats.get(key);
        const prevStreak = Number(prev?.streak_count ?? 0);
        const prevExpires = Number(prev?.streak_expires_at ?? 0);
        const nextStreak = Number(streak_count ?? 0);
        const nextExpires = Number(streak_expires_at ?? 0);
        chats.set(key, {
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
          streak_count: Math.max(prevStreak, nextStreak),
          streak_expires_at: Math.max(prevExpires, nextExpires),
          updated_at,
        });
      } else if (normalized.startsWith('UPDATE chats SET unread_count = 0')) {
        const [chatId] = params;
        const existing = chats.get(String(chatId));
        if (existing) {
          existing.unread_count = 0;
        }
      } else if (normalized.startsWith('DELETE FROM messages')) {
        const [msgId] = params;
        messages.delete(String(msgId));
      } else if (normalized.startsWith('UPDATE chats SET streak_count')) {
        const [streakCount, streakExpiresAt, chatId] = params;
        const existing = chats.get(String(chatId));
        if (existing) {
          existing.streak_count = streakCount;
          existing.streak_expires_at = streakExpiresAt;
        }
      } else if (normalized.startsWith('INSERT INTO messages')) {
        const [
          id,
          chat_id,
          sender_id,
          type,
          ciphertext,
          plaintext_cache,
          media_local_uri,
          media_remote_url,
          media_iv,
          blurhash,
          ephemeral_ttl_sec,
          viewed_at,
          created_at,
          delivery_status,
        ] = params;
        const key = String(id);
        const prior = messages.get(key);
        messages.set(key, {
          id,
          chat_id,
          sender_id,
          type,
          ciphertext,
          plaintext_cache: plaintext_cache ?? prior?.plaintext_cache ?? null,
          media_local_uri: media_local_uri ?? prior?.media_local_uri ?? null,
          media_remote_url: media_remote_url ?? prior?.media_remote_url ?? null,
          media_iv: media_iv ?? prior?.media_iv ?? null,
          blurhash: blurhash ?? prior?.blurhash ?? null,
          ephemeral_ttl_sec: ephemeral_ttl_sec ?? prior?.ephemeral_ttl_sec ?? null,
          viewed_at: prior?.viewed_at ?? viewed_at ?? null,
          created_at,
          delivery_status,
        });
      } else if (normalized.startsWith('UPDATE messages SET viewed_at')) {
        const [viewedAtMs, messageId] = params;
        const existing = messages.get(String(messageId));
        if (existing) {
          existing.viewed_at = viewedAtMs;
          existing.media_local_uri = null;
          existing.media_remote_url = null;
          existing.plaintext_cache = '[Viewed Snap]';
        }
      } else if (normalized.startsWith('INSERT INTO media_transfers')) {
        const [
          transfer_id,
          message_id,
          direction,
          local_path,
          remote_url,
          bytes_transferred,
          total_bytes,
          status,
          updated_at,
        ] = params;
        const key = String(transfer_id);
        const prior = mediaTransfers.get(key);
        mediaTransfers.set(key, {
          transfer_id,
          message_id,
          direction,
          local_path,
          remote_url: remote_url ?? prior?.remote_url ?? null,
          bytes_transferred,
          total_bytes,
          status,
          updated_at,
        });
      } else if (normalized.startsWith('INSERT INTO sync_cursors')) {
        const [key, val] = params;
        cursors.set(String(key), String(val));
      }
    },
    async getAllAsync<T>(sql: string, params: readonly (string | number | null)[] = []): Promise<T[]> {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.includes('FROM sync_cursors')) {
        const val = cursors.get(String(params[0]));
        return (val ? [{ cursor_value: val }] : []) as T[];
      }
      if (normalized.includes('FROM messages')) {
        const chatId = String(params[0]);
        const limit = Number(params[1] ?? 100);
        const rows = Array.from(messages.values())
          .filter((row) => String(row.chat_id) === chatId)
          .sort((a, b) => Number(a.created_at ?? 0) - Number(b.created_at ?? 0))
          .slice(-limit);
        return rows as T[];
      }
      if (normalized.includes('FROM media_transfers')) {
        const transferId = String(params[0]);
        const row = mediaTransfers.get(transferId);
        return (row ? [row] : []) as T[];
      }
      const list = Array.from(chats.values())
        .filter((row) => Number(row.archived ?? 0) === 0)
        .sort((a, b) => {
          const pinDiff = Number(b.pinned ?? 0) - Number(a.pinned ?? 0);
          if (pinDiff !== 0) return pinDiff;
          return Number(b.last_message_at ?? 0) - Number(a.last_message_at ?? 0);
        });
      return list as T[];
    },
  };
}

/**
 * Binds real React Native Firebase, Expo SQLite, Storage, and MMKV modules at runtime.
 * Falls back cleanly to a local preview harness only if native modules are not linked yet.
 */
export async function createMobileRuntime(): Promise<MobileRuntimeBundle> {
  // 1. Install WebCrypto (QuickCrypto -> pure-JS @noble fallback on Bridgeless)
  ensureReactNativeWebCrypto();

  // 2. Open ultra-fast SQLite + MMKV storage with boot-safe timeout
  let dbExecutor: SqliteStatementExecutor = createInMemorySqliteFallback();
  let kvStore: KeyValueStore = createInMemoryKeyValueStore();

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const SQLite = require('expo-sqlite');
    if (SQLite?.openDatabaseAsync) {
      const nativeDb = await Promise.race([
        SQLite.openDatabaseAsync(LOCAL_DB_NAME),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
      ]);
      if (nativeDb) {
        dbExecutor = nativeDb as SqliteStatementExecutor;
      }
    }
  } catch {
    // Fallback used when running outside prebuilt native binary
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { MMKV } = require('react-native-mmkv');
    if (MMKV) {
      const mmkv = new MMKV({ id: 'hala-e2ee-keystore' });
      kvStore = {
        getString: (k: string) => mmkv.getString(k) ?? null,
        setString: (k: string, v: string) => mmkv.set(k, v),
        deleteKey: (k: string) => mmkv.delete(k),
      };
    }
  } catch {
    // Fallback used when MMKV native module isn't linked yet
  }

  const repo = new LocalChatRepository(dbExecutor, kvStore);

  // 3. Bind @react-native-firebase/* modules targeting gen-lang-client-0446181078
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rnAuthMod = require('@react-native-firebase/auth').default;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rnFirestorePkg = require('@react-native-firebase/firestore');
    const rnFirestoreMod = rnFirestorePkg.default;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rnFunctionsMod = require('@react-native-firebase/functions').default;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rnStorageMod = require('@react-native-firebase/storage').default;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rnAppMod = require('@react-native-firebase/app').default;

    const appInstance = rnAppMod.app();
    const authInstance = rnAuthMod();
    // Use modular getFirestore(app, databaseId) or app.firestore(databaseId) so named DB is targeted
    const firestoreInstance =
      typeof rnFirestorePkg.getFirestore === 'function'
        ? rnFirestorePkg.getFirestore(appInstance, HALA_FIREBASE_CONFIG.firestoreDatabaseId)
        : typeof appInstance.firestore === 'function'
          ? appInstance.firestore(HALA_FIREBASE_CONFIG.firestoreDatabaseId)
          : rnFirestoreMod(appInstance);
    const functionsInstance =
      appInstance.functions(HALA_FIREBASE_CONFIG.cloudFunctionsRegion) || rnFunctionsMod();
    const storageInstance = appInstance.storage(
      `gs://${HALA_FIREBASE_CONFIG.storageBucket}`
    ) || rnStorageMod();

    const toMobileUser = (u: any) =>
      u
        ? {
            uid: String(u.uid),
            phoneNumber: u.phoneNumber ?? null,
            email: u.email ?? null,
            emailVerified: Boolean(u.emailVerified),
          }
        : null;

    const authAdapter: MobileAuthAdapter = {
      getCurrentUser: () => toMobileUser(authInstance.currentUser),
      onAuthStateChanged: (cb) => authInstance.onAuthStateChanged((u: any) => cb(toMobileUser(u))),
      signInWithPhoneNumber: async (e164Phone: string) => {
        const confirmation = await authInstance.signInWithPhoneNumber(e164Phone);
        return {
          confirm: async (code: string) => {
            const cred = await confirmation.confirm(code);
            return toMobileUser(cred?.user)!;
          },
        };
      },
      signInWithEmailAndPassword: async (email: string, password: string) => {
        const cred = await authInstance.signInWithEmailAndPassword(email, password);
        return toMobileUser(cred.user)!;
      },
      createUserWithEmailAndPassword: async (email: string, password: string) => {
        const cred = await authInstance.createUserWithEmailAndPassword(email, password);
        return toMobileUser(cred.user)!;
      },
      signOut: () => authInstance.signOut(),
    };

    const profiles: UserProfileStoreAdapter = {
      async fetchUserDoc(uid: string): Promise<MobileUserRecord | null> {
        const snap = await firestoreInstance.collection('users').doc(uid).get();
        if (!snap.exists) return null;
        return { id: snap.id, ...(snap.data() as Omit<MobileUserRecord, 'id'>) };
      },
      async publishPublicKey(uid: string, publicKeyJwk: string, fingerprint: string) {
        await firestoreInstance.collection('users').doc(uid).set({ public_key: publicKeyJwk }, { merge: true });
        await firestoreInstance
          .collection('users_public')
          .doc(uid)
          .set({ public_key: publicKeyJwk, publicKeyFingerprint: fingerprint }, { merge: true });
      },
      async updateTwoFactorStatus(uid: string, enabled: boolean) {
        await firestoreInstance
          .collection('users')
          .doc(uid)
          .set({ two_factor: { enabled } }, { merge: true });
      },
      async updateProfileName(uid: string, name: string) {
        const clean = name.trim().slice(0, 80);
        if (!clean) return;
        await firestoreInstance.collection('users').doc(uid).set({ name: clean }, { merge: true });
        await firestoreInstance.collection('users_public').doc(uid).set({ name: clean }, { merge: true });
      },
    };

    const withFnTimeout = async <T>(promise: Promise<T>, label: string, ms = 15000): Promise<T> => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      try {
        return await Promise.race([
          promise,
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error(`${label} timed out. Check your internet connection and try again.`)),
              ms
            );
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    const vault: VaultFunctionsAdapter = {
      async verifyPin(pin: string) {
        const res = await withFnTimeout<any>(
          functionsInstance.httpsCallable('verifyPin', { timeout: 15000 })({ pin }),
          'PIN verification'
        );
        return { sessionToken: String(res?.data?.sessionToken || '') };
      },
      async getKeyBackup(sessionToken: string) {
        const res = await withFnTimeout<any>(
          functionsInstance.httpsCallable('getKeyBackup', { timeout: 15000 })({ sessionToken }),
          'Key backup download'
        );
        if (!res?.data?.backup) {
          throw new Error('Encrypted key backup was not found for this account.');
        }
        return res.data.backup as EncryptedPinBackup;
      },
      async saveKeyBackup(backup: EncryptedPinBackup) {
        await withFnTimeout(
          functionsInstance.httpsCallable('saveKeyBackup', { timeout: 15000 })({ backup }),
          'Key backup save'
        );
      },
      async setPin(pin: string) {
        await withFnTimeout(
          functionsInstance.httpsCallable('setPin', { timeout: 15000 })({ pin }),
          'Security PIN setup'
        );
      },
      async setRecoveryEmail(email: string) {
        await withFnTimeout(
          functionsInstance.httpsCallable('setRecoveryEmail', { timeout: 15000 })({ email }),
          'Recovery email setup'
        );
      },
      async startPinReset() {
        const res = await withFnTimeout<any>(
          functionsInstance.httpsCallable('startPinReset', { timeout: 15000 })({}),
          'PIN reset request'
        );
        return { email: String(res?.data?.email || '') };
      },
      async resetPinWithCode(code: string, newPin: string) {
        await withFnTimeout(
          functionsInstance.httpsCallable('resetPinWithCode', { timeout: 15000 })({ code, newPin }),
          'PIN reset confirmation'
        );
      },
    };

    const fetchPeerPublicKey = async (peerUid: string): Promise<string | null> => {
      const pubSnap = await firestoreInstance.collection('users_public').doc(peerUid).get();
      if (pubSnap.exists && pubSnap.data()?.public_key) {
        return String(pubSnap.data().public_key);
      }
      const userSnap = await firestoreInstance.collection('users').doc(peerUid).get();
      return userSnap.exists && userSnap.data()?.public_key
        ? String(userSnap.data().public_key)
        : null;
    };

    const chatSource: ChatSyncSource = {
      subscribeToUserChats(uid, onSnap, onErr) {
        return firestoreInstance
          .collection('chats')
          .where('participants', 'array-contains', uid)
          .onSnapshot(
            (snap: any) => {
              const docs: RemoteChatDoc[] = [];
              snap.forEach((docSnap: any) => {
                docs.push({ id: docSnap.id, ...(docSnap.data() as Omit<RemoteChatDoc, 'id'>) });
              });
              onSnap(docs);
            },
            (err: unknown) => onErr?.(err)
          );
      },
      fetchPeerPublicKey,
    };

    const messageFirestore: MessageFirestoreAdapter = {
      subscribeToMessages(chatId, onSnap, onErr) {
        return firestoreInstance
          .collection('chats')
          .doc(chatId)
          .collection('messages')
          .orderBy('timestamp', 'asc')
          .limitToLast(150)
          .onSnapshot(
            (snap: any) => {
              const msgs: RemoteMessageDoc[] = [];
              snap.forEach((docSnap: any) => {
                msgs.push({
                  id: docSnap.id,
                  ...(docSnap.data() as FirestoreMessageWritePayload),
                });
              });
              onSnap(msgs);
            },
            (err: unknown) => onErr?.(err)
          );
      },
      async fetchOlderMessages(chatId, beforeTimestampIso, limit = 60) {
        const snap = await firestoreInstance
          .collection('chats')
          .doc(chatId)
          .collection('messages')
          .where('timestamp', '<', beforeTimestampIso)
          .orderBy('timestamp', 'desc')
          .limit(limit)
          .get();
        const list: RemoteMessageDoc[] = [];
        snap.forEach((docSnap: any) => {
          list.push({
            id: docSnap.id,
            ...(docSnap.data() as Omit<RemoteMessageDoc, 'id'>),
          });
        });
        return list.reverse();
      },
      async createMessage(chatId, messageId, payload) {
        await firestoreInstance
          .collection('chats')
          .doc(chatId)
          .collection('messages')
          .doc(messageId)
          .set(payload);
      },
      async updateChatLastMessage(chatId, lastMessage, updatedAt) {
        await firestoreInstance
          .collection('chats')
          .doc(chatId)
          .set({ lastMessage, updatedAt }, { merge: true });
      },
      async updateMessageVotes(chatId, messageId, pollVotes) {
        await firestoreInstance
          .collection('chats')
          .doc(chatId)
          .collection('messages')
          .doc(messageId)
          .update({ pollVotes });
      },
      async markChatRead(chatId, uid) {
        await firestoreInstance
          .collection('chats')
          .doc(chatId)
          .update({
            [`unreadCount.${uid}`]: 0,
            updatedAt: new Date().toISOString(),
          });
      },
      async updateMessageReactions(chatId, messageId, reactionsBy) {
        await firestoreInstance
          .collection('chats')
          .doc(chatId)
          .collection('messages')
          .doc(messageId)
          .update({ reactionsBy });
      },
      async deleteMessageForMe(chatId, messageId, deletedFor) {
        await firestoreInstance
          .collection('chats')
          .doc(chatId)
          .collection('messages')
          .doc(messageId)
          .update({ deletedFor });
      },
      async deleteMessageForEveryone(chatId, messageId, deletedAtIso) {
        await firestoreInstance
          .collection('chats')
          .doc(chatId)
          .collection('messages')
          .doc(messageId)
          .update({
            content: '',
            isDeletedForEveryone: true,
            deletedAt: deletedAtIso,
          });
      },
    };

    const storageAdapter: StorageAdapter = {
      startEncryptedMediaUpload({ storagePath, encryptedBytes, contentType }) {
        const storageRef = storageInstance.ref(storagePath);
        const task = storageRef.putString(bytesToBase64(encryptedBytes), 'base64', {
          contentType,
        });
        return {
          onProgress(cb) {
            task.on('state_changed', (snapshot: any) => {
              cb(
                Number(snapshot?.bytesTransferred ?? 0),
                Number(snapshot?.totalBytes ?? encryptedBytes.byteLength)
              );
            });
          },
          pause: () => task.pause?.(),
          resume: () => task.resume?.(),
          async waitForDownloadUrl() {
            await task;
            return String(await storageRef.getDownloadURL());
          },
        };
      },
    };

    const authService = new MobileAuthService({ auth: authAdapter, profiles, vault, repo });
    const chatSync = new FirestoreChatSyncEngine({ repo, source: chatSource });
    const messagingService = new MobileChatMessagingService({
      repo,
      firestore: messageFirestore,
    });
    const mediaService = new ResumableMediaService({
      repo,
      storage: storageAdapter,
    });

    const resolveChatContext = async (
      uid: string,
      chatId: string,
      fallbackType: '1-1' | 'group' | 'channel' = '1-1'
    ): Promise<ChatContextInfo> => {
      const cached = chatSync.getCachedChatContext(chatId, fallbackType);

      // For 1-1 chats, ALWAYS refresh the peer's latest public key from users_public so
      // rotated or restored keys never leave old/new messages stuck undecrypted.
      if (cached.type === '1-1' && cached.peerUid) {
        try {
          const freshPeerKey = await fetchPeerPublicKey(cached.peerUid);
          if (freshPeerKey) {
            return {
              ...cached,
              peerPublicKeyJwk: freshPeerKey,
            };
          }
        } catch {}
        if (cached.peerPublicKeyJwk) {
          return cached;
        }
      }

      if (cached.type === 'group' && cached.encryptedGroupKeyForMe) {
        return cached;
      }

      const docSnap = await firestoreInstance.collection('chats').doc(chatId).get();
      if (!docSnap.exists) return cached;
      const data = docSnap.data() as RemoteChatDoc;
      const chatType = data.type || fallbackType;
      if (chatType === '1-1') {
        const peerId = (data.participants || []).find((p) => p !== uid) ?? null;
        const peerDetail = peerId ? data.participantDetails?.[peerId] : undefined;
        // Prefer authoritative users_public/{peerId} over potentially stale chat.participantDetails.publicKey
        const freshKey = peerId ? await fetchPeerPublicKey(peerId) : null;
        const peerKey = freshKey || peerDetail?.publicKey || null;
        return {
          chatId,
          type: '1-1',
          peerUid: peerId,
          peerName: peerDetail?.name || data.name || data.title || null,
          peerAvatarUrl: peerDetail?.avatarUrl ?? data.avatarUrl ?? data.avatar_url ?? null,
          peerPublicKeyJwk: peerKey,
        };
      }
      if (chatType === 'group') {
        return {
          chatId,
          type: 'group',
          encryptedGroupKeyForMe: data.encryptedGroupKeys?.[uid] ?? null,
        };
      }
      return { chatId, type: 'channel' };
    };

    const callAdapter: CallSignalingAdapter = {
      async createCall(callId, docData) {
        await firestoreInstance.collection('calls').doc(callId).set(docData);
      },
      async updateCall(callId, patch) {
        await firestoreInstance.collection('calls').doc(callId).update(patch);
      },
      async fetchCallById(callId) {
        const snap = await firestoreInstance.collection('calls').doc(callId).get();
        if (!snap.exists) return null;
        return { ...(snap.data() as MobileCallRecord), id: snap.id };
      },
      subscribeToIncomingCalls(uid, onCalls, onErr) {
        return firestoreInstance
          .collection('calls')
          .where('calleeId', '==', uid)
          .where('status', 'in', ['calling', 'ringing'])
          .onSnapshot(
            (snap: any) => {
              const list: MobileCallRecord[] = [];
              snap.forEach((d: any) => {
                list.push({ ...(d.data() as MobileCallRecord), id: d.id });
              });
              onCalls(list);
            },
            (err: unknown) => onErr?.(err)
          );
      },
      subscribeToCall(callId, onCall, onErr) {
        return firestoreInstance
          .collection('calls')
          .doc(callId)
          .onSnapshot(
            (snap: any) => {
              if (!snap.exists) {
                onCall(null);
                return;
              }
              onCall({ ...(snap.data() as MobileCallRecord), id: snap.id });
            },
            (err: unknown) => onErr?.(err)
          );
      },
      async sendSignal(callId, signal) {
        await firestoreInstance
          .collection('calls')
          .doc(callId)
          .collection('signaling')
          .add(signal);
      },
      subscribeToSignals(callId, targetUid, onSignal, onErr) {
        return firestoreInstance
          .collection('calls')
          .doc(callId)
          .collection('signaling')
          .where('to', '==', targetUid)
          .onSnapshot(
            (snap: any) => {
              snap.docChanges().forEach((change: any) => {
                if (change.type === 'added') {
                  onSignal({
                    ...(change.doc.data() as CallSignalPayload),
                    id: change.doc.id,
                  });
                }
              });
            },
            (err: unknown) => onErr?.(err)
          );
      },
      async cleanupCallSignaling(callId) {
        const snap = await firestoreInstance
          .collection('calls')
          .doc(callId)
          .collection('signaling')
          .get();
        await Promise.all(snap.docs.map((d: any) => d.ref.delete()));
      },
      async fetchUserCallHistory(uid, limit = 25) {
        const cap = Math.min(40, Math.max(1, limit));
        const [outgoingSnap, incomingSnap] = await Promise.all([
          firestoreInstance
            .collection('calls')
            .where('callerId', '==', uid)
            .limit(cap)
            .get()
            .catch(() => ({ docs: [] })),
          firestoreInstance
            .collection('calls')
            .where('calleeId', '==', uid)
            .limit(cap)
            .get()
            .catch(() => ({ docs: [] })),
        ]);
        const merged = new Map<string, MobileCallRecord>();
        for (const docSnap of [...outgoingSnap.docs, ...incomingSnap.docs]) {
          merged.set(docSnap.id, { ...(docSnap.data() as MobileCallRecord), id: docSnap.id });
        }
        return Array.from(merged.values()).sort((a, b) =>
          String(b.startedAt || '').localeCompare(String(a.startedAt || ''))
        );
      },
    };

    const callSignaling = new MobileCallSignalingService(callAdapter);

    let osPlatform: 'android' | 'ios' = 'android';
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const rnMod = require('react-native');
      if (rnMod?.Platform?.OS === 'ios') osPlatform = 'ios';
    } catch {}

    let messagingInstance: MessagingModuleLike | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const rnMsgMod = require('@react-native-firebase/messaging').default;
      const inst = rnMsgMod();
      void inst?.setAutoInitEnabled?.(true)?.catch?.(() => {});
      messagingInstance = inst;
    } catch {
      messagingInstance = null;
    }

    const callKit = createNativeCallKitService({
      platform: osPlatform,
      messagingInstance,
      saveFcmToken: async (uid, token, platform) => {
        const cleanToken = token.trim();
        if (!uid || !cleanToken) return;
        try {
          await firestoreInstance
            .collection('users')
            .doc(uid)
            .collection('fcmTokens')
            .doc(cleanToken)
            .set(
              {
                token: cleanToken,
                platform,
                updatedAt: new Date().toISOString(),
              },
              { merge: true }
            );
        } catch (err) {
          console.warn('[HalaFCM] Failed to persist FCM token:', err);
          throw err;
        }
      },
    });

    const fetchIceServers = async (): Promise<IceServerConfig[]> => {
      try {
        const fnPromise = functionsInstance
          .httpsCallable('getIceServers')()
          .then((res: any) => res?.data?.iceServers as IceServerConfig[] | undefined);
        const timeoutPromise = new Promise<null>((resolve) =>
          setTimeout(() => resolve(null), 2000)
        );
        const servers = await Promise.race([fnPromise, timeoutPromise]);
        if (Array.isArray(servers) && servers.length > 0) {
          return servers;
        }
      } catch {}
      return FALLBACK_ICE_SERVERS;
    };

    const creatorProfileCache = new Map<string, { name: string; avatar: string | null }>();
    const resolveCreatorMeta = async (
      authorId: string
    ): Promise<{ name: string; avatar: string | null }> => {
      if (!authorId) return { name: 'Hala Creator', avatar: null };
      const cached = creatorProfileCache.get(authorId);
      if (cached) return cached;
      try {
        const creatorDoc = await firestoreInstance.collection('creators').doc(authorId).get();
        if (creatorDoc.exists) {
          const cd = creatorDoc.data() || {};
          const resolved = {
            name: String(cd.displayName || cd.username || '').trim() || 'Hala Creator',
            avatar: typeof cd.avatarUrl === 'string' && cd.avatarUrl ? cd.avatarUrl : null,
          };
          creatorProfileCache.set(authorId, resolved);
          return resolved;
        }
      } catch {}
      try {
        const pubDoc = await firestoreInstance.collection('users_public').doc(authorId).get();
        if (pubDoc.exists) {
          const pd = pubDoc.data() || {};
          const resolved = {
            name: String(pd.name || pd.displayName || '').trim() || 'Hala Creator',
            avatar: typeof pd.avatar === 'string' && pd.avatar ? pd.avatar : null,
          };
          creatorProfileCache.set(authorId, resolved);
          return resolved;
        }
      } catch {}
      return { name: 'Hala Creator', avatar: null };
    };

    const parseTsMs = (val: any): number => {
      if (!val) return Date.now();
      if (typeof val === 'number') return val;
      if (typeof val?.toMillis === 'function') return val.toMillis();
      if (typeof val?.seconds === 'number') return val.seconds * 1000;
      const parsed = Date.parse(String(val));
      return Number.isNaN(parsed) ? Date.now() : parsed;
    };

    const socialService = new SuperAppSocialService({
      async listReels(uid, limit) {
        const snap = await firestoreInstance
          .collection('reels')
          .orderBy('createdAt', 'desc')
          .limit(limit)
          .get();
        const items: SpotlightReelItem[] = await Promise.all(
          snap.docs.map(async (docSnap: any) => {
            const d = docSnap.data() || {};
            const authorId = String(d.authorId || '');
            const [likeDoc, creatorMeta] = await Promise.all([
              firestoreInstance
                .collection('reels')
                .doc(docSnap.id)
                .collection('likes')
                .doc(uid)
                .get()
                .catch(() => ({ exists: false })),
              resolveCreatorMeta(authorId),
            ]);
            return {
              id: docSnap.id,
              authorId,
              authorName: creatorMeta.name,
              authorAvatar: creatorMeta.avatar,
              videoUrl: String(d.videoUrl || ''),
              thumbnailUrl: String(d.thumbnailUrl || ''),
              caption: String(d.caption || ''),
              likesCount: Number(d.likesCount ?? 0),
              commentsCount: Number(d.commentsCount ?? 0),
              likedByMe: Boolean(likeDoc.exists),
              createdAtMs: parseTsMs(d.createdAt),
            };
          })
        );
        return items;
      },
      async toggleReelLike(reelId, uid, currentlyLiked, currentLikesCount) {
        const reelRef = firestoreInstance.collection('reels').doc(reelId);
        const likeRef = reelRef.collection('likes').doc(uid);
        const reelSnap = await reelRef.get().catch(() => null);
        const liveCount = Number(reelSnap?.data?.()?.likesCount ?? currentLikesCount);
        const batch = firestoreInstance.batch();
        const nextCount = currentlyLiked
          ? Math.max(0, liveCount - 1)
          : liveCount + 1;
        if (currentlyLiked) {
          batch.delete(likeRef);
        } else {
          batch.set(likeRef, { userId: uid, createdAt: rnFirestoreMod.FieldValue.serverTimestamp() });
        }
        batch.update(reelRef, { likesCount: nextCount });
        await batch.commit();
        return nextCount;
      },
      async listReelComments(reelId, limit) {
        const snap = await firestoreInstance
          .collection('reels')
          .doc(reelId)
          .collection('comments')
          .orderBy('createdAt', 'desc')
          .limit(limit)
          .get();
        return snap.docs.map((docSnap: any) => {
          const d = docSnap.data() || {};
          return {
            id: docSnap.id,
            authorId: String(d.authorId || ''),
            authorName: String(d.authorName || 'Hala User'),
            text: String(d.text || ''),
            createdAtMs: parseTsMs(d.createdAt),
          };
        });
      },
      async addReelComment({ reelId, authorId, authorName, text }) {
        const reelRef = firestoreInstance.collection('reels').doc(reelId);
        const reelSnap = await reelRef.get();
        const liveCount = Number(reelSnap.data()?.commentsCount ?? 0);
        const nextCount = liveCount + 1;
        const commentId = `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const commentRef = reelRef.collection('comments').doc(commentId);
        const batch = firestoreInstance.batch();
        batch.set(commentRef, {
          authorId,
          authorName,
          text,
          createdAt: rnFirestoreMod.FieldValue.serverTimestamp(),
        });
        batch.update(reelRef, { commentsCount: nextCount });
        await batch.commit();
        return {
          comment: {
            id: commentId,
            authorId,
            authorName,
            text,
            createdAtMs: Date.now(),
          },
          commentsCount: nextCount,
        };
      },
      async deleteReelComment({ reelId, commentId }) {
        const reelRef = firestoreInstance.collection('reels').doc(reelId);
        const reelSnap = await reelRef.get();
        const liveCount = Number(reelSnap.data()?.commentsCount ?? 1);
        const nextCount = Math.max(0, liveCount - 1);
        const commentRef = reelRef.collection('comments').doc(commentId);
        const batch = firestoreInstance.batch();
        batch.delete(commentRef);
        batch.update(reelRef, { commentsCount: nextCount });
        await batch.commit();
        return nextCount;
      },
      async publishReel({ authorId, authorName, localVideoUri, caption, onProgress }) {
        const reelId = `reel_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const storagePath = `reels/${authorId}/${reelId}.mp4`;
        const ref = storageInstance.ref(storagePath);
        const uploadPath = localVideoUri.startsWith('file://')
          ? localVideoUri.replace(/^file:\/\//, '')
          : localVideoUri;
        const task = ref.putFile(uploadPath, { contentType: 'video/mp4' });
        if (onProgress && typeof task.on === 'function') {
          task.on('state_changed', (snap: any) => {
            const total = Number(snap?.totalBytes ?? 0);
            const transferred = Number(snap?.bytesTransferred ?? 0);
            if (total > 0) {
              onProgress(Math.min(98, Math.round((transferred / total) * 100)));
            }
          });
        }
        await task;
        const videoUrl = String(await ref.getDownloadURL());
        onProgress?.(100);
        await firestoreInstance.collection('reels').doc(reelId).set({
          authorId,
          videoUrl,
          thumbnailUrl: '',
          caption,
          likesCount: 0,
          commentsCount: 0,
          createdAt: rnFirestoreMod.FieldValue.serverTimestamp(),
        });
        return {
          id: reelId,
          authorId,
          authorName: authorName || 'Hala Creator',
          authorAvatar: null,
          videoUrl,
          thumbnailUrl: '',
          caption,
          likesCount: 0,
          commentsCount: 0,
          likedByMe: false,
          createdAtMs: Date.now(),
        };
      },
      async deleteReel(reelId) {
        await firestoreInstance.collection('reels').doc(reelId).delete();
      },
      async listPublicCommunities(limit) {
        const snap = await firestoreInstance
          .collection('groups')
          .where('isPublic', '==', true)
          .limit(limit)
          .get();
        return snap.docs.map((docSnap: any) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            name: String(d.name || 'Community'),
            description: String(d.description || ''),
            coverUrl: String(d.coverUrl || ''),
            isPublic: Boolean(d.isPublic),
            memberCount: Number(d.memberCount ?? 0),
            location: d.location ?? null,
          } satisfies CommunityGroupItem;
        });
      },
      async listPublicCommunityPosts(limit) {
        const snap = await firestoreInstance
          .collection('communityPosts')
          .where('groupId', '==', '')
          .orderBy('createdAt', 'desc')
          .limit(limit)
          .get();
        return snap.docs.map((docSnap: any) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            authorId: String(d.authorId || ''),
            authorName: String(d.authorName || 'Member'),
            groupId: String(d.groupId || ''),
            groupName: String(d.groupName || ''),
            postType: d.postType === 'event' ? 'event' : 'post',
            eventDate: d.eventDate ?? null,
            going: Array.isArray(d.going) ? d.going : [],
            text: String(d.text || ''),
            imageUrl: String(d.imageUrl || ''),
            likesCount: Number(d.likesCount ?? 0),
            commentsCount: Number(d.commentsCount ?? 0),
            location: d.location ?? null,
          } satisfies CommunityPostItem;
        });
      },
      async toggleEventRsvp(postId, uid, currentGoing) {
        const hasUid = currentGoing.includes(uid);
        const nextGoing = hasUid
          ? currentGoing.filter((id) => id !== uid)
          : [...currentGoing, uid];
        await firestoreInstance.collection('communityPosts').doc(postId).update({ going: nextGoing });
        return nextGoing;
      },
      async listPublicChannels(uid, limit) {
        const snap = await firestoreInstance
          .collection('channels')
          .where('is_public', '==', true)
          .limit(limit)
          .get();
        const list: PublicChannelItem[] = [];
        for (const docSnap of snap.docs) {
          const d = docSnap.data();
          const subDoc = await firestoreInstance
            .collection('channels')
            .doc(docSnap.id)
            .collection('subscribers')
            .doc(uid)
            .get();
          list.push({
            id: docSnap.id,
            name: String(d.name || 'Channel'),
            description: String(d.description || ''),
            subscriberCount: Number(d.subscriber_count ?? 0),
            subscribedByMe: Boolean(subDoc.exists),
          });
        }
        return list;
      },
      async subscribeToChannel(channelId, uid, userName) {
        await firestoreInstance
          .collection('channels')
          .doc(channelId)
          .collection('subscribers')
          .doc(uid)
          .set({
            channel_id: channelId,
            user_id: uid,
            name: userName,
            avatar_url: null,
            joined_at: new Date().toISOString().slice(0, 40),
          });
      },
    });

    const fetchActiveStories = async (uid: string): Promise<MobileStoryItem[]> => {
      try {
        const nowIso = new Date().toISOString();
        const [mineSnap, sharedSnap] = await Promise.all([
          firestoreInstance
            .collection('stories')
            .where('schemaVersion', '==', 2)
            .where('userId', '==', uid)
            .limit(10)
            .get()
            .catch(() => ({ docs: [] })),
          firestoreInstance
            .collection('stories')
            .where('schemaVersion', '==', 2)
            .where('visibleTo', 'array-contains', uid)
            .limit(30)
            .get()
            .catch(() => ({ docs: [] })),
        ]);
        const byId = new Map<string, MobileStoryItem>();
        for (const docSnap of [...mineSnap.docs, ...sharedSnap.docs]) {
          const d = docSnap.data();
          const exp = String(d?.expiresAt || '');
          if (exp && exp < nowIso) continue;
          byId.set(docSnap.id, {
            id: docSnap.id,
            userId: String(d?.userId || ''),
            userName: String(d?.userName || 'Hala User'),
            userAvatar: d?.userAvatar ?? null,
            mediaUrl: String(d?.mediaUrl || ''),
            mediaType: d?.mediaType === 'video' ? 'video' : 'image',
            caption: d?.textOverlay?.text ? String(d.textOverlay.text) : undefined,
            createdAt: String(d?.createdAt || ''),
            expiresAt: exp,
          });
        }
        return Array.from(byId.values()).sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt)
        );
      } catch {
        return [];
      }
    };

    const lookupUserById = async (halaId: string): Promise<MobileContactItem | null> => {
      const cleanId = halaId.trim();
      if (!cleanId) return null;
      try {
        const snap = await firestoreInstance.collection('users_public').doc(cleanId).get();
        if (!snap.exists) return null;
        const d = snap.data() || {};
        return {
          id: snap.id,
          name: String(d.name || 'Hala User'),
          phone: '',
          avatar_url: typeof d.avatar_url === 'string' && d.avatar_url ? d.avatar_url : null,
          status: String(d.status || "Hey there, I'm using Hala"),
          public_key: typeof d.public_key === 'string' && d.public_key ? d.public_key : null,
          source: 'directory',
          registered: true,
        };
      } catch {
        return null;
      }
    };

    const listContactsAndDirectory = async (uid: string): Promise<MobileContactItem[]> => {
      const byId = new Map<string, MobileContactItem>();

      try {
        const savedSnap = await firestoreInstance
          .collection('users')
          .doc(uid)
          .collection('contacts')
          .limit(100)
          .get();
        savedSnap.forEach((docSnap: any) => {
          if (docSnap.id === uid) return;
          const d = docSnap.data() || {};
          byId.set(docSnap.id, {
            id: docSnap.id,
            name: String(d.name || d.phone || 'Contact'),
            phone: String(d.phone || ''),
            avatar_url: d.avatar_url ?? null,
            status: String(d.status || "Hey there, I'm using Hala"),
            public_key: null,
            source: 'saved',
            registered: !docSnap.id.startsWith('contact_'),
          });
        });
      } catch {}

      try {
        const chatsSnap = await firestoreInstance
          .collection('chats')
          .where('participants', 'array-contains', uid)
          .limit(60)
          .get();
        chatsSnap.forEach((docSnap: any) => {
          const d = docSnap.data() || {};
          if ((d.type || '1-1') !== '1-1' || !Array.isArray(d.participants)) return;
          const peerId = d.participants.find((p: string) => p !== uid);
          if (!peerId) return;
          const info = d.participantDetails?.[peerId] || {};
          const existing = byId.get(peerId);
          byId.set(peerId, {
            id: peerId,
            name: existing?.name || String(info.name || d.name || d.title || 'Hala User'),
            phone: existing?.phone || String(info.phone || ''),
            avatar_url: existing?.avatar_url ?? info.avatarUrl ?? info.avatar_url ?? null,
            status: existing?.status || "Hey there, I'm using Hala",
            public_key: existing?.public_key ?? (info.publicKey ? String(info.publicKey) : null),
            source: existing ? 'saved' : 'recent',
            registered: true,
          });
        });
      } catch {}

      try {
        const dirSnap = await firestoreInstance.collection('users_public').limit(50).get();
        dirSnap.forEach((docSnap: any) => {
          if (docSnap.id === uid) return;
          const d = docSnap.data() || {};
          const existing = byId.get(docSnap.id);
          byId.set(docSnap.id, {
            id: docSnap.id,
            name: existing?.name || String(d.name || 'Hala User'),
            phone: existing?.phone || '',
            avatar_url: existing?.avatar_url ?? (typeof d.avatar_url === 'string' ? d.avatar_url : null),
            status: existing?.status || String(d.status || "Hey there, I'm using Hala"),
            public_key:
              (typeof d.public_key === 'string' && d.public_key ? d.public_key : null) ??
              existing?.public_key ??
              null,
            source: existing?.source || 'directory',
            registered: true,
          });
        });
      } catch {}

      return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
    };

    const saveContact = async (
      uid: string,
      input: { id?: string; name: string; phone?: string }
    ): Promise<MobileContactItem> => {
      const cleanName = input.name.trim().slice(0, 100);
      const cleanPhone = (input.phone || '').trim().slice(0, 25);
      const rawId = (input.id || '').trim();
      if (!cleanName) {
        throw new Error('Please enter a contact name.');
      }

      let resolvedUser: MobileContactItem | null = null;
      if (rawId) {
        resolvedUser = await lookupUserById(rawId);
      }

      const normalizedDigits = cleanPhone.replace(/\D/g, '');
      const contactDocId =
        resolvedUser?.id ||
        rawId ||
        (normalizedDigits ? `contact_${normalizedDigits}` : `contact_${Date.now()}`);
      const nowIso = new Date().toISOString().slice(0, 40);

      await firestoreInstance
        .collection('users')
        .doc(uid)
        .collection('contacts')
        .doc(contactDocId)
        .set(
          {
            id: contactDocId,
            name: cleanName,
            phone: cleanPhone,
            avatar_url: resolvedUser?.avatar_url ?? null,
            status: resolvedUser?.status || "Hey there, I'm using Hala",
            added_at: nowIso,
            updated_at: nowIso,
          },
          { merge: true }
        );

      return {
        id: contactDocId,
        name: cleanName,
        phone: cleanPhone,
        avatar_url: resolvedUser?.avatar_url ?? null,
        status: resolvedUser?.status || "Hey there, I'm using Hala",
        public_key: resolvedUser?.public_key ?? null,
        source: 'saved',
        registered: Boolean(resolvedUser) || !contactDocId.startsWith('contact_'),
      };
    };

    const findOrCreateDirectChat = async (
      uid: string,
      selfName: string,
      contact: MobileContactItem
    ): Promise<LocalChatRow> => {
      const nowMs = Date.now();
      const existingSnap = await firestoreInstance
        .collection('chats')
        .where('participants', 'array-contains', uid)
        .get()
        .catch(() => ({ docs: [] as any[] }));

      for (const docSnap of existingSnap.docs) {
        const d = docSnap.data() || {};
        if (
          (d.type || '1-1') === '1-1' &&
          Array.isArray(d.participants) &&
          d.participants.includes(contact.id)
        ) {
          const row: LocalChatRow = {
            id: docSnap.id,
            type: '1-1',
            title: d.participantDetails?.[contact.id]?.name || contact.name || 'Hala User',
            avatar_url:
              d.participantDetails?.[contact.id]?.avatarUrl ?? contact.avatar_url ?? null,
            last_message_id: d.lastMessage?.id ?? null,
            last_message_preview: null,
            last_message_at: Date.parse(String(d.updatedAt || '')) || nowMs,
            unread_count: Number(d.unreadCount?.[uid] ?? 0),
            pinned: 0,
            archived: 0,
            streak_count: Number(d.streakCount ?? 0),
            streak_expires_at: Number(d.streakExpiresAt ?? 0),
            updated_at: nowMs,
          };
          await repo.upsertChats([row]);
          return row;
        }
      }

      const nowIso = new Date().toISOString().slice(0, 40);
      const chatRef = firestoreInstance.collection('chats').doc();
      const myProfile = await profiles.fetchUserDoc(uid).catch(() => null);
      const peerKey = contact.public_key || (await fetchPeerPublicKey(contact.id).catch(() => null));

      await chatRef.set({
        type: '1-1',
        participants: [uid, contact.id],
        participantDetails: {
          [uid]: {
            name: (myProfile?.name || selfName || 'Hala User').slice(0, 80),
            avatarUrl: myProfile?.avatar_url ?? null,
            phone: myProfile?.phone ?? '',
          },
          [contact.id]: {
            name: (contact.name || 'Hala User').slice(0, 80),
            avatarUrl: contact.avatar_url ?? null,
            phone: contact.phone || '',
            ...(peerKey ? { publicKey: peerKey } : {}),
          },
        },
        unreadCount: { [uid]: 0, [contact.id]: 0 },
        typing: { [uid]: false, [contact.id]: false },
        recording: { [uid]: false, [contact.id]: false },
        disappearingMessagesDuration: 0,
        lastMessage: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      const newRow: LocalChatRow = {
        id: chatRef.id,
        type: '1-1',
        title: contact.name || 'Hala User',
        avatar_url: contact.avatar_url ?? null,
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
      await repo.upsertChats([newRow]);
      return newRow;
    };

    const createGroupChat = async (
      uid: string,
      selfName: string,
      groupName: string,
      members: MobileContactItem[]
    ): Promise<LocalChatRow> => {
      const cleanName = groupName.trim().slice(0, 100);
      if (!cleanName) {
        throw new Error('Please enter a group name.');
      }
      const uniqueMembers = Array.from(
        new Map(members.filter((m) => m.id !== uid).map((m) => [m.id, m])).values()
      );
      if (uniqueMembers.length === 0) {
        throw new Error('Please select at least 1 member.');
      }

      const nowMs = Date.now();
      const nowIso = new Date().toISOString().slice(0, 40);
      const participantIds = [uid, ...uniqueMembers.map((m) => m.id)];
      const myProfile = await profiles.fetchUserDoc(uid).catch(() => null);

      const participantDetails: Record<string, Record<string, unknown>> = {
        [uid]: {
          name: (myProfile?.name || selfName || 'Hala User').slice(0, 80),
          avatarUrl: myProfile?.avatar_url ?? null,
          phone: myProfile?.phone ?? '',
          role: 'admin',
        },
      };
      const unreadCount: Record<string, number> = { [uid]: 0 };
      const typing: Record<string, boolean> = { [uid]: false };
      const recording: Record<string, boolean> = { [uid]: false };

      for (const m of uniqueMembers) {
        participantDetails[m.id] = {
          name: (m.name || 'Member').slice(0, 80),
          avatarUrl: m.avatar_url ?? null,
          phone: m.phone || '',
          role: 'member',
        };
        unreadCount[m.id] = 0;
        typing[m.id] = false;
        recording[m.id] = false;
      }

      const encryptedGroupKeys: Record<string, EncryptedGroupKeyPackage> = {};
      try {
        const localKeys = await repo.loadIdentityKeys(uid);
        if (localKeys?.privateKeyJwk && localKeys?.publicKeyJwk) {
          const { rawBase64 } = await generateGroupAesKey();
          encryptedGroupKeys[uid] = await wrapGroupKeyForMember(
            localKeys.privateKeyJwk,
            localKeys.publicKeyJwk,
            localKeys.publicKeyJwk,
            rawBase64
          );
          for (const m of uniqueMembers) {
            const memberPub = m.public_key || (await fetchPeerPublicKey(m.id).catch(() => null));
            if (memberPub) {
              encryptedGroupKeys[m.id] = await wrapGroupKeyForMember(
                localKeys.privateKeyJwk,
                localKeys.publicKeyJwk,
                memberPub,
                rawBase64
              );
            }
          }
        }
      } catch {}

      const chatRef = firestoreInstance.collection('chats').doc();
      await chatRef.set({
        type: 'group',
        name: cleanName,
        title: cleanName,
        avatarUrl: null,
        createdBy: uid,
        adminIds: [uid],
        participants: participantIds,
        participantDetails,
        unreadCount,
        typing,
        recording,
        encryptedGroupKeys,
        isPublic: false,
        allowMemberPosts: true,
        disappearingMessagesDuration: 0,
        lastMessage: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      const groupRow: LocalChatRow = {
        id: chatRef.id,
        type: 'group',
        title: cleanName,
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
      await repo.upsertChats([groupRow]);
      return groupRow;
    };

    return {
      mode: 'native-firebase',
      repo,
      authService,
      chatSync,
      messagingService,
      mediaService,
      callSignaling,
      callKit,
      socialService,
      fetchIceServers,
      fetchActiveStories,
      listContactsAndDirectory,
      lookupUserById,
      saveContact,
      findOrCreateDirectChat,
      createGroupChat,
      authAdapter,
      resolveChatContext,
    };
  } catch {
    // Offline / UI shell mode when native Firebase binary is not yet built
    const offlineMessages = new Map<string, RemoteMessageDoc[]>();
    const offlineCalls = new Map<string, MobileCallRecord>();
    const offlineSignals = new Map<string, CallSignalPayload[]>();

    const offlineAuthAdapter: MobileAuthAdapter = {
      getCurrentUser: () => null,
      onAuthStateChanged: () => () => {},
      signInWithPhoneNumber: async () => {
        throw new Error('Unable to send verification code right now. Please check your connection.');
      },
      signInWithEmailAndPassword: async () => {
        throw new Error('Unable to sign in right now. Please check your connection.');
      },
      createUserWithEmailAndPassword: async () => {
        throw new Error('Unable to create account right now. Please check your connection.');
      },
      signOut: async () => {},
    };

    const authService = new MobileAuthService({
      auth: offlineAuthAdapter,
      profiles: {
        fetchUserDoc: async () => null,
        publishPublicKey: async () => {},
        updateTwoFactorStatus: async () => {},
      },
      vault: {
        verifyPin: async () => {
          throw new Error('Service temporarily unavailable. Please try again.');
        },
        getKeyBackup: async () => {
          throw new Error('Service temporarily unavailable. Please try again.');
        },
        saveKeyBackup: async () => {},
        setPin: async () => {},
        setRecoveryEmail: async () => {},
      },
      repo,
    });

    const chatSync = new FirestoreChatSyncEngine({
      repo,
      source: {
        subscribeToUserChats: () => () => {},
        fetchPeerPublicKey: async () => null,
      },
    });

    const messagingService = new MobileChatMessagingService({
      repo,
      firestore: {
        subscribeToMessages(chatId, onSnap) {
          onSnap(offlineMessages.get(chatId) ?? []);
          return () => {};
        },
        async createMessage(chatId, messageId, payload) {
          const list = offlineMessages.get(chatId) ?? [];
          list.push({ id: messageId, ...payload });
          offlineMessages.set(chatId, list);
        },
        async updateChatLastMessage() {},
      },
    });

    const mediaService = new ResumableMediaService({
      repo,
      storage: {
        startEncryptedMediaUpload({ storagePath, encryptedBytes }) {
          let progressCb: ((bytesTransferred: number, totalBytes: number) => void) | null = null;
          return {
            onProgress(cb) {
              progressCb = cb;
            },
            async waitForDownloadUrl() {
              progressCb?.(encryptedBytes.byteLength, encryptedBytes.byteLength);
              return `offline-preview://${storagePath}`;
            },
          };
        },
      },
    });

    const callSignaling = new MobileCallSignalingService({
      async createCall(callId, docData) {
        offlineCalls.set(callId, docData);
      },
      async updateCall(callId, patch) {
        const existing = offlineCalls.get(callId);
        if (existing) offlineCalls.set(callId, { ...existing, ...patch });
      },
      async fetchCallById(callId) {
        return offlineCalls.get(callId) ?? null;
      },
      subscribeToIncomingCalls: () => () => {},
      subscribeToCall(callId, onCall) {
        onCall(offlineCalls.get(callId) ?? null);
        return () => {};
      },
      async sendSignal(callId, signal) {
        const list = offlineSignals.get(callId) ?? [];
        list.push({ ...signal, id: `sig_${list.length + 1}` });
        offlineSignals.set(callId, list);
      },
      subscribeToSignals: () => () => {},
      async cleanupCallSignaling(callId) {
        offlineSignals.delete(callId);
      },
      async fetchUserCallHistory() {
        return Array.from(offlineCalls.values());
      },
    });

    const callKit = createNativeCallKitService({
      platform: 'android',
      saveFcmToken: async () => {},
    });

    const socialService = new SuperAppSocialService({
      listReels: async () => [],
      toggleReelLike: async (_id, _uid, liked, count) =>
        liked ? Math.max(0, count - 1) : count + 1,
      listReelComments: async () => [],
      addReelComment: async ({ authorId, authorName, text }) => ({
        comment: {
          id: `cmt_${Date.now()}`,
          authorId,
          authorName,
          text,
          createdAtMs: Date.now(),
        },
        commentsCount: 1,
      }),
      deleteReelComment: async () => 0,
      publishReel: async ({ authorId, authorName, localVideoUri, caption }) => ({
        id: `reel_${Date.now()}`,
        authorId,
        authorName,
        authorAvatar: null,
        videoUrl: localVideoUri,
        thumbnailUrl: '',
        caption,
        likesCount: 0,
        commentsCount: 0,
        likedByMe: false,
        createdAtMs: Date.now(),
      }),
      deleteReel: async () => {},
      listPublicCommunities: async () => [],
      listPublicCommunityPosts: async () => [],
      toggleEventRsvp: async (_id, uid, going) =>
        going.includes(uid) ? going.filter((x) => x !== uid) : [...going, uid],
      listPublicChannels: async () => [],
      subscribeToChannel: async () => {},
    });

    const offlineContacts: MobileContactItem[] = [
      { id: 'preview_hana', name: 'Hana', phone: '+966501112233', status: 'Available', source: 'saved', registered: true },
      { id: 'preview_kasim', name: 'Kasim', phone: '+966502223344', status: 'In Riyadh', source: 'saved', registered: true },
    ];

    return {
      mode: 'preview-offline',
      repo,
      authService,
      chatSync,
      messagingService,
      mediaService,
      callSignaling,
      callKit,
      socialService,
      fetchIceServers: async () => FALLBACK_ICE_SERVERS,
      fetchActiveStories: async () => [],
      listContactsAndDirectory: async () => [...offlineContacts],
      lookupUserById: async (halaId) =>
        offlineContacts.find((c) => c.id === halaId.trim()) || null,
      saveContact: async (_uid, input) => {
        const created: MobileContactItem = {
          id: input.id?.trim() || `contact_${Date.now()}`,
          name: input.name.trim(),
          phone: (input.phone || '').trim(),
          status: "Hey there, I'm using Hala",
          source: 'saved',
          registered: false,
        };
        offlineContacts.push(created);
        return created;
      },
      findOrCreateDirectChat: async (_uid, _selfName, contact) => {
        const nowMs = Date.now();
        const row: LocalChatRow = {
          id: `direct_${contact.id}`,
          type: '1-1',
          title: contact.name,
          avatar_url: contact.avatar_url ?? null,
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
        await repo.upsertChats([row]);
        return row;
      },
      createGroupChat: async (_uid, _selfName, groupName) => {
        const nowMs = Date.now();
        const row: LocalChatRow = {
          id: `group_${nowMs}`,
          type: 'group',
          title: groupName.trim(),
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
        await repo.upsertChats([row]);
        return row;
      },
      authAdapter: offlineAuthAdapter,
      resolveChatContext: async (_uid, chatId, fallbackType = '1-1') => ({
        chatId,
        type: fallbackType,
      }),
    };
  }
}

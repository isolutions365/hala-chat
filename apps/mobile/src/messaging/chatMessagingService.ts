import {
  base64ToBytes,
  bytesToBase64,
  decryptE2eeTextV1,
  derive1on1AesKey,
  encryptE2eeTextV1,
  resolveCryptoProvider,
  toArrayBuffer,
  unwrapGroupKey,
  type EncryptedGroupKeyPackage,
  type WebCryptoLike,
} from '../crypto/e2eeProtocol';
import type { LocalChatRepository, LocalMessageRow } from '../storage/sqliteRepo';
import {
  computeDailyStreakFromMessages,
  decodeSnapCaptionEnvelope,
  encodeSnapCaptionEnvelope,
  type SnapFilterId,
} from './snapEnvelope';

export type FirestoreAllowedMessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'voice'
  | 'sticker'
  | 'poll'
  | 'file'
  | 'location';

export interface PollOptionPayload {
  id: string;
  text: string;
  votes: string[];
}

export interface PollDataPayload {
  question: string;
  options: PollOptionPayload[];
  allowMultiple: boolean;
  totalVotes: number;
}

export interface FirestoreMessageWritePayload {
  senderId: string;
  senderName: string;
  content: string;
  type: FirestoreAllowedMessageType;
  status: 'sent' | 'delivered' | 'read';
  timestamp: string;
  caption?: string;
  duration?: number;
  mediaIv?: string;
  expiresAt?: string;
  pollData?: PollDataPayload;
  pollVotes?: Record<string, string[]>;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  stickerUrl?: string;
}

export interface RemoteMessageDoc extends FirestoreMessageWritePayload {
  id: string;
  isDeletedForEveryone?: boolean;
  deletedFor?: string[];
  reactionsBy?: Record<string, string>;
  reactions?: Record<string, string[]>;
  readBy?: string[];
  deliveredTo?: string[];
}

export interface ChatContextInfo {
  chatId: string;
  type: '1-1' | 'group' | 'channel';
  peerUid?: string | null;
  peerName?: string | null;
  peerAvatarUrl?: string | null;
  peerPublicKeyJwk?: string | null;
  encryptedGroupKeyForMe?: EncryptedGroupKeyPackage | null;
}

export interface DecodedRichPayload {
  kind: 'deleted' | 'media' | 'snap';
  caption?: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  duration?: number;
  stickerUrl?: string;
  filter?: SnapFilterId;
  viewOnce?: boolean;
  ttlSec?: number;
  reactionsBy?: Record<string, string>;
}

export interface MessageFirestoreAdapter {
  subscribeToMessages(
    chatId: string,
    onSnapshot: (messages: RemoteMessageDoc[]) => void,
    onError?: (err: unknown) => void
  ): () => void;
  fetchOlderMessages?(
    chatId: string,
    beforeTimestampIso: string,
    limit?: number
  ): Promise<RemoteMessageDoc[]>;
  createMessage(
    chatId: string,
    messageId: string,
    payload: FirestoreMessageWritePayload
  ): Promise<void>;
  updateChatLastMessage(
    chatId: string,
    lastMessage: {
      id: string;
      senderId: string;
      senderName: string;
      type: FirestoreAllowedMessageType;
      content: string;
      timestamp: string;
      status: 'sent';
    },
    updatedAt: string
  ): Promise<void>;
  updateMessageVotes?(
    chatId: string,
    messageId: string,
    pollVotes: Record<string, string[]>
  ): Promise<void>;
  markChatRead?(chatId: string, uid: string): Promise<void>;
  updateMessageReactions?(
    chatId: string,
    messageId: string,
    reactionsBy: Record<string, string>
  ): Promise<void>;
  deleteMessageForMe?(
    chatId: string,
    messageId: string,
    deletedFor: string[]
  ): Promise<void>;
  deleteMessageForEveryone?(chatId: string, messageId: string, deletedAtIso: string): Promise<void>;
}

const MSG_DECRYPT_BATCH_SIZE = 15;
const MAX_MEDIA_CACHE_ENTRIES = 40;
const FAILED_CACHE_SENTINELS = new Set([
  '🔒 Encrypted message',
  '📍 Encrypted location',
  '🔒 رسالة مشفرة',
]);

export function parseRemoteTimestampMs(ts: unknown): number {
  if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
    return ts;
  }
  if (typeof ts === 'string' && ts.trim()) {
    const parsed = Date.parse(ts);
    if (!Number.isNaN(parsed)) return parsed;
  }
  if (ts && typeof ts === 'object') {
    const maybe = ts as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof maybe.toMillis === 'function') {
      const ms = maybe.toMillis();
      if (Number.isFinite(ms)) return ms;
    }
    const secs = typeof maybe.seconds === 'number' ? maybe.seconds : maybe._seconds;
    if (typeof secs === 'number' && Number.isFinite(secs)) {
      return secs * 1000;
    }
  }
  return Date.now();
}

function needsReDecryption(cached: string | null | undefined, ciphertext: string): boolean {
  if (!cached) return true;
  if (cached.startsWith('e2ee:v1:')) return true;
  if (FAILED_CACHE_SENTINELS.has(cached) && ciphertext.startsWith('e2ee:v1:')) return true;
  return false;
}

function detectMimeFromMagicBytes(bytes: Uint8Array, fallback = 'image/jpeg'): string {
  if (bytes.byteLength >= 12) {
    // JPEG: FF D8
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
    // PNG: 89 50 4E 47
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return 'image/png';
    }
    // GIF: 47 49 46 38
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
      return 'image/gif';
    }
    // WEBP: RIFF....WEBP
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return 'image/webp';
    }
    // MP4 / M4A: ....ftyp
    if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
      return fallback.startsWith('audio/') ? fallback : 'video/mp4';
    }
    // OGG: OggS
    if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
      return 'audio/ogg';
    }
    // WebM: 1A 45 DF A3
    if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
      return fallback.startsWith('audio/') ? 'audio/webm' : 'video/webm';
    }
  }
  return fallback;
}

export function tryParseRichPayload(plaintextCache: string | null | undefined): DecodedRichPayload | null {
  if (!plaintextCache || !plaintextCache.startsWith('{"kind":')) return null;
  try {
    const obj = JSON.parse(plaintextCache) as DecodedRichPayload;
    if (obj && (obj.kind === 'deleted' || obj.kind === 'media' || obj.kind === 'snap')) {
      return obj;
    }
  } catch {}
  return null;
}

export class MobileChatMessagingService {
  private readonly repo: LocalChatRepository;
  private readonly firestore: MessageFirestoreAdapter;
  private readonly cryptoProvider?: WebCryptoLike;
  private readonly chatKeyCache = new Map<string, CryptoKey>();
  private readonly mediaDataUriCache = new Map<string, string>();
  private activeUnsub: (() => void) | null = null;
  private generation = 0;

  constructor(deps: {
    repo: LocalChatRepository;
    firestore: MessageFirestoreAdapter;
    cryptoProvider?: WebCryptoLike;
  }) {
    this.repo = deps.repo;
    this.firestore = deps.firestore;
    this.cryptoProvider = deps.cryptoProvider;
  }

  invalidateChatKey(chatId: string, uid?: string): void {
    if (uid) {
      for (const k of Array.from(this.chatKeyCache.keys())) {
        if (k.startsWith(`${chatId}_${uid}`)) {
          this.chatKeyCache.delete(k);
        }
      }
      return;
    }
    for (const k of Array.from(this.chatKeyCache.keys())) {
      if (k.startsWith(`${chatId}_`)) {
        this.chatKeyCache.delete(k);
      }
    }
  }

  clearKeyCache(): void {
    this.chatKeyCache.clear();
  }

  async resolveChatAesKey(uid: string, ctx: ChatContextInfo): Promise<CryptoKey | null> {
    const keyFingerprint =
      ctx.type === '1-1'
        ? (ctx.peerPublicKeyJwk || '').slice(0, 32)
        : (ctx.encryptedGroupKeyForMe?.iv || '').slice(0, 24);
    const cacheKey = `${ctx.chatId}_${uid}_${keyFingerprint}`;
    const existing = this.chatKeyCache.get(cacheKey);
    if (existing) return existing;

    const localKeys = await this.repo.loadIdentityKeys(uid);
    if (!localKeys) return null;

    let aesKey: CryptoKey | null = null;
    try {
      if (ctx.type === '1-1' && ctx.peerPublicKeyJwk) {
        aesKey = await derive1on1AesKey(
          localKeys.privateKeyJwk,
          ctx.peerPublicKeyJwk,
          this.cryptoProvider
        );
      } else if (ctx.type === 'group' && ctx.encryptedGroupKeyForMe) {
        aesKey = await unwrapGroupKey(
          localKeys.privateKeyJwk,
          ctx.encryptedGroupKeyForMe,
          this.cryptoProvider
        );
      }
    } catch {
      aesKey = null;
    }

    if (aesKey) {
      this.chatKeyCache.set(cacheKey, aesKey);
    }
    return aesKey;
  }

  /**
   * Downloads and AES-GCM decrypts an encrypted media URL (photo / Hala Glimpse / voice)
   * into an in-memory data URI ready for React Native <Image> or <Video>.
   */
  async decryptMediaToDataUri(params: {
    uid: string;
    ctx: ChatContextInfo;
    remoteUrl: string;
    mediaIv?: string | null;
    fallbackMime?: string;
  }): Promise<string | null> {
    const { remoteUrl, mediaIv, fallbackMime = 'image/jpeg' } = params;
    if (!remoteUrl) return null;
    if (remoteUrl.startsWith('data:') || remoteUrl.startsWith('file:')) {
      return remoteUrl;
    }
    if (remoteUrl.startsWith('offline-preview://')) {
      return null;
    }

    // Unencrypted legacy image/media URL — render directly without downloading twice
    if (!mediaIv) {
      return remoteUrl;
    }

    const cacheKey = `${remoteUrl}_${mediaIv}`;
    const cached = this.mediaDataUriCache.get(cacheKey);
    if (cached) return cached;

    try {
      const aesKey = await this.resolveChatAesKey(params.uid, params.ctx);
      if (!aesKey) return null;

      const resp = await fetch(remoteUrl);
      if (!resp.ok) return null;
      const encryptedBuf = await resp.arrayBuffer();
      if (!encryptedBuf || encryptedBuf.byteLength < 16) return null;

      const cryptoApi = resolveCryptoProvider(this.cryptoProvider);
      let plainBytes: Uint8Array;
      try {
        const ivBytes = base64ToBytes(mediaIv);
        const decryptedBuf = await cryptoApi.subtle.decrypt(
          { name: 'AES-GCM', iv: toArrayBuffer(ivBytes) },
          aesKey,
          encryptedBuf
        );
        plainBytes = new Uint8Array(decryptedBuf);
      } catch {
        // Fallback if remote bytes were actually stored unencrypted despite mediaIv field
        const rawBytes = new Uint8Array(encryptedBuf);
        const sniffed = detectMimeFromMagicBytes(rawBytes, '');
        if (!sniffed) return null;
        plainBytes = rawBytes;
      }

      const mime = detectMimeFromMagicBytes(plainBytes, fallbackMime);
      const dataUri = `data:${mime};base64,${bytesToBase64(plainBytes)}`;

      if (this.mediaDataUriCache.size >= MAX_MEDIA_CACHE_ENTRIES) {
        const oldestKey = this.mediaDataUriCache.keys().next().value;
        if (oldestKey) this.mediaDataUriCache.delete(oldestKey);
      }
      this.mediaDataUriCache.set(cacheKey, dataUri);
      return dataUri;
    } catch {
      return null;
    }
  }

  /**
   * Downloads and AES-GCM decrypts an encrypted attachment (PDF, doc, image, etc.)
   * into base64 bytes + detected MIME type for native FileProvider viewing.
   */
  async decryptMediaToBase64(params: {
    uid: string;
    ctx: ChatContextInfo;
    remoteUrl: string;
    mediaIv?: string | null;
    fallbackMime?: string;
  }): Promise<{ base64: string; mimeType: string } | null> {
    const { remoteUrl, mediaIv, fallbackMime = 'application/octet-stream' } = params;
    if (!remoteUrl || remoteUrl.startsWith('offline-preview://')) return null;

    if (remoteUrl.startsWith('data:')) {
      const match = remoteUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        return { mimeType: match[1] || fallbackMime, base64: match[2] };
      }
      return null;
    }

    try {
      const resp = await fetch(remoteUrl);
      if (!resp.ok) return null;
      const rawBuf = await resp.arrayBuffer();
      if (!rawBuf || rawBuf.byteLength === 0) return null;

      if (!mediaIv) {
        const plainBytes = new Uint8Array(rawBuf);
        return {
          base64: bytesToBase64(plainBytes),
          mimeType: detectMimeFromMagicBytes(plainBytes, fallbackMime),
        };
      }

      const aesKey = await this.resolveChatAesKey(params.uid, params.ctx);
      if (!aesKey) return null;

      const cryptoApi = resolveCryptoProvider(this.cryptoProvider);
      let plainBytes: Uint8Array;
      try {
        const ivBytes = base64ToBytes(mediaIv);
        const decryptedBuf = await cryptoApi.subtle.decrypt(
          { name: 'AES-GCM', iv: toArrayBuffer(ivBytes) },
          aesKey,
          rawBuf
        );
        plainBytes = new Uint8Array(decryptedBuf);
      } catch {
        plainBytes = new Uint8Array(rawBuf);
      }

      return {
        base64: bytesToBase64(plainBytes),
        mimeType: detectMimeFromMagicBytes(plainBytes, fallbackMime),
      };
    } catch {
      return null;
    }
  }

  async loadCachedMessages(chatId: string, limit = 150): Promise<LocalMessageRow[]> {
    return this.repo.listMessages(chatId, limit);
  }

  subscribeChatMessages(
    uid: string,
    ctx: ChatContextInfo,
    onMessages: (rows: LocalMessageRow[], streakCount: number) => void,
    onError?: (err: unknown) => void
  ): () => void {
    this.stop();
    const activeGen = ++this.generation;

    void this.loadCachedMessages(ctx.chatId, 200).then((cached) => {
      if (activeGen === this.generation && cached.length > 0) {
        const streak = computeDailyStreakFromMessages(
          cached.map((m) => ({ senderId: m.sender_id, createdAtMs: m.created_at })),
          uid
        );
        onMessages(cached, streak.streakCount);
      }
    });

    this.activeUnsub = this.firestore.subscribeToMessages(
      ctx.chatId,
      (remoteDocs) => {
        void this.syncRemoteMessages(uid, ctx, remoteDocs, activeGen, onMessages);
      },
      onError
    );

    return () => this.stop();
  }

  async loadOlderMessages(
    uid: string,
    ctx: ChatContextInfo,
    oldestMessageMs: number,
    limit = 60
  ): Promise<{ rows: LocalMessageRow[]; addedCount: number }> {
    if (!this.firestore.fetchOlderMessages) {
      const current = await this.repo.listMessages(ctx.chatId, 300);
      return { rows: current, addedCount: 0 };
    }
    const beforeIso = new Date(oldestMessageMs).toISOString();
    const olderDocs = await this.firestore.fetchOlderMessages(ctx.chatId, beforeIso, limit);
    if (olderDocs.length === 0) {
      const current = await this.repo.listMessages(ctx.chatId, 300);
      return { rows: current, addedCount: 0 };
    }
    const activeGen = this.generation;
    await this.syncRemoteMessages(uid, ctx, olderDocs, activeGen, () => {}, 350);
    const updated = await this.repo.listMessages(ctx.chatId, 350);
    return { rows: updated, addedCount: olderDocs.length };
  }

  async markChatAsRead(chatId: string, uid: string): Promise<void> {
    await this.repo.markChatReadLocally(chatId).catch(() => {});
    if (this.firestore.markChatRead) {
      await this.firestore.markChatRead(chatId, uid).catch(() => {});
    }
  }

  async reactToMessage(params: {
    chatId: string;
    messageId: string;
    uid: string;
    emoji: string;
    currentReactionsBy?: Record<string, string>;
  }): Promise<void> {
    if (!this.firestore.updateMessageReactions) return;
    const next = { ...(params.currentReactionsBy || {}) };
    if (next[params.uid] === params.emoji) {
      delete next[params.uid];
    } else {
      next[params.uid] = params.emoji;
    }
    await this.firestore.updateMessageReactions(params.chatId, params.messageId, next);
  }

  async deleteMessageForMe(params: {
    chatId: string;
    messageId: string;
    uid: string;
    currentDeletedFor?: string[];
  }): Promise<void> {
    await this.repo.deleteMessageLocally(params.messageId);
    if (this.firestore.deleteMessageForMe) {
      const merged = Array.from(new Set([...(params.currentDeletedFor || []), params.uid]));
      await this.firestore.deleteMessageForMe(params.chatId, params.messageId, merged);
    }
  }

  async deleteMessageForEveryone(chatId: string, messageId: string): Promise<void> {
    const nowIso = new Date().toISOString();
    if (this.firestore.deleteMessageForEveryone) {
      await this.firestore.deleteMessageForEveryone(chatId, messageId, nowIso);
    }
    const existing = (await this.repo.listMessages(chatId, 300)).find((m) => m.id === messageId);
    if (existing) {
      await this.repo.upsertMessages([
        {
          ...existing,
          ciphertext: '',
          plaintext_cache: JSON.stringify({ kind: 'deleted' } satisfies DecodedRichPayload),
          media_remote_url: null,
          media_local_uri: null,
        },
      ]);
    }
  }

  stop(): void {
    this.generation += 1;
    if (this.activeUnsub) {
      this.activeUnsub();
      this.activeUnsub = null;
    }
  }

  private async syncRemoteMessages(
    uid: string,
    ctx: ChatContextInfo,
    remoteDocs: readonly RemoteMessageDoc[],
    activeGen: number,
    onMessages: (rows: LocalMessageRow[], streakCount: number) => void,
    listLimit = 200
  ): Promise<void> {
    const aesKey = await this.resolveChatAesKey(uid, ctx);
    const existingRows = await this.repo.listMessages(ctx.chatId, 350);
    const existingById = new Map(existingRows.map((r) => [r.id, r]));

    const toUpsert: LocalMessageRow[] = [];
    for (let i = 0; i < remoteDocs.length; i += MSG_DECRYPT_BATCH_SIZE) {
      if (activeGen !== this.generation) return;
      const chunk = remoteDocs.slice(i, i + MSG_DECRYPT_BATCH_SIZE);

      const mapped = await Promise.all(
        chunk.map(async (doc): Promise<LocalMessageRow | null> => {
          // Respect "Delete for me"
          if (Array.isArray(doc.deletedFor) && doc.deletedFor.includes(uid)) {
            await this.repo.deleteMessageLocally(doc.id).catch(() => {});
            return null;
          }

          const prior = existingById.get(doc.id);
          // Never resurrect an already-viewed ephemeral snap locally
          if (prior?.viewed_at) {
            return prior;
          }

          const createdMs = parseRemoteTimestampMs(doc.timestamp);

          if (doc.isDeletedForEveryone) {
            return {
              id: doc.id,
              chat_id: ctx.chatId,
              sender_id: doc.senderId,
              type: doc.type,
              ciphertext: '',
              plaintext_cache: JSON.stringify({ kind: 'deleted' } satisfies DecodedRichPayload),
              media_local_uri: null,
              media_remote_url: null,
              media_iv: null,
              blurhash: null,
              ephemeral_ttl_sec: null,
              viewed_at: null,
              created_at: createdMs,
              delivery_status: doc.status || 'sent',
            };
          }

          let plaintext: string | null = prior?.plaintext_cache ?? null;
          let ttlSec: number | null = prior?.ephemeral_ttl_sec ?? null;
          const isEncryptedText = Boolean(doc.content && doc.content.startsWith('e2ee:v1:'));

          if ((doc.type === 'text' || doc.type === 'location') && doc.content) {
            if (isEncryptedText) {
              if (needsReDecryption(plaintext, doc.content)) {
                if (aesKey) {
                  try {
                    plaintext = await decryptE2eeTextV1(doc.content, aesKey, this.cryptoProvider);
                  } catch {
                    // Do not lock ciphertext permanently — allow retry if key updates later
                    plaintext = null;
                  }
                } else {
                  // Key not loaded yet -> keep plaintext null so next snapshot retries cleanly
                  plaintext = null;
                }
              }
            } else {
              plaintext = doc.content;
            }
          }

          if (doc.type === 'poll' && doc.pollData) {
            plaintext = JSON.stringify({
              pollData: doc.pollData,
              pollVotes: doc.pollVotes ?? {},
            });
          }

          let decodedCaption = '';
          let snapFilter: SnapFilterId | undefined;
          let snapViewOnce = false;

          if (doc.caption) {
            decodedCaption = doc.caption;
            if (doc.caption.startsWith('e2ee:v1:')) {
              if (aesKey) {
                try {
                  decodedCaption = await decryptE2eeTextV1(doc.caption, aesKey, this.cryptoProvider);
                } catch {
                  decodedCaption = '';
                }
              } else {
                decodedCaption = '';
              }
            }
            const snapMeta = decodeSnapCaptionEnvelope(decodedCaption);
            if (snapMeta) {
              snapViewOnce = snapMeta.viewOnce;
              snapFilter = snapMeta.filter;
              ttlSec = snapMeta.viewOnce
                ? Math.max(1, snapMeta.ttlSec || 10)
                : snapMeta.ttlSec || null;
              decodedCaption = snapMeta.captionText || '';
            }
          }

          if (!ttlSec && doc.expiresAt) {
            const expMs = parseRemoteTimestampMs(doc.expiresAt);
            if (expMs > createdMs) {
              ttlSec = Math.round((expMs - createdMs) / 1000);
            }
          }

          const isMedia =
            doc.type === 'image' ||
            doc.type === 'video' ||
            doc.type === 'voice' ||
            doc.type === 'file' ||
            doc.type === 'sticker';

          if (isMedia) {
            const rich: DecodedRichPayload = {
              kind: snapViewOnce || Boolean(ttlSec) ? 'snap' : 'media',
              caption: decodedCaption || undefined,
              fileName: doc.fileName,
              fileSize: doc.fileSize,
              fileType: doc.fileType,
              duration: doc.duration,
              stickerUrl: doc.stickerUrl,
              filter: snapFilter,
              viewOnce: snapViewOnce,
              ttlSec: ttlSec ?? undefined,
              reactionsBy: doc.reactionsBy,
            };
            plaintext = JSON.stringify(rich);
          } else if (doc.type === 'text' && doc.reactionsBy && Object.keys(doc.reactionsBy).length > 0) {
            // Keep reactions accessible in blurhash column for text messages without altering plaintext_cache
          }

          const reactionsJson =
            doc.reactionsBy && Object.keys(doc.reactionsBy).length > 0
              ? JSON.stringify(doc.reactionsBy)
              : prior?.blurhash ?? null;

          return {
            id: doc.id,
            chat_id: ctx.chatId,
            sender_id: doc.senderId,
            type: doc.type,
            ciphertext: doc.content,
            plaintext_cache: plaintext,
            media_local_uri: prior?.media_local_uri ?? null,
            media_remote_url: isMedia ? doc.stickerUrl || doc.content : null,
            media_iv: doc.mediaIv ?? null,
            blurhash: reactionsJson,
            ephemeral_ttl_sec: ttlSec,
            viewed_at: prior?.viewed_at ?? null,
            created_at: createdMs,
            delivery_status: doc.status || 'sent',
          } satisfies LocalMessageRow;
        })
      );

      for (const row of mapped) {
        if (row) toUpsert.push(row);
      }
    }

    if (activeGen !== this.generation) return;

    await this.repo.upsertMessages(toUpsert);
    const finalRows = await this.repo.listMessages(ctx.chatId, listLimit);
    const streak = computeDailyStreakFromMessages(
      finalRows.map((m) => ({ senderId: m.sender_id, createdAtMs: m.created_at })),
      uid
    );
    await this.repo.updateChatStreak(ctx.chatId, streak.streakCount, streak.expiresAtMs);

    if (activeGen === this.generation) {
      onMessages(finalRows, streak.streakCount);
    }
  }

  async sendEncryptedText(params: {
    uid: string;
    senderName: string;
    ctx: ChatContextInfo;
    text: string;
    messageId?: string;
  }): Promise<LocalMessageRow> {
    const clean = params.text.trim();
    if (!clean) throw new Error('Message cannot be empty.');

    const aesKey = await this.resolveChatAesKey(params.uid, params.ctx);
    const wireContent = aesKey
      ? await encryptE2eeTextV1(clean, aesKey, this.cryptoProvider)
      : clean;

    const nowIso = new Date().toISOString();
    const messageId = params.messageId || `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const localRow: LocalMessageRow = {
      id: messageId,
      chat_id: params.ctx.chatId,
      sender_id: params.uid,
      type: 'text',
      ciphertext: wireContent,
      plaintext_cache: clean,
      media_local_uri: null,
      media_remote_url: null,
      media_iv: null,
      blurhash: null,
      ephemeral_ttl_sec: null,
      viewed_at: null,
      created_at: Date.parse(nowIso),
      delivery_status: 'pending',
    };
    await this.repo.upsertMessages([localRow]);

    const payload: FirestoreMessageWritePayload = {
      senderId: params.uid,
      senderName: params.senderName.slice(0, 100),
      content: wireContent,
      type: 'text',
      status: 'sent',
      timestamp: nowIso,
    };

    await this.firestore.createMessage(params.ctx.chatId, messageId, payload);
    await this.firestore.updateChatLastMessage(
      params.ctx.chatId,
      {
        id: messageId,
        senderId: params.uid,
        senderName: params.senderName.slice(0, 100),
        type: 'text',
        content: wireContent,
        timestamp: nowIso,
        status: 'sent',
      },
      nowIso
    );

    const sentRow: LocalMessageRow = { ...localRow, delivery_status: 'sent' };
    await this.repo.upsertMessages([sentRow]);
    return sentRow;
  }

  async sendEncryptedSnap(params: {
    uid: string;
    senderName: string;
    ctx: ChatContextInfo;
    mediaType: 'image' | 'video';
    downloadUrl: string;
    mediaIvB64: string;
    viewOnce: boolean;
    ttlSec: number;
    filter: SnapFilterId;
    captionText?: string;
    messageId?: string;
  }): Promise<LocalMessageRow> {
    const aesKey = await this.resolveChatAesKey(params.uid, params.ctx);
    const envelope = encodeSnapCaptionEnvelope({
      viewOnce: params.viewOnce,
      ttlSec: params.ttlSec,
      filter: params.filter,
      captionText: params.captionText || '',
    });
    const encryptedCaption = aesKey
      ? await encryptE2eeTextV1(envelope, aesKey, this.cryptoProvider)
      : envelope;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresAt =
      params.ttlSec > 0 ? new Date(nowMs + params.ttlSec * 1000).toISOString() : undefined;
    const messageId = params.messageId || `snap_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;

    const payload: FirestoreMessageWritePayload = {
      senderId: params.uid,
      senderName: params.senderName.slice(0, 100),
      content: params.downloadUrl,
      type: params.mediaType,
      status: 'sent',
      timestamp: nowIso,
      caption: encryptedCaption,
      mediaIv: params.mediaIvB64,
      ...(expiresAt ? { expiresAt } : {}),
    };

    await this.firestore.createMessage(params.ctx.chatId, messageId, payload);
    await this.firestore.updateChatLastMessage(
      params.ctx.chatId,
      {
        id: messageId,
        senderId: params.uid,
        senderName: params.senderName.slice(0, 100),
        type: params.mediaType,
        content: params.downloadUrl,
        timestamp: nowIso,
        status: 'sent',
      },
      nowIso
    );

    const rich: DecodedRichPayload = {
      kind: params.viewOnce || params.ttlSec > 0 ? 'snap' : 'media',
      caption: params.captionText || undefined,
      filter: params.filter,
      viewOnce: params.viewOnce,
      ttlSec: params.viewOnce ? Math.max(1, params.ttlSec || 10) : params.ttlSec || undefined,
    };

    const row: LocalMessageRow = {
      id: messageId,
      chat_id: params.ctx.chatId,
      sender_id: params.uid,
      type: params.mediaType,
      ciphertext: params.downloadUrl,
      plaintext_cache: JSON.stringify(rich),
      media_local_uri: null,
      media_remote_url: params.downloadUrl,
      media_iv: params.mediaIvB64,
      blurhash: null,
      ephemeral_ttl_sec: params.viewOnce ? Math.max(1, params.ttlSec || 10) : params.ttlSec || null,
      viewed_at: null,
      created_at: nowMs,
      delivery_status: 'sent',
    };
    await this.repo.upsertMessages([row]);
    return row;
  }

  /**
   * Sends a permanent (non-ephemeral) encrypted photo, file, or video attachment in chat.
   */
  async sendEncryptedMediaAttachment(params: {
    uid: string;
    senderName: string;
    ctx: ChatContextInfo;
    mediaType: 'image' | 'file' | 'video';
    downloadUrl: string;
    mediaIvB64: string;
    captionText?: string;
    fileName?: string;
    fileSize?: number;
    fileType?: string;
    messageId?: string;
  }): Promise<LocalMessageRow> {
    const aesKey = await this.resolveChatAesKey(params.uid, params.ctx);
    const cleanCaption = params.captionText?.trim() || '';
    const encryptedCaption = cleanCaption
      ? aesKey
        ? await encryptE2eeTextV1(cleanCaption, aesKey, this.cryptoProvider)
        : cleanCaption
      : undefined;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const messageId =
      params.messageId ||
      `${params.mediaType === 'file' ? 'file' : 'media'}_${nowMs}_${Math.random()
        .toString(36)
        .slice(2, 8)}`;

    const payload: FirestoreMessageWritePayload = {
      senderId: params.uid,
      senderName: params.senderName.slice(0, 100),
      content: params.downloadUrl,
      type: params.mediaType,
      status: 'sent',
      timestamp: nowIso,
      mediaIv: params.mediaIvB64,
      ...(encryptedCaption ? { caption: encryptedCaption } : {}),
      ...(params.fileName ? { fileName: params.fileName.slice(0, 140) } : {}),
      ...(typeof params.fileSize === 'number' ? { fileSize: params.fileSize } : {}),
      ...(params.fileType ? { fileType: params.fileType.slice(0, 120) } : {}),
    };

    const previewContent =
      params.mediaType === 'image'
        ? cleanCaption
          ? `📷 ${cleanCaption}`
          : '📷 Photo'
        : params.mediaType === 'file'
          ? `📄 ${params.fileName || 'Document'}`
          : cleanCaption
            ? `🎥 ${cleanCaption}`
            : '🎥 Video';

    await this.firestore.createMessage(params.ctx.chatId, messageId, payload);
    await this.firestore.updateChatLastMessage(
      params.ctx.chatId,
      {
        id: messageId,
        senderId: params.uid,
        senderName: params.senderName.slice(0, 100),
        type: params.mediaType,
        content: previewContent,
        timestamp: nowIso,
        status: 'sent',
      },
      nowIso
    );

    const rich: DecodedRichPayload = {
      kind: 'media',
      caption: cleanCaption || undefined,
      fileName: params.fileName,
      fileSize: params.fileSize,
      fileType: params.fileType,
    };

    const row: LocalMessageRow = {
      id: messageId,
      chat_id: params.ctx.chatId,
      sender_id: params.uid,
      type: params.mediaType,
      ciphertext: params.downloadUrl,
      plaintext_cache: JSON.stringify(rich),
      media_local_uri: null,
      media_remote_url: params.downloadUrl,
      media_iv: params.mediaIvB64,
      blurhash: null,
      ephemeral_ttl_sec: null,
      viewed_at: null,
      created_at: nowMs,
      delivery_status: 'sent',
    };
    await this.repo.upsertMessages([row]);
    return row;
  }

  async sendScreenshotAlert(params: {
    uid: string;
    senderName: string;
    ctx: ChatContextInfo;
  }): Promise<LocalMessageRow> {
    return this.sendEncryptedText({
      uid: params.uid,
      senderName: params.senderName,
      ctx: params.ctx,
      text: `🛡️ ${params.senderName} took a screenshot`,
    });
  }

  async sendEncryptedLocation(params: {
    uid: string;
    senderName: string;
    ctx: ChatContextInfo;
    lat: number;
    lng: number;
    locationName: string;
  }): Promise<LocalMessageRow> {
    const rawJson = JSON.stringify({
      lat: Number(params.lat.toFixed(6)),
      lng: Number(params.lng.toFixed(6)),
      locationName: params.locationName.slice(0, 120),
    });
    const aesKey = await this.resolveChatAesKey(params.uid, params.ctx);
    const wireContent = aesKey
      ? await encryptE2eeTextV1(rawJson, aesKey, this.cryptoProvider)
      : rawJson;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const messageId = `loc_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;

    const payload: FirestoreMessageWritePayload = {
      senderId: params.uid,
      senderName: params.senderName.slice(0, 100),
      content: wireContent,
      type: 'location',
      status: 'sent',
      timestamp: nowIso,
    };

    await this.firestore.createMessage(params.ctx.chatId, messageId, payload);
    await this.firestore.updateChatLastMessage(
      params.ctx.chatId,
      {
        id: messageId,
        senderId: params.uid,
        senderName: params.senderName.slice(0, 100),
        type: 'location',
        content: wireContent,
        timestamp: nowIso,
        status: 'sent',
      },
      nowIso
    );

    const row: LocalMessageRow = {
      id: messageId,
      chat_id: params.ctx.chatId,
      sender_id: params.uid,
      type: 'location',
      ciphertext: wireContent,
      plaintext_cache: rawJson,
      media_local_uri: null,
      media_remote_url: null,
      media_iv: null,
      blurhash: null,
      ephemeral_ttl_sec: null,
      viewed_at: null,
      created_at: nowMs,
      delivery_status: 'sent',
    };
    await this.repo.upsertMessages([row]);
    return row;
  }

  async sendPollMessage(params: {
    uid: string;
    senderName: string;
    ctx: ChatContextInfo;
    question: string;
    options: readonly string[];
    allowMultiple?: boolean;
  }): Promise<LocalMessageRow> {
    const cleanQ = params.question.trim().slice(0, 120);
    const cleanOptions = params.options
      .map((o) => o.trim().slice(0, 120))
      .filter(Boolean)
      .slice(0, 10);
    if (!cleanQ) throw new Error('Poll question is required.');
    if (cleanOptions.length < 2) throw new Error('At least 2 poll options are required.');

    const pollData: PollDataPayload = {
      question: cleanQ,
      options: cleanOptions.map((text, idx) => ({
        id: `opt_${idx + 1}`,
        text,
        votes: [],
      })),
      allowMultiple: Boolean(params.allowMultiple),
      totalVotes: 0,
    };

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const messageId = `poll_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;

    const payload: FirestoreMessageWritePayload = {
      senderId: params.uid,
      senderName: params.senderName.slice(0, 100),
      content: cleanQ,
      type: 'poll',
      status: 'sent',
      timestamp: nowIso,
      pollData,
    };

    await this.firestore.createMessage(params.ctx.chatId, messageId, payload);
    await this.firestore.updateChatLastMessage(
      params.ctx.chatId,
      {
        id: messageId,
        senderId: params.uid,
        senderName: params.senderName.slice(0, 100),
        type: 'poll',
        content: `📊 ${cleanQ}`,
        timestamp: nowIso,
        status: 'sent',
      },
      nowIso
    );

    const row: LocalMessageRow = {
      id: messageId,
      chat_id: params.ctx.chatId,
      sender_id: params.uid,
      type: 'poll',
      ciphertext: cleanQ,
      plaintext_cache: JSON.stringify({ pollData, pollVotes: {} }),
      media_local_uri: null,
      media_remote_url: null,
      media_iv: null,
      blurhash: null,
      ephemeral_ttl_sec: null,
      viewed_at: null,
      created_at: nowMs,
      delivery_status: 'sent',
    };
    await this.repo.upsertMessages([row]);
    return row;
  }

  async voteChatPoll(params: {
    chatId: string;
    messageId: string;
    uid: string;
    optionId: string;
    currentPollVotes: Record<string, string[]>;
    allowMultiple: boolean;
  }): Promise<Record<string, string[]>> {
    const existingForUser = params.currentPollVotes[params.uid] ?? [];
    const nextForUser = params.allowMultiple
      ? existingForUser.includes(params.optionId)
        ? existingForUser.filter((id) => id !== params.optionId)
        : [...existingForUser, params.optionId]
      : [params.optionId];

    const updatedVotes: Record<string, string[]> = {
      ...params.currentPollVotes,
      [params.uid]: nextForUser,
    };

    if (this.firestore.updateMessageVotes) {
      await this.firestore.updateMessageVotes(params.chatId, params.messageId, updatedVotes);
    }

    const cachedRows = await this.repo.listMessages(params.chatId, 200);
    const target = cachedRows.find((m) => m.id === params.messageId);
    if (target?.plaintext_cache) {
      try {
        const parsed = JSON.parse(target.plaintext_cache) as { pollData?: PollDataPayload };
        if (parsed.pollData) {
          await this.repo.upsertMessages([
            {
              ...target,
              plaintext_cache: JSON.stringify({
                pollData: parsed.pollData,
                pollVotes: updatedVotes,
              }),
            },
          ]);
        }
      } catch {}
    }

    return updatedVotes;
  }

  async consumeViewOnceSnap(messageId: string): Promise<void> {
    await this.repo.markEphemeralSnapViewed(messageId, Date.now());
  }
}

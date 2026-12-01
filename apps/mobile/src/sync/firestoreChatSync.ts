import {
  decryptE2eeTextV1,
  derive1on1AesKey,
  unwrapGroupKey,
  type EncryptedGroupKeyPackage,
  type WebCryptoLike,
} from '../crypto/e2eeProtocol';
import type { ChatContextInfo } from '../messaging/chatMessagingService';
import type { LocalChatRepository, LocalChatRow } from '../storage/sqliteRepo';

export interface RemoteChatDoc {
  id: string;
  type?: '1-1' | 'group' | 'channel';
  name?: string;
  title?: string;
  avatarUrl?: string | null;
  avatar_url?: string | null;
  participants?: string[];
  participantDetails?: Record<
    string,
    {
      name?: string;
      avatarUrl?: string | null;
      publicKey?: string;
    }
  >;
  encryptedGroupKeys?: Record<string, EncryptedGroupKeyPackage>;
  unreadCount?: Record<string, number>;
  pinnedBy?: string[];
  archivedBy?: string[];
  streakCount?: number;
  streakExpiresAt?: number;
  lastMessage?: {
    id?: string;
    senderId?: string;
    type?: string;
    content?: string;
    timestamp?: string;
  } | null;
  updatedAt?: string;
}

export interface ChatSyncSource {
  subscribeToUserChats(
    uid: string,
    onSnapshot: (chats: RemoteChatDoc[]) => void,
    onError?: (err: unknown) => void
  ): () => void;
  fetchPeerPublicKey(peerUid: string): Promise<string | null>;
}

const DECRYPT_BATCH_SIZE = 10;

function toEpochMs(isoOrNumber?: string | number): number {
  if (typeof isoOrNumber === 'number' && Number.isFinite(isoOrNumber)) {
    return isoOrNumber;
  }
  if (typeof isoOrNumber === 'string' && isoOrNumber) {
    const parsed = Date.parse(isoOrNumber);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

export function formatNonTextPreview(type: string | undefined, content: string): string {
  const kind = (type || 'text').toLowerCase();
  const trimmed = (content || '').trim();

  if (trimmed.startsWith('e2ee:v1:')) {
    if (kind === 'voice') return '🎤 Voice message';
    if (kind === 'image') return '📷 Photo';
    if (kind === 'video') return '🎥 Video';
    if (kind === 'snap') return '⏱️ Timed photo';
    if (kind === 'file') return '📎 File';
    if (kind === 'location') return '📍 Location';
    if (kind === 'poll') return '📊 Poll';
    return '🔒 Encrypted message';
  }

  // Parse structured JSON payloads (location, rich media, poll) whether type is set or text
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        locationName?: string;
        lat?: number;
        lng?: number;
        caption?: string;
        fileName?: string;
        kind?: string;
        pollData?: { question?: string };
        question?: string;
      };
      if (kind === 'location' || (typeof parsed.lat === 'number' && typeof parsed.lng === 'number')) {
        return parsed.locationName ? `📍 ${parsed.locationName}` : '📍 Location';
      }
      if (kind === 'poll' || parsed.pollData?.question || parsed.question) {
        const q = parsed.pollData?.question || parsed.question;
        return q ? `📊 ${q}` : '📊 Poll';
      }
      if (parsed.kind === 'deleted') {
        return '🚫 Message deleted';
      }
      if (parsed.kind === 'snap') {
        return parsed.caption ? `⏱️ ${parsed.caption}` : '⏱️ Timed photo';
      }
      if (parsed.fileName && kind === 'file') {
        return `📄 ${parsed.fileName}`;
      }
      if (parsed.caption) {
        return kind === 'video' ? `🎥 ${parsed.caption}` : `📷 ${parsed.caption}`;
      }
    } catch {
      // Fall through to typed formatting below
    }
  }

  if (kind === 'voice') return '🎤 Voice message';
  if (kind === 'image') return '📷 Photo';
  if (kind === 'video') return '🎥 Video';
  if (kind === 'snap') return '⏱️ Timed photo';
  if (kind === 'file') return '📎 File';
  if (kind === 'location') return '📍 Location';
  if (kind === 'poll') return '📊 Poll';

  if (trimmed.startsWith('↩ ')) {
    const nl = trimmed.indexOf('\n');
    if (nl !== -1) {
      const replyBody = trimmed.slice(nl + 1).trim();
      if (replyBody) return replyBody;
    }
  }

  return content;
}

export class FirestoreChatSyncEngine {
  private readonly repo: LocalChatRepository;
  private readonly source: ChatSyncSource;
  private readonly cryptoProvider?: WebCryptoLike;
  private readonly sessionKeyCache = new Map<string, CryptoKey>();
  private readonly peerKeyCache = new Map<string, string>();
  private readonly chatContextCache = new Map<string, ChatContextInfo>();
  private unsubscribeFn: (() => void) | null = null;
  private syncGeneration = 0;

  constructor(deps: {
    repo: LocalChatRepository;
    source: ChatSyncSource;
    cryptoProvider?: WebCryptoLike;
  }) {
    this.repo = deps.repo;
    this.source = deps.source;
    this.cryptoProvider = deps.cryptoProvider;
  }

  async loadCachedChats(): Promise<LocalChatRow[]> {
    return this.repo.listChats();
  }

  getCachedChatContext(chatId: string, fallbackType: '1-1' | 'group' | 'channel' = '1-1'): ChatContextInfo {
    return (
      this.chatContextCache.get(chatId) ?? {
        chatId,
        type: fallbackType,
      }
    );
  }

  start(
    uid: string,
    onChatsUpdated: (chats: LocalChatRow[]) => void,
    onError?: (err: unknown) => void
  ): () => void {
    this.stop();
    const activeGen = ++this.syncGeneration;

    // 1. Immediate 0ms local SQLite hydration
    void this.loadCachedChats().then((cached) => {
      if (activeGen === this.syncGeneration && cached.length > 0) {
        onChatsUpdated(cached);
      }
    });

    // 2. Live Firestore delta subscription with batched E2EE decryption
    this.unsubscribeFn = this.source.subscribeToUserChats(
      uid,
      (remoteChats) => {
        void this.processSnapshotBatch(uid, remoteChats, activeGen, onChatsUpdated);
      },
      onError
    );

    return () => this.stop();
  }

  stop(): void {
    this.syncGeneration += 1;
    if (this.unsubscribeFn) {
      this.unsubscribeFn();
      this.unsubscribeFn = null;
    }
  }

  private async processSnapshotBatch(
    uid: string,
    remoteChats: readonly RemoteChatDoc[],
    generation: number,
    onChatsUpdated: (chats: LocalChatRow[]) => void
  ): Promise<void> {
    const localKeys = await this.repo.loadIdentityKeys(uid);
    const rows: LocalChatRow[] = [];

    // Process in bounded batches (10 chats at a time) so main thread never freezes on large chat lists
    for (let offset = 0; offset < remoteChats.length; offset += DECRYPT_BATCH_SIZE) {
      if (generation !== this.syncGeneration) return;
      const chunk = remoteChats.slice(offset, offset + DECRYPT_BATCH_SIZE);
      const mapped = await Promise.all(
        chunk.map((chat) => this.mapAndDecryptChat(uid, chat, localKeys?.privateKeyJwk || null))
      );
      rows.push(...mapped);
    }

    if (generation !== this.syncGeneration) return;

    await this.repo.upsertChats(rows);
    await this.repo.setSyncCursor(`chats_${uid}`, new Date().toISOString());
    const sorted = await this.repo.listChats();
    if (generation === this.syncGeneration) {
      onChatsUpdated(sorted);
    }
  }

  private async mapAndDecryptChat(
    uid: string,
    chat: RemoteChatDoc,
    ownPrivateKeyJwk: string | null
  ): Promise<LocalChatRow> {
    const chatType = chat.type || '1-1';
    const participants = Array.isArray(chat.participants) ? chat.participants : [];
    const peerId = chatType === '1-1' ? participants.find((p) => p !== uid) : undefined;
    const peerInfo = peerId ? chat.participantDetails?.[peerId] : undefined;

    if (chatType === '1-1') {
      const knownPeerKey =
        peerInfo?.publicKey || (peerId ? this.peerKeyCache.get(peerId) ?? null : null);
      this.chatContextCache.set(chat.id, {
        chatId: chat.id,
        type: '1-1',
        peerUid: peerId ?? null,
        peerName: peerInfo?.name || chat.name || chat.title || null,
        peerAvatarUrl: peerInfo?.avatarUrl ?? chat.avatarUrl ?? chat.avatar_url ?? null,
        peerPublicKeyJwk: knownPeerKey,
      });
    } else if (chatType === 'group') {
      this.chatContextCache.set(chat.id, {
        chatId: chat.id,
        type: 'group',
        encryptedGroupKeyForMe: chat.encryptedGroupKeys?.[uid] ?? null,
      });
    } else {
      this.chatContextCache.set(chat.id, { chatId: chat.id, type: 'channel' });
    }

    const title =
      chatType === '1-1'
        ? peerInfo?.name || chat.name || chat.title || 'Hala User'
        : chat.name || chat.title || 'Hala Group';

    const avatarUrl =
      chatType === '1-1'
        ? peerInfo?.avatarUrl ?? chat.avatarUrl ?? chat.avatar_url ?? null
        : chat.avatarUrl ?? chat.avatar_url ?? null;

    const lastMsg = chat.lastMessage || null;
    let preview = '';

    if (lastMsg?.content) {
      if (lastMsg.content.startsWith('e2ee:v1:') && ownPrivateKeyJwk) {
        const decrypted = await this.tryDecryptPreview(uid, chat, peerId, ownPrivateKeyJwk, lastMsg.content);
        preview = formatNonTextPreview(lastMsg.type, decrypted ?? lastMsg.content);
      } else {
        preview = formatNonTextPreview(lastMsg.type, lastMsg.content);
      }
    } else if (lastMsg?.type) {
      preview = formatNonTextPreview(lastMsg.type, '');
    }

    const lastMsgAt = Math.max(
      toEpochMs(lastMsg?.timestamp),
      toEpochMs(chat.updatedAt)
    );

    return {
      id: chat.id,
      type: chatType,
      title,
      avatar_url: avatarUrl,
      last_message_id: lastMsg?.id ?? null,
      last_message_preview: preview,
      last_message_at: lastMsgAt,
      unread_count: Number(chat.unreadCount?.[uid] ?? 0),
      pinned: Array.isArray(chat.pinnedBy) && chat.pinnedBy.includes(uid) ? 1 : 0,
      archived: Array.isArray(chat.archivedBy) && chat.archivedBy.includes(uid) ? 1 : 0,
      streak_count: Number(chat.streakCount ?? 0),
      streak_expires_at: Number(chat.streakExpiresAt ?? 0),
      updated_at: toEpochMs(chat.updatedAt) || lastMsgAt || Date.now(),
    };
  }

  private async tryDecryptPreview(
    uid: string,
    chat: RemoteChatDoc,
    peerId: string | undefined,
    ownPrivateKeyJwk: string,
    cipherText: string
  ): Promise<string | null> {
    try {
      const cacheKey = `${chat.id}_${uid}`;
      let aesKey = this.sessionKeyCache.get(cacheKey);

      if (!aesKey) {
        if ((chat.type || '1-1') === '1-1' && peerId) {
          let peerPubKey = this.peerKeyCache.get(peerId) || null;
          if (!peerPubKey) {
            peerPubKey = await this.source.fetchPeerPublicKey(peerId);
            if (!peerPubKey) {
              peerPubKey = chat.participantDetails?.[peerId]?.publicKey || null;
            }
            if (peerPubKey) {
              this.peerKeyCache.set(peerId, peerPubKey);
            }
          }
          if (peerPubKey) {
            const existingCtx = this.chatContextCache.get(chat.id);
            this.chatContextCache.set(chat.id, {
              ...existingCtx,
              chatId: chat.id,
              type: '1-1',
              peerUid: peerId,
              peerPublicKeyJwk: peerPubKey,
            });
            aesKey = await derive1on1AesKey(ownPrivateKeyJwk, peerPubKey, this.cryptoProvider);
          }
        } else if (chat.type === 'group') {
          const pkg = chat.encryptedGroupKeys?.[uid];
          if (pkg) {
            this.chatContextCache.set(chat.id, {
              chatId: chat.id,
              type: 'group',
              encryptedGroupKeyForMe: pkg,
            });
            aesKey = await unwrapGroupKey(ownPrivateKeyJwk, pkg, this.cryptoProvider);
          }
        }

        if (aesKey) {
          this.sessionKeyCache.set(cacheKey, aesKey);
        }
      }

      if (!aesKey) return null;
      return await decryptE2eeTextV1(cipherText, aesKey, this.cryptoProvider);
    } catch {
      return null;
    }
  }
}

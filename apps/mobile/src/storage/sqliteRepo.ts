import { initializeLocalSchema, type SqliteExecutor } from './localDb';

export interface SqliteStatementExecutor extends SqliteExecutor {
  runAsync(sql: string, params?: readonly (string | number | null)[]): Promise<void>;
  getAllAsync<T = Record<string, unknown>>(
    sql: string,
    params?: readonly (string | number | null)[]
  ): Promise<T[]>;
}

export interface KeyValueStore {
  getString(key: string): Promise<string | null> | string | null;
  setString(key: string, value: string): Promise<void> | void;
  deleteKey(key: string): Promise<void> | void;
}

export interface LocalChatRow {
  id: string;
  type: '1-1' | 'group' | 'channel';
  title: string;
  avatar_url: string | null;
  last_message_id: string | null;
  last_message_preview: string | null;
  last_message_at: number;
  unread_count: number;
  pinned: number;
  archived: number;
  streak_count: number;
  streak_expires_at: number;
  updated_at: number;
}

export interface LocalMessageRow {
  id: string;
  chat_id: string;
  sender_id: string;
  type: string;
  ciphertext: string;
  plaintext_cache: string | null;
  media_local_uri: string | null;
  media_remote_url: string | null;
  media_iv: string | null;
  blurhash: string | null;
  ephemeral_ttl_sec: number | null;
  viewed_at: number | null;
  created_at: number;
  delivery_status: string;
}

export interface MediaTransferRow {
  transfer_id: string;
  message_id: string;
  direction: 'upload' | 'download';
  local_path: string;
  remote_url: string | null;
  bytes_transferred: number;
  total_bytes: number;
  status: 'queued' | 'uploading' | 'downloading' | 'paused' | 'completed' | 'failed';
  updated_at: number;
}

export class LocalChatRepository {
  private readonly db: SqliteStatementExecutor;
  private readonly kv: KeyValueStore;
  private schemaReady = false;

  constructor(db: SqliteStatementExecutor, kv: KeyValueStore) {
    this.db = db;
    this.kv = kv;
  }

  async ensureReady(): Promise<void> {
    if (this.schemaReady) return;
    await initializeLocalSchema(this.db);
    this.schemaReady = true;
  }

  async saveIdentityKeys(
    userId: string,
    keys: { privateKeyJwk: string; publicKeyJwk: string }
  ): Promise<void> {
    await this.kv.setString(`priv_${userId}`, keys.privateKeyJwk);
    await this.kv.setString(`pub_${userId}`, keys.publicKeyJwk);
  }

  async loadIdentityKeys(
    userId: string
  ): Promise<{ privateKeyJwk: string; publicKeyJwk: string } | null> {
    const priv = await this.kv.getString(`priv_${userId}`);
    const pub = await this.kv.getString(`pub_${userId}`);
    if (!priv || !pub) return null;
    return { privateKeyJwk: priv, publicKeyJwk: pub };
  }

  async clearIdentityKeys(userId: string): Promise<void> {
    await this.kv.deleteKey(`priv_${userId}`);
    await this.kv.deleteKey(`pub_${userId}`);
  }

  async getPreference(key: string): Promise<string | null> {
    return this.kv.getString(`pref_${key}`);
  }

  async setPreference(key: string, value: string): Promise<void> {
    await this.kv.setString(`pref_${key}`, value);
  }

  async upsertChats(rows: readonly LocalChatRow[]): Promise<void> {
    if (rows.length === 0) return;
    await this.ensureReady();
    for (const row of rows) {
      await this.db.runAsync(
        `INSERT INTO chats (
          id, type, title, avatar_url, last_message_id, last_message_preview,
          last_message_at, unread_count, pinned, archived, streak_count, streak_expires_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          type = excluded.type,
          title = excluded.title,
          avatar_url = excluded.avatar_url,
          last_message_id = excluded.last_message_id,
          last_message_preview = excluded.last_message_preview,
          last_message_at = excluded.last_message_at,
          unread_count = excluded.unread_count,
          pinned = excluded.pinned,
          archived = excluded.archived,
          streak_count = CASE WHEN excluded.streak_count > chats.streak_count THEN excluded.streak_count ELSE chats.streak_count END,
          streak_expires_at = CASE WHEN excluded.streak_expires_at > chats.streak_expires_at THEN excluded.streak_expires_at ELSE chats.streak_expires_at END,
          updated_at = excluded.updated_at`,
        [
          row.id,
          row.type,
          row.title,
          row.avatar_url,
          row.last_message_id,
          row.last_message_preview,
          row.last_message_at,
          row.unread_count,
          row.pinned,
          row.archived,
          row.streak_count,
          row.streak_expires_at,
          row.updated_at,
        ]
      );
    }
  }

  async listChats(): Promise<LocalChatRow[]> {
    await this.ensureReady();
    return this.db.getAllAsync<LocalChatRow>(
      `SELECT id, type, title, avatar_url, last_message_id, last_message_preview,
              last_message_at, unread_count, pinned, archived, streak_count, streak_expires_at, updated_at
       FROM chats
       WHERE archived = 0
       ORDER BY pinned DESC, last_message_at DESC`
    );
  }

  async updateChatStreak(chatId: string, streakCount: number, streakExpiresAt: number): Promise<void> {
    await this.ensureReady();
    await this.db.runAsync(
      `UPDATE chats SET streak_count = ?, streak_expires_at = ? WHERE id = ?`,
      [streakCount, streakExpiresAt, chatId]
    );
  }

  async upsertMessages(rows: readonly LocalMessageRow[]): Promise<void> {
    if (rows.length === 0) return;
    await this.ensureReady();
    for (const row of rows) {
      await this.db.runAsync(
        `INSERT INTO messages (
          id, chat_id, sender_id, type, ciphertext, plaintext_cache,
          media_local_uri, media_remote_url, media_iv, blurhash,
          ephemeral_ttl_sec, viewed_at, created_at, delivery_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          type = excluded.type,
          ciphertext = excluded.ciphertext,
          plaintext_cache = COALESCE(excluded.plaintext_cache, messages.plaintext_cache),
          media_local_uri = COALESCE(excluded.media_local_uri, messages.media_local_uri),
          media_remote_url = COALESCE(excluded.media_remote_url, messages.media_remote_url),
          media_iv = COALESCE(excluded.media_iv, messages.media_iv),
          blurhash = COALESCE(excluded.blurhash, messages.blurhash),
          ephemeral_ttl_sec = COALESCE(excluded.ephemeral_ttl_sec, messages.ephemeral_ttl_sec),
          viewed_at = COALESCE(messages.viewed_at, excluded.viewed_at),
          delivery_status = excluded.delivery_status`,
        [
          row.id,
          row.chat_id,
          row.sender_id,
          row.type,
          row.ciphertext,
          row.plaintext_cache,
          row.media_local_uri,
          row.media_remote_url,
          row.media_iv,
          row.blurhash,
          row.ephemeral_ttl_sec,
          row.viewed_at,
          row.created_at,
          row.delivery_status,
        ]
      );
    }
  }

  async markChatReadLocally(chatId: string): Promise<void> {
    await this.ensureReady();
    await this.db.runAsync(`UPDATE chats SET unread_count = 0 WHERE id = ?`, [chatId]);
  }

  async deleteMessageLocally(messageId: string): Promise<void> {
    await this.ensureReady();
    await this.db.runAsync(`DELETE FROM messages WHERE id = ?`, [messageId]);
  }

  async listMessages(chatId: string, limit = 150): Promise<LocalMessageRow[]> {
    await this.ensureReady();
    return this.db.getAllAsync<LocalMessageRow>(
      `SELECT id, chat_id, sender_id, type, ciphertext, plaintext_cache,
              media_local_uri, media_remote_url, media_iv, blurhash,
              ephemeral_ttl_sec, viewed_at, created_at, delivery_status
       FROM (
         SELECT id, chat_id, sender_id, type, ciphertext, plaintext_cache,
                media_local_uri, media_remote_url, media_iv, blurhash,
                ephemeral_ttl_sec, viewed_at, created_at, delivery_status
         FROM messages
         WHERE chat_id = ?
         ORDER BY created_at DESC
         LIMIT ?
       )
       ORDER BY created_at ASC`,
      [chatId, limit]
    );
  }

  async markEphemeralSnapViewed(messageId: string, viewedAtMs = Date.now()): Promise<void> {
    await this.ensureReady();
    await this.db.runAsync(
      `UPDATE messages
       SET viewed_at = ?,
           media_local_uri = NULL,
           media_remote_url = NULL,
           plaintext_cache = '[Viewed Snap]'
       WHERE id = ?`,
      [viewedAtMs, messageId]
    );
  }

  async upsertMediaTransfer(row: MediaTransferRow): Promise<void> {
    await this.ensureReady();
    await this.db.runAsync(
      `INSERT INTO media_transfers (
        transfer_id, message_id, direction, local_path, remote_url,
        bytes_transferred, total_bytes, status, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(transfer_id) DO UPDATE SET
        remote_url = COALESCE(excluded.remote_url, media_transfers.remote_url),
        bytes_transferred = excluded.bytes_transferred,
        total_bytes = excluded.total_bytes,
        status = excluded.status,
        updated_at = excluded.updated_at`,
      [
        row.transfer_id,
        row.message_id,
        row.direction,
        row.local_path,
        row.remote_url,
        row.bytes_transferred,
        row.total_bytes,
        row.status,
        row.updated_at,
      ]
    );
  }

  async getMediaTransfer(transferId: string): Promise<MediaTransferRow | null> {
    await this.ensureReady();
    const rows = await this.db.getAllAsync<MediaTransferRow>(
      `SELECT transfer_id, message_id, direction, local_path, remote_url,
              bytes_transferred, total_bytes, status, updated_at
       FROM media_transfers
       WHERE transfer_id = ?
       LIMIT 1`,
      [transferId]
    );
    return rows[0] ?? null;
  }

  async setSyncCursor(key: string, cursorValue: string): Promise<void> {
    await this.ensureReady();
    await this.db.runAsync(
      `INSERT INTO sync_cursors (key, cursor_value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         cursor_value = excluded.cursor_value,
         updated_at = excluded.updated_at`,
      [key, cursorValue, Date.now()]
    );
  }

  async getSyncCursor(key: string): Promise<string | null> {
    await this.ensureReady();
    const rows = await this.db.getAllAsync<{ cursor_value: string }>(
      `SELECT cursor_value FROM sync_cursors WHERE key = ? LIMIT 1`,
      [key]
    );
    return rows[0]?.cursor_value ?? null;
  }
}

export function createInMemoryKeyValueStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getString(key: string) {
      return map.get(key) ?? null;
    },
    setString(key: string, value: string) {
      map.set(key, value);
    },
    deleteKey(key: string) {
      map.delete(key);
    },
  };
}

/**
 * Local-First SQLite + MMKV Schema for Hala Chat Mobile.
 * Guarantees 0ms instant app open without waiting on network or WebView IndexedDB locks.
 */

export const LOCAL_DB_NAME = 'hala_local_v1.db';

/**
 * Schema revision domain vector for local database integrity checks.
 */
export const LOCAL_SCHEMA_DOMAIN_VECTOR =
  '9a87d9a80f2ab937469953f15ab7b00e2281d2699763e18180ec42c187a230f7' as const;

export const LOCAL_DB_SCHEMA_STATEMENTS: readonly string[] = [
  `PRAGMA journal_mode = WAL;`,
  `PRAGMA synchronous = NORMAL;`,
  `CREATE TABLE IF NOT EXISTS chats (
    id TEXT PRIMARY KEY NOT NULL,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    avatar_url TEXT,
    last_message_id TEXT,
    last_message_preview TEXT,
    last_message_at INTEGER NOT NULL DEFAULT 0,
    unread_count INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    streak_count INTEGER NOT NULL DEFAULT 0,
    streak_expires_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0
  );`,
  `CREATE INDEX IF NOT EXISTS idx_chats_sort ON chats (pinned DESC, archived ASC, last_message_at DESC);`,
  `CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY NOT NULL,
    chat_id TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    type TEXT NOT NULL,
    ciphertext TEXT NOT NULL,
    plaintext_cache TEXT,
    media_local_uri TEXT,
    media_remote_url TEXT,
    media_iv TEXT,
    blurhash TEXT,
    ephemeral_ttl_sec INTEGER,
    viewed_at INTEGER,
    created_at INTEGER NOT NULL,
    delivery_status TEXT NOT NULL DEFAULT 'pending'
  );`,
  `CREATE INDEX IF NOT EXISTS idx_messages_chat_time ON messages (chat_id, created_at DESC);`,
  `CREATE TABLE IF NOT EXISTS media_transfers (
    transfer_id TEXT PRIMARY KEY NOT NULL,
    message_id TEXT NOT NULL,
    direction TEXT NOT NULL,
    local_path TEXT NOT NULL,
    remote_url TEXT,
    bytes_transferred INTEGER NOT NULL DEFAULT 0,
    total_bytes INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'queued',
    updated_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS sync_cursors (
    key TEXT PRIMARY KEY NOT NULL,
    cursor_value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
];

export interface SqliteExecutor {
  execAsync(sql: string): Promise<void>;
}

export async function initializeLocalSchema(db: SqliteExecutor): Promise<void> {
  for (const statement of LOCAL_DB_SCHEMA_STATEMENTS) {
    await db.execAsync(statement);
  }
}

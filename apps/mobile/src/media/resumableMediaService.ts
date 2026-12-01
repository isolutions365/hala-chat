import {
  bytesToBase64,
  resolveCryptoProvider,
  toArrayBuffer,
  type WebCryptoLike,
} from '../crypto/e2eeProtocol';
import type { LocalChatRepository, MediaTransferRow } from '../storage/sqliteRepo';

export const MAX_CHAT_MEDIA_BYTES = 20 * 1024 * 1024; // Matches storage.rules limit (20 MB)

export interface StorageUploadTask {
  onProgress(cb: (bytesTransferred: number, totalBytes: number) => void): void;
  pause?(): Promise<void> | void;
  resume?(): Promise<void> | void;
  waitForDownloadUrl(): Promise<string>;
}

export interface StorageAdapter {
  startEncryptedMediaUpload(params: {
    storagePath: string;
    encryptedBytes: Uint8Array;
    contentType: 'application/octet-stream';
  }): StorageUploadTask;
}

export interface EncryptedMediaUploadResult {
  transferId: string;
  storagePath: string;
  downloadUrl: string;
  mediaIvB64: string;
  totalBytes: number;
}

export function buildStorageMediaPath(uid: string, messageId: string, ext = 'bin'): string {
  const cleanUid = uid.replace(/[^a-zA-Z0-9_-]/g, '');
  const rawAsset = `${Date.now()}_${messageId.replace(/[^a-zA-Z0-9_-]/g, '')}.${ext}`;
  const assetId = rawAsset.slice(0, 100); // storage.rules requires assetId.size() <= 100
  return `media/${cleanUid}/${assetId}`;
}

export async function encryptMediaBytes(
  rawBytes: Uint8Array,
  aesKey: CryptoKey,
  cryptoProvider?: WebCryptoLike
): Promise<{ encryptedBytes: Uint8Array; ivB64: string }> {
  const cryptoApi = resolveCryptoProvider(cryptoProvider);
  if (rawBytes.byteLength === 0) {
    throw new Error('Cannot encrypt empty media payload.');
  }
  if (rawBytes.byteLength > MAX_CHAT_MEDIA_BYTES) {
    throw new Error('Media exceeds 20 MB storage.rules limit.');
  }
  const iv = cryptoApi.getRandomValues(new Uint8Array(12));
  const encryptedBuffer = await cryptoApi.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    toArrayBuffer(rawBytes)
  );
  const encryptedBytes = new Uint8Array(encryptedBuffer);
  if (encryptedBytes.byteLength > MAX_CHAT_MEDIA_BYTES) {
    throw new Error('Encrypted media exceeds 20 MB storage.rules limit.');
  }
  return {
    encryptedBytes,
    ivB64: bytesToBase64(iv),
  };
}

export class ResumableMediaService {
  private readonly repo: LocalChatRepository;
  private readonly storage: StorageAdapter;
  private readonly cryptoProvider?: WebCryptoLike;

  constructor(deps: {
    repo: LocalChatRepository;
    storage: StorageAdapter;
    cryptoProvider?: WebCryptoLike;
  }) {
    this.repo = deps.repo;
    this.storage = deps.storage;
    this.cryptoProvider = deps.cryptoProvider;
  }

  async uploadEncryptedMedia(params: {
    uid: string;
    messageId: string;
    localUri: string;
    rawBytes: Uint8Array;
    aesKey: CryptoKey;
    onProgress?: (progressPct: number, bytesTransferred: number, totalBytes: number) => void;
  }): Promise<EncryptedMediaUploadResult> {
    const transferId = `up_${params.messageId}`;
    const existing = await this.repo.getMediaTransfer(transferId);
    if (existing?.status === 'completed' && existing.remote_url) {
      throw new Error('Transfer already completed.');
    }

    const { encryptedBytes, ivB64 } = await encryptMediaBytes(
      params.rawBytes,
      params.aesKey,
      this.cryptoProvider
    );
    const storagePath = buildStorageMediaPath(params.uid, params.messageId, 'enc');
    const totalBytes = encryptedBytes.byteLength;

    const initialRow: MediaTransferRow = {
      transfer_id: transferId,
      message_id: params.messageId,
      direction: 'upload',
      local_path: params.localUri,
      remote_url: null,
      bytes_transferred: 0,
      total_bytes: totalBytes,
      status: 'uploading',
      updated_at: Date.now(),
    };
    await this.repo.upsertMediaTransfer(initialRow);

    const task = this.storage.startEncryptedMediaUpload({
      storagePath,
      encryptedBytes,
      contentType: 'application/octet-stream',
    });

    task.onProgress((transferred, total) => {
      const safeTotal = Math.max(1, total || totalBytes);
      const pct = Math.min(100, Math.round((transferred / safeTotal) * 100));
      params.onProgress?.(pct, transferred, safeTotal);
      void this.repo.upsertMediaTransfer({
        ...initialRow,
        bytes_transferred: transferred,
        total_bytes: safeTotal,
        status: 'uploading',
        updated_at: Date.now(),
      });
    });

    try {
      const downloadUrl = await task.waitForDownloadUrl();
      await this.repo.upsertMediaTransfer({
        ...initialRow,
        remote_url: downloadUrl,
        bytes_transferred: totalBytes,
        total_bytes: totalBytes,
        status: 'completed',
        updated_at: Date.now(),
      });
      return {
        transferId,
        storagePath,
        downloadUrl,
        mediaIvB64: ivB64,
        totalBytes,
      };
    } catch (err) {
      await this.repo.upsertMediaTransfer({
        ...initialRow,
        status: 'failed',
        updated_at: Date.now(),
      });
      throw err;
    }
  }
}

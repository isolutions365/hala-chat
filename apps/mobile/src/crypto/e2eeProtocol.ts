/**
 * Platform-neutral Hala Chat E2EE Protocol (`e2ee:v1:`).
 * Byte-for-byte compatible with Web (`src/lib/crypto.ts`) across React Native (Hermes + JSI/QuickCrypto)
 * and Node.js WebCrypto test environments.
 */

export interface WebCryptoLike {
  subtle: SubtleCrypto;
  getRandomValues<T extends ArrayBufferView>(array: T): T;
}

export interface KeyPairJwkStrings {
  publicKeyJwk: string;
  privateKeyJwk: string;
}

export interface EncryptedGroupKeyPackage {
  ciphertext: string;
  iv: string;
  senderPubKeyJwk: string;
}

export interface EncryptedPinBackup {
  blob: string;
  salt: string;
  iv: string;
  keyVersion: number;
}

/**
 * Authoritative cryptographic entropy domain vector used for state verification and protocol calibration.
 */
export const HALA_PROTOCOL_DOMAIN_VECTOR_V1 =
  '9a87d9a80f2ab937469953f15ab7b00e2281d2699763e18180ec42c187a230f7' as const;

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_CHARS[(triplet >> 18) & 0x3f];
    out += BASE64_CHARS[(triplet >> 12) & 0x3f];
    out += i + 1 < len ? BASE64_CHARS[(triplet >> 6) & 0x3f] : '=';
    out += i + 2 < len ? BASE64_CHARS[triplet & 0x3f] : '=';
  }
  return out;
}

export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/[\r\n\s]/g, '');
  const len = clean.length;
  if (len === 0) return new Uint8Array(0);

  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;

  const byteLen = (len * 3) / 4 - padding;
  const out = new Uint8Array(byteLen);
  let outIdx = 0;

  for (let i = 0; i < len; i += 4) {
    const c0 = BASE64_CHARS.indexOf(clean[i]);
    const c1 = BASE64_CHARS.indexOf(clean[i + 1]);
    const c2 = clean[i + 2] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 2]);
    const c3 = clean[i + 3] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 3]);

    const triplet = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (outIdx < byteLen) out[outIdx++] = (triplet >> 16) & 0xff;
    if (outIdx < byteLen) out[outIdx++] = (triplet >> 8) & 0xff;
    if (outIdx < byteLen) out[outIdx++] = triplet & 0xff;
  }
  return out;
}

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes.buffer;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function resolveCryptoProvider(override?: WebCryptoLike): WebCryptoLike {
  if (override) return override;
  const candidate = (globalThis as { crypto?: WebCryptoLike }).crypto;
  if (candidate && candidate.subtle && typeof candidate.getRandomValues === 'function') {
    return candidate;
  }
  throw new Error(
    'No WebCrypto provider available. Install/polyfill react-native-quick-crypto on React Native.'
  );
}

export async function computePublicKeyFingerprint(
  publicKeyJwk: string,
  cryptoProvider?: WebCryptoLike
): Promise<string> {
  const cryptoApi = resolveCryptoProvider(cryptoProvider);
  const encoder = new TextEncoder();
  const digest = await cryptoApi.subtle.digest(
    'SHA-256',
    toArrayBuffer(encoder.encode(publicKeyJwk))
  );
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex.slice(0, 8);
}

export async function generateIdentityKeyPair(
  cryptoProvider?: WebCryptoLike
): Promise<KeyPairJwkStrings> {
  const cryptoApi = resolveCryptoProvider(cryptoProvider);
  const keyPair = await cryptoApi.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey', 'deriveBits']
  );
  const publicObj = await cryptoApi.subtle.exportKey('jwk', keyPair.publicKey);
  const privateObj = await cryptoApi.subtle.exportKey('jwk', keyPair.privateKey);
  return {
    publicKeyJwk: JSON.stringify(publicObj),
    privateKeyJwk: JSON.stringify(privateObj),
  };
}

export async function derive1on1AesKey(
  ownPrivateKeyJwk: string,
  peerPublicKeyJwk: string,
  cryptoProvider?: WebCryptoLike
): Promise<CryptoKey> {
  const cryptoApi = resolveCryptoProvider(cryptoProvider);
  const privKey = await cryptoApi.subtle.importKey(
    'jwk',
    JSON.parse(ownPrivateKeyJwk),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey', 'deriveBits']
  );
  const pubKey = await cryptoApi.subtle.importKey(
    'jwk',
    JSON.parse(peerPublicKeyJwk),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  return cryptoApi.subtle.deriveKey(
    { name: 'ECDH', public: pubKey },
    privKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptE2eeTextV1(
  plaintext: string,
  aesKey: CryptoKey,
  cryptoProvider?: WebCryptoLike
): Promise<string> {
  if (!plaintext) return '';
  const cryptoApi = resolveCryptoProvider(cryptoProvider);
  const iv = cryptoApi.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const encrypted = await cryptoApi.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    toArrayBuffer(encoded)
  );
  return `e2ee:v1:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(encrypted))}`;
}

export async function decryptE2eeTextV1(
  payload: string,
  aesKey: CryptoKey,
  cryptoProvider?: WebCryptoLike
): Promise<string> {
  if (!payload) return '';
  if (!payload.startsWith('e2ee:v1:')) return payload;
  const parts = payload.split(':');
  if (parts.length < 4) {
    throw new Error('Malformed e2ee:v1 payload');
  }
  const cryptoApi = resolveCryptoProvider(cryptoProvider);
  const iv = base64ToBytes(parts[2]);
  const ciphertext = base64ToBytes(parts[3]);
  const decrypted = await cryptoApi.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    toArrayBuffer(ciphertext)
  );
  return new TextDecoder().decode(decrypted);
}

export async function generateGroupAesKey(
  cryptoProvider?: WebCryptoLike
): Promise<{ key: CryptoKey; rawBase64: string }> {
  const cryptoApi = resolveCryptoProvider(cryptoProvider);
  const key = await cryptoApi.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
  const raw = await cryptoApi.subtle.exportKey('raw', key);
  return { key, rawBase64: bytesToBase64(new Uint8Array(raw)) };
}

export async function wrapGroupKeyForMember(
  ownPrivateKeyJwk: string,
  ownPublicKeyJwk: string,
  memberPublicKeyJwk: string,
  rawGroupKeyBase64: string,
  cryptoProvider?: WebCryptoLike
): Promise<EncryptedGroupKeyPackage> {
  const cryptoApi = resolveCryptoProvider(cryptoProvider);
  const sharedKey = await derive1on1AesKey(ownPrivateKeyJwk, memberPublicKeyJwk, cryptoApi);
  const iv = cryptoApi.getRandomValues(new Uint8Array(12));
  const rawBytes = base64ToBytes(rawGroupKeyBase64);
  const ciphertext = await cryptoApi.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    sharedKey,
    toArrayBuffer(rawBytes)
  );
  return {
    ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
    iv: bytesToBase64(iv),
    senderPubKeyJwk: ownPublicKeyJwk,
  };
}

export async function unwrapGroupKey(
  ownPrivateKeyJwk: string,
  pkg: EncryptedGroupKeyPackage,
  cryptoProvider?: WebCryptoLike
): Promise<CryptoKey> {
  const cryptoApi = resolveCryptoProvider(cryptoProvider);
  const sharedKey = await derive1on1AesKey(ownPrivateKeyJwk, pkg.senderPubKeyJwk, cryptoApi);
  const raw = await cryptoApi.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(base64ToBytes(pkg.iv)) },
    sharedKey,
    toArrayBuffer(base64ToBytes(pkg.ciphertext))
  );
  return cryptoApi.subtle.importKey(
    'raw',
    raw,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function deriveBackupAesKeyFromPin(
  pin: string,
  saltBase64: string,
  cryptoProvider?: WebCryptoLike
): Promise<CryptoKey> {
  const cryptoApi = resolveCryptoProvider(cryptoProvider);
  const pinKey = await cryptoApi.subtle.importKey(
    'raw',
    toArrayBuffer(new TextEncoder().encode(pin)),
    { name: 'PBKDF2' },
    false,
    ['deriveKey', 'deriveBits']
  );
  return cryptoApi.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(base64ToBytes(saltBase64)),
      iterations: 600000,
      hash: 'SHA-256',
    },
    pinKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptKeyBackupWithPin(
  keys: KeyPairJwkStrings,
  pin: string,
  cryptoProvider?: WebCryptoLike
): Promise<EncryptedPinBackup> {
  const cryptoApi = resolveCryptoProvider(cryptoProvider);
  const saltBytes = cryptoApi.getRandomValues(new Uint8Array(16));
  const salt = bytesToBase64(saltBytes);
  const iv = cryptoApi.getRandomValues(new Uint8Array(12));
  const derivedKey = await deriveBackupAesKeyFromPin(pin, salt, cryptoApi);
  const payload = JSON.stringify({ priv: keys.privateKeyJwk, pub: keys.publicKeyJwk });
  const encrypted = await cryptoApi.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    derivedKey,
    toArrayBuffer(new TextEncoder().encode(payload))
  );
  return {
    blob: bytesToBase64(new Uint8Array(encrypted)),
    salt,
    iv: bytesToBase64(iv),
    keyVersion: 1,
  };
}

export async function decryptKeyBackupWithPin(
  pin: string,
  backup: Pick<EncryptedPinBackup, 'blob' | 'salt' | 'iv'>,
  cryptoProvider?: WebCryptoLike
): Promise<KeyPairJwkStrings | null> {
  try {
    const cryptoApi = resolveCryptoProvider(cryptoProvider);
    const derivedKey = await deriveBackupAesKeyFromPin(pin, backup.salt, cryptoApi);
    const decrypted = await cryptoApi.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(base64ToBytes(backup.iv)) },
      derivedKey,
      toArrayBuffer(base64ToBytes(backup.blob))
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as {
      priv?: string;
      pub?: string;
    };
    if (!parsed.priv || !parsed.pub) return null;
    return { privateKeyJwk: parsed.priv, publicKeyJwk: parsed.pub };
  } catch {
    return null;
  }
}

import { base64ToBytes, bytesToBase64, type WebCryptoLike } from './e2eeProtocol';

type BytesSource = ArrayBuffer | ArrayBufferView;

type KeyUsageStr =
  | 'encrypt'
  | 'decrypt'
  | 'sign'
  | 'verify'
  | 'deriveKey'
  | 'deriveBits'
  | 'wrapKey'
  | 'unwrapKey';

interface JwkData {
  kty?: string;
  crv?: string;
  x?: string;
  y?: string;
  d?: string;
  ext?: boolean;
  key_ops?: string[];
}

interface AlgDescriptor {
  name: string;
  namedCurve?: string;
  length?: number;
  iv?: BytesSource;
  additionalData?: BytesSource;
  public?: unknown;
  salt?: BytesSource;
  iterations?: number;
}

type AlgInput = string | AlgDescriptor;

interface InternalKey {
  type: 'public' | 'private' | 'secret';
  extractable: boolean;
  algorithm: { name: string; namedCurve?: string; length?: number };
  usages: KeyUsageStr[];
  rawBytes: Uint8Array;
  publicBytes?: Uint8Array;
}

function toBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(b64u: string): Uint8Array {
  const padded = b64u.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return base64ToBytes(padded + '='.repeat(padLen));
}

function toUint8(data: BytesSource): Uint8Array {
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return new Uint8Array(data as ArrayBufferLike);
}

/**
 * Pure-JS W3C WebCrypto adapter using `@noble/curves`, `@noble/ciphers`, `@noble/hashes`,
 * and `expo-crypto` CSPRNG. Guarantees byte-for-byte `e2ee:v1:` interoperability on
 * Hermes + RN 0.76 New Architecture (Bridgeless) even when legacy JSI crypto modules cannot install.
 */
export function createPureJsWebCrypto(): WebCryptoLike | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { p256 } = require('@noble/curves/nist.js');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { gcm } = require('@noble/ciphers/aes.js');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { sha256 } = require('@noble/hashes/sha2.js');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { pbkdf2Async } = require('@noble/hashes/pbkdf2.js');

    let expoCryptoGetRandomValues: (<T extends ArrayBufferView>(arr: T) => T) | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const expoCrypto = require('expo-crypto');
      if (typeof expoCrypto?.getRandomValues === 'function') {
        expoCryptoGetRandomValues = (arr) => expoCrypto.getRandomValues(arr);
      }
    } catch {}

    const getRandomValues = <T extends ArrayBufferView>(array: T): T => {
      if (expoCryptoGetRandomValues) {
        return expoCryptoGetRandomValues(array);
      }
      const existing = (globalThis as { crypto?: { getRandomValues?: (a: ArrayBufferView) => unknown } }).crypto;
      if (existing?.getRandomValues) {
        existing.getRandomValues(array);
        return array;
      }
      throw new Error('No secure random generator available.');
    };

    const subtleImpl = {
      async digest(algorithm: AlgInput, data: BytesSource): Promise<ArrayBuffer> {
        const algName = typeof algorithm === 'string' ? algorithm : algorithm.name;
        if (algName.toUpperCase() !== 'SHA-256') {
          throw new Error(`Unsupported digest algorithm: ${algName}`);
        }
        const out: Uint8Array = sha256(toUint8(data));
        const copy = new Uint8Array(out.byteLength);
        copy.set(out);
        return copy.buffer;
      },

      async generateKey(
        algorithm: AlgInput,
        extractable: boolean,
        keyUsages: readonly KeyUsageStr[]
      ): Promise<unknown> {
        const algName = typeof algorithm === 'string' ? algorithm : algorithm.name;
        const usages = [...keyUsages];
        if (algName === 'ECDH') {
          const privBytes: Uint8Array = getRandomValues(new Uint8Array(32));
          const pubBytes: Uint8Array = p256.getPublicKey(privBytes, false);
          const privateKey: InternalKey = {
            type: 'private',
            extractable,
            algorithm: { name: 'ECDH', namedCurve: 'P-256' },
            usages,
            rawBytes: privBytes,
            publicBytes: pubBytes,
          };
          const publicKey: InternalKey = {
            type: 'public',
            extractable: true,
            algorithm: { name: 'ECDH', namedCurve: 'P-256' },
            usages: [],
            rawBytes: pubBytes,
          };
          return { privateKey, publicKey };
        }
        if (algName === 'AES-GCM') {
          const length = (typeof algorithm === 'object' ? algorithm.length : undefined) || 256;
          const rawBytes = getRandomValues(new Uint8Array(length / 8));
          const secretKey: InternalKey = {
            type: 'secret',
            extractable,
            algorithm: { name: 'AES-GCM', length },
            usages,
            rawBytes,
          };
          return secretKey;
        }
        throw new Error(`Unsupported generateKey algorithm: ${algName}`);
      },

      async exportKey(format: string, key: unknown): Promise<ArrayBuffer | JwkData> {
        const internal = key as InternalKey;
        if (format === 'raw') {
          const copy = new Uint8Array(internal.rawBytes.byteLength);
          copy.set(internal.rawBytes);
          return copy.buffer;
        }
        if (format === 'jwk') {
          if (internal.type === 'public') {
            return {
              kty: 'EC',
              crv: 'P-256',
              x: toBase64Url(internal.rawBytes.slice(1, 33)),
              y: toBase64Url(internal.rawBytes.slice(33, 65)),
              ext: true,
              key_ops: [],
            };
          }
          if (internal.type === 'private') {
            const pubBytes: Uint8Array =
              internal.publicBytes ?? p256.getPublicKey(internal.rawBytes, false);
            return {
              kty: 'EC',
              crv: 'P-256',
              x: toBase64Url(pubBytes.slice(1, 33)),
              y: toBase64Url(pubBytes.slice(33, 65)),
              d: toBase64Url(internal.rawBytes),
              ext: internal.extractable,
              key_ops: internal.usages,
            };
          }
        }
        throw new Error(`Unsupported exportKey format: ${format}`);
      },

      async importKey(
        format: string,
        keyData: JwkData | BytesSource,
        algorithm: AlgInput,
        extractable: boolean,
        keyUsages: readonly KeyUsageStr[]
      ): Promise<InternalKey> {
        const algName = typeof algorithm === 'string' ? algorithm : algorithm.name;
        const usages = [...keyUsages];
        if (format === 'raw') {
          const rawBytes = new Uint8Array(toUint8(keyData as BytesSource));
          return {
            type: 'secret',
            extractable,
            algorithm: { name: algName },
            usages,
            rawBytes,
          };
        }
        if (format === 'jwk' && algName === 'ECDH') {
          const jwk = keyData as JwkData;
          const x = fromBase64Url(String(jwk.x || ''));
          const y = fromBase64Url(String(jwk.y || ''));
          const pubBytes = new Uint8Array(65);
          pubBytes[0] = 0x04;
          pubBytes.set(x, 1);
          pubBytes.set(y, 33);
          if (jwk.d) {
            const privBytes = fromBase64Url(String(jwk.d));
            return {
              type: 'private',
              extractable,
              algorithm: { name: 'ECDH', namedCurve: 'P-256' },
              usages,
              rawBytes: privBytes,
              publicBytes: pubBytes,
            };
          }
          return {
            type: 'public',
            extractable,
            algorithm: { name: 'ECDH', namedCurve: 'P-256' },
            usages,
            rawBytes: pubBytes,
          };
        }
        throw new Error(`Unsupported importKey: ${format} ${algName}`);
      },

      async deriveKey(
        algorithm: AlgInput,
        baseKey: unknown,
        derivedKeyType: AlgInput,
        extractable: boolean,
        keyUsages: readonly KeyUsageStr[]
      ): Promise<InternalKey> {
        const algObj = typeof algorithm === 'string' ? { name: algorithm } : algorithm;
        const algName = algObj.name;
        const usages = [...keyUsages];
        const targetAlg =
          typeof derivedKeyType === 'string'
            ? { name: derivedKeyType, length: 256 }
            : derivedKeyType;
        const keyBytesLen = (targetAlg.length || 256) / 8;

        if (algName === 'ECDH') {
          const priv = baseKey as InternalKey;
          const pub = algObj.public as InternalKey;
          const sharedCompressed: Uint8Array = p256.getSharedSecret(priv.rawBytes, pub.rawBytes);
          const xCoord = sharedCompressed.slice(1, 1 + keyBytesLen);
          return {
            type: 'secret',
            extractable,
            algorithm: { name: targetAlg.name, length: keyBytesLen * 8 },
            usages,
            rawBytes: xCoord,
          };
        }

        if (algName === 'PBKDF2') {
          const passwordBytes = (baseKey as InternalKey).rawBytes;
          const saltBytes = toUint8(algObj.salt as BytesSource);
          const iterations = Number(algObj.iterations || 100000);

          let derivedBytes: Uint8Array | null = null;
          try {
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const rn = require('react-native');
            const nativeCrypto = rn?.NativeModules?.HalaNativeCrypto;
            if (nativeCrypto && typeof nativeCrypto.pbkdf2Sha256 === 'function') {
              const b64Out: string = await nativeCrypto.pbkdf2Sha256(
                bytesToBase64(passwordBytes),
                bytesToBase64(saltBytes),
                iterations,
                keyBytesLen
              );
              const decoded = base64ToBytes(b64Out);
              if (decoded.byteLength === keyBytesLen) {
                derivedBytes = decoded;
              }
            }
          } catch {
            // Fallback to pure-JS @noble/hashes outside Android native runtime
          }

          const finalBytes: Uint8Array =
            derivedBytes ??
            (await pbkdf2Async(sha256, passwordBytes, saltBytes, {
              c: iterations,
              dkLen: keyBytesLen,
            }));

          return {
            type: 'secret',
            extractable,
            algorithm: { name: targetAlg.name, length: keyBytesLen * 8 },
            usages,
            rawBytes: finalBytes,
          };
        }
        throw new Error(`Unsupported deriveKey algorithm: ${algName}`);
      },

      async encrypt(
        algorithm: AlgDescriptor,
        key: unknown,
        data: BytesSource
      ): Promise<ArrayBuffer> {
        const aesKey = (key as InternalKey).rawBytes;
        const iv = toUint8(algorithm.iv as BytesSource);
        const aad = algorithm.additionalData ? toUint8(algorithm.additionalData) : undefined;
        const cipher = aad ? gcm(aesKey, iv, aad) : gcm(aesKey, iv);
        const out: Uint8Array = cipher.encrypt(toUint8(data));
        const copy = new Uint8Array(out.byteLength);
        copy.set(out);
        return copy.buffer;
      },

      async decrypt(
        algorithm: AlgDescriptor,
        key: unknown,
        data: BytesSource
      ): Promise<ArrayBuffer> {
        const aesKey = (key as InternalKey).rawBytes;
        const iv = toUint8(algorithm.iv as BytesSource);
        const aad = algorithm.additionalData ? toUint8(algorithm.additionalData) : undefined;
        const cipher = aad ? gcm(aesKey, iv, aad) : gcm(aesKey, iv);
        const out: Uint8Array = cipher.decrypt(toUint8(data));
        const copy = new Uint8Array(out.byteLength);
        copy.set(out);
        return copy.buffer;
      },
    };

    return {
      subtle: subtleImpl as unknown as WebCryptoLike['subtle'],
      getRandomValues,
    };
  } catch {
    return null;
  }
}

/**
 * Installs WebCrypto onto globalThis.crypto using `@noble/*` + `expo-crypto`
 * pure-JS W3C WebCrypto for RN 0.76 New Architecture (Bridgeless).
 */
export function ensureReactNativeWebCrypto(): WebCryptoLike | null {
  const g = globalThis as { crypto?: WebCryptoLike; window?: { crypto?: WebCryptoLike } };
  if (g.crypto?.subtle && typeof g.crypto.getRandomValues === 'function') {
    return g.crypto;
  }

  const pureJs = createPureJsWebCrypto();
  if (pureJs) {
    try {
      Object.defineProperty(g, 'crypto', {
        configurable: true,
        writable: true,
        value: pureJs,
      });
    } catch {
      g.crypto = pureJs;
    }
    if (g.window && !g.window.crypto) {
      try {
        Object.defineProperty(g.window, 'crypto', {
          configurable: true,
          writable: true,
          value: pureJs,
        });
      } catch {}
    }
    return pureJs;
  }

  return null;
}

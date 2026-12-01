import {
  computePublicKeyFingerprint,
  decryptKeyBackupWithPin,
  encryptKeyBackupWithPin,
  generateIdentityKeyPair,
  type EncryptedPinBackup,
  type KeyPairJwkStrings,
  type WebCryptoLike,
} from '../crypto/e2eeProtocol';
import type { LocalChatRepository } from '../storage/sqliteRepo';

export interface MobileAuthUser {
  uid: string;
  phoneNumber: string | null;
  email: string | null;
  emailVerified: boolean;
}

export interface PhoneConfirmationHandle {
  confirm(verificationCode: string): Promise<MobileAuthUser>;
}

export interface MobileUserRecord {
  id: string;
  name: string;
  phone: string;
  avatar_url?: string | null;
  status?: string;
  public_key?: string;
  two_factor?: {
    enabled: boolean;
    recoveryEmail?: string;
  };
  preferred_language?: string;
}

export interface MobileAuthAdapter {
  getCurrentUser(): MobileAuthUser | null;
  onAuthStateChanged(listener: (user: MobileAuthUser | null) => void): () => void;
  signInWithPhoneNumber(e164Phone: string): Promise<PhoneConfirmationHandle>;
  signInWithEmailAndPassword(email: string, password: string): Promise<MobileAuthUser>;
  createUserWithEmailAndPassword(email: string, password: string): Promise<MobileAuthUser>;
  signOut(): Promise<void>;
}

export interface UserProfileStoreAdapter {
  fetchUserDoc(uid: string): Promise<MobileUserRecord | null>;
  publishPublicKey(uid: string, publicKeyJwk: string, fingerprint: string): Promise<void>;
  updateTwoFactorStatus?: (uid: string, enabled: boolean) => Promise<void>;
  updateProfileName?: (uid: string, name: string) => Promise<void>;
}

export interface VaultFunctionsAdapter {
  verifyPin(pin: string): Promise<{ sessionToken: string }>;
  getKeyBackup(sessionToken: string): Promise<EncryptedPinBackup>;
  saveKeyBackup(backup: EncryptedPinBackup): Promise<void>;
  setPin?: (pin: string) => Promise<void>;
  setRecoveryEmail?: (email: string) => Promise<void>;
  startPinReset?: () => Promise<{ email: string }>;
  resetPinWithCode?: (code: string, newPin: string) => Promise<void>;
}

export type KeySetupStatus =
  | { status: 'ready'; keys: KeyPairJwkStrings; fingerprint: string }
  | { status: 'restore_required'; serverPublicKey: string; twoFactorEnabled: boolean }
  | { status: 'key_mismatch'; localPublicKey: string; serverPublicKey: string; twoFactorEnabled: boolean };

export function normalizePhoneToE164(rawPhone: string, defaultDialCode = '+966'): string {
  const trimmed = rawPhone.trim();
  if (!trimmed) {
    throw new Error('Phone number is required.');
  }
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) {
    throw new Error('Invalid phone number length.');
  }
  if (hasPlus) {
    return `+${digits}`;
  }
  const cleanDial = defaultDialCode.startsWith('+') ? defaultDialCode : `+${defaultDialCode}`;
  const dialDigits = cleanDial.replace(/\D/g, '');
  // Handle Saudi / GCC local format starting with 0 (e.g., 05xxxxxxxx -> +9665xxxxxxxx)
  if (digits.startsWith('0')) {
    return `+${dialDigits}${digits.slice(1)}`;
  }
  if (digits.startsWith(dialDigits)) {
    return `+${digits}`;
  }
  return `+${dialDigits}${digits}`;
}

export class MobileAuthService {
  private readonly auth: MobileAuthAdapter;
  private readonly profiles: UserProfileStoreAdapter;
  private readonly vault: VaultFunctionsAdapter;
  private readonly repo: LocalChatRepository;
  private readonly cryptoProvider?: WebCryptoLike;

  constructor(deps: {
    auth: MobileAuthAdapter;
    profiles: UserProfileStoreAdapter;
    vault: VaultFunctionsAdapter;
    repo: LocalChatRepository;
    cryptoProvider?: WebCryptoLike;
  }) {
    this.auth = deps.auth;
    this.profiles = deps.profiles;
    this.vault = deps.vault;
    this.repo = deps.repo;
    this.cryptoProvider = deps.cryptoProvider;
  }

  async sendPhoneOtp(rawPhone: string, dialCode = '+966'): Promise<PhoneConfirmationHandle> {
    const e164 = normalizePhoneToE164(rawPhone, dialCode);
    return this.auth.signInWithPhoneNumber(e164);
  }

  async confirmPhoneOtp(
    confirmation: PhoneConfirmationHandle,
    code: string
  ): Promise<MobileAuthUser> {
    const cleanCode = code.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      throw new Error('Verification code must be 6 digits.');
    }
    return confirmation.confirm(cleanCode);
  }

  async signInEmail(email: string, password: string): Promise<MobileAuthUser> {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Valid email is required.');
    }
    if (password.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }
    return this.auth.signInWithEmailAndPassword(cleanEmail, password);
  }

  /**
   * Mirrors Web ensureUserE2EEKeyPair(uid, false):
   * NEVER silently overwrites a published server public key.
   */
  async reconcileIdentityKeys(uid: string): Promise<KeySetupStatus> {
    const localKeys = await this.repo.loadIdentityKeys(uid);
    const serverProfile = await this.profiles.fetchUserDoc(uid);
    const serverPubKey = serverProfile?.public_key?.trim() || '';
    const twoFactorEnabled = serverProfile?.two_factor?.enabled === true;

    if (localKeys) {
      if (!serverPubKey) {
        const fingerprint = await computePublicKeyFingerprint(
          localKeys.publicKeyJwk,
          this.cryptoProvider
        );
        await this.profiles.publishPublicKey(uid, localKeys.publicKeyJwk, fingerprint);
        return { status: 'ready', keys: localKeys, fingerprint };
      }
      if (serverPubKey !== localKeys.publicKeyJwk) {
        return {
          status: 'key_mismatch',
          localPublicKey: localKeys.publicKeyJwk,
          serverPublicKey: serverPubKey,
          twoFactorEnabled,
        };
      }
      const fingerprint = await computePublicKeyFingerprint(
        localKeys.publicKeyJwk,
        this.cryptoProvider
      );
      return { status: 'ready', keys: localKeys, fingerprint };
    }

    if (serverPubKey) {
      return {
        status: 'restore_required',
        serverPublicKey: serverPubKey,
        twoFactorEnabled,
      };
    }

    const generated = await generateIdentityKeyPair(this.cryptoProvider);
    await this.repo.saveIdentityKeys(uid, generated);
    const fingerprint = await computePublicKeyFingerprint(
      generated.publicKeyJwk,
      this.cryptoProvider
    );
    await this.profiles.publishPublicKey(uid, generated.publicKeyJwk, fingerprint);
    return { status: 'ready', keys: generated, fingerprint };
  }

  /**
   * Explicitly generates a brand-new E2EE keypair and publishes it (when user confirms Start Fresh).
   */
  async startFreshIdentityKeys(uid: string): Promise<{ keys: KeyPairJwkStrings; fingerprint: string }> {
    const generated = await generateIdentityKeyPair(this.cryptoProvider);
    await this.repo.saveIdentityKeys(uid, generated);
    const fingerprint = await computePublicKeyFingerprint(
      generated.publicKeyJwk,
      this.cryptoProvider
    );
    await this.profiles.publishPublicKey(uid, generated.publicKeyJwk, fingerprint);
    return { keys: generated, fingerprint };
  }

  /**
   * Verifies 2FA PIN with Cloud Functions (`verifyPin`), downloads encrypted key backup
   * (`getKeyBackup`), and restores the private key locally with hardware-accelerated PBKDF2 + AES-GCM.
   */
  async verifyPinAndRestoreKeys(
    uid: string,
    pin: string,
    onProgress?: (stage: 'verifying' | 'downloading' | 'decrypting') => void
  ): Promise<{ sessionToken: string; restored: boolean; keys: KeyPairJwkStrings | null }> {
    const cleanPin = pin.trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      throw new Error('PIN must be 6 digits.');
    }
    onProgress?.('verifying');
    const { sessionToken } = await this.vault.verifyPin(cleanPin);
    if (!sessionToken) {
      throw new Error('PIN verification failed.');
    }

    onProgress?.('downloading');
    const backup = await this.vault.getKeyBackup(sessionToken);

    onProgress?.('decrypting');
    const keys = await decryptKeyBackupWithPin(cleanPin, backup, this.cryptoProvider);
    if (!keys) {
      return { sessionToken, restored: false, keys: null };
    }

    await this.repo.saveIdentityKeys(uid, keys);
    return { sessionToken, restored: true, keys };
  }

  async startPinReset(): Promise<{ email: string }> {
    if (!this.vault.startPinReset) {
      throw new Error('PIN reset is unavailable right now.');
    }
    return this.vault.startPinReset();
  }

  async resetPinWithCode(code: string, newPin: string): Promise<void> {
    if (!this.vault.resetPinWithCode) {
      throw new Error('PIN reset is unavailable right now.');
    }
    const cleanCode = code.replace(/\D/g, '');
    const cleanPin = newPin.trim();
    if (cleanCode.length !== 6) {
      throw new Error('Reset code must be 6 digits.');
    }
    if (!/^\d{6}$/.test(cleanPin)) {
      throw new Error('New PIN must be 6 digits.');
    }
    await this.vault.resetPinWithCode(cleanCode, cleanPin);
  }

  async createAndUploadKeyBackup(uid: string, pin: string): Promise<EncryptedPinBackup> {
    const cleanPin = pin.trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      throw new Error('PIN must be 6 digits.');
    }
    let localKeys = await this.repo.loadIdentityKeys(uid);
    if (!localKeys) {
      const fresh = await this.startFreshIdentityKeys(uid);
      localKeys = fresh.keys;
    }
    const backup = await encryptKeyBackupWithPin(localKeys, cleanPin, this.cryptoProvider);
    await this.vault.saveKeyBackup(backup);
    return backup;
  }

  async fetchUserProfile(uid: string): Promise<MobileUserRecord | null> {
    return this.profiles.fetchUserDoc(uid);
  }

  async setupTwoStepPin(uid: string, pin: string): Promise<EncryptedPinBackup> {
    const cleanPin = pin.trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      throw new Error('PIN must be 6 digits.');
    }
    if (/^(\d)\1{5}$/.test(cleanPin) || cleanPin === '123456' || cleanPin === '654321') {
      throw new Error('Please choose a stronger PIN (avoid repeated or sequential digits).');
    }
    if (!this.vault.setPin) {
      throw new Error('PIN setup is unavailable right now.');
    }
    await this.vault.setPin(cleanPin);
    const backup = await this.createAndUploadKeyBackup(uid, cleanPin);
    await this.profiles.updateTwoFactorStatus?.(uid, true);
    return backup;
  }

  async setRecoveryEmail(email: string): Promise<string> {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('Please enter a valid recovery email address.');
    }
    if (!this.vault.setRecoveryEmail) {
      throw new Error('Recovery email setup is unavailable right now.');
    }
    await this.vault.setRecoveryEmail(cleanEmail);
    return cleanEmail;
  }

  async disableTwoStepPin(uid: string): Promise<void> {
    await this.profiles.updateTwoFactorStatus?.(uid, false);
  }

  async logout(): Promise<void> {
    await this.auth.signOut();
  }
}

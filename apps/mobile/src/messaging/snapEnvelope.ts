/**
 * Snap & Ephemeral Envelope Helper (100% compatible with Hala's existing firestore.rules).
 * Encodes View-Once Snaps, timed TTLs, Saudi/Global camera filters, and screenshot alerts
 * inside standard encrypted `caption` / `text` payloads without adding forbidden Firestore keys.
 */

export type SnapFilterId =
  | 'normal'
  | 'riyadh_gold'
  | 'jeddah_sunset'
  | 'desert_noir'
  | 'emerald_glow';

export interface SnapMetadata {
  viewOnce: boolean;
  ttlSec: number;
  filter: SnapFilterId;
  captionText: string;
}

const SNAP_ENVELOPE_PREFIX = 'hala:snap:v1:';

export function encodeSnapCaptionEnvelope(meta: SnapMetadata): string {
  const payload = {
    v: 1,
    vo: Boolean(meta.viewOnce),
    ttl: Math.max(0, Math.min(86400, Math.round(meta.ttlSec))),
    flt: meta.filter || 'normal',
    txt: (meta.captionText || '').slice(0, 1500),
  };
  return `${SNAP_ENVELOPE_PREFIX}${JSON.stringify(payload)}`;
}

export function decodeSnapCaptionEnvelope(decryptedCaption: string): SnapMetadata | null {
  if (!decryptedCaption || !decryptedCaption.startsWith(SNAP_ENVELOPE_PREFIX)) {
    return null;
  }
  try {
    const raw = JSON.parse(decryptedCaption.slice(SNAP_ENVELOPE_PREFIX.length)) as {
      v?: number;
      vo?: boolean;
      ttl?: number;
      flt?: SnapFilterId;
      txt?: string;
    };
    return {
      viewOnce: Boolean(raw.vo),
      ttlSec: typeof raw.ttl === 'number' ? raw.ttl : 0,
      filter: raw.flt || 'normal',
      captionText: raw.txt || '',
    };
  } catch {
    return null;
  }
}

export interface StreakCalculationResult {
  streakCount: number;
  expiresAtMs: number;
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function utcDayKey(epochMs: number): number {
  return Math.floor(epochMs / ONE_DAY_MS);
}

/**
 * Computes Snapchat-style consecutive daily mutual messaging streak (`🔥`)
 * from local message timestamps between `currentUid` and peers.
 */
export function computeDailyStreakFromMessages(
  messages: ReadonlyArray<{ senderId: string; createdAtMs: number }>,
  currentUid: string,
  nowMs = Date.now()
): StreakCalculationResult {
  if (messages.length === 0) {
    return { streakCount: 0, expiresAtMs: 0 };
  }

  const daySenders = new Map<number, { selfSent: boolean; peerSent: boolean; latestMs: number }>();
  for (const msg of messages) {
    if (!Number.isFinite(msg.createdAtMs) || msg.createdAtMs <= 0) continue;
    const day = utcDayKey(msg.createdAtMs);
    const entry = daySenders.get(day) ?? { selfSent: false, peerSent: false, latestMs: 0 };
    if (msg.senderId === currentUid) {
      entry.selfSent = true;
    } else {
      entry.peerSent = true;
    }
    if (msg.createdAtMs > entry.latestMs) {
      entry.latestMs = msg.createdAtMs;
    }
    daySenders.set(day, entry);
  }

  const mutualDays = Array.from(daySenders.entries())
    .filter(([, entry]) => entry.selfSent && entry.peerSent)
    .map(([day, entry]) => ({ day, latestMs: entry.latestMs }))
    .sort((a, b) => b.day - a.day);

  if (mutualDays.length === 0) {
    return { streakCount: 0, expiresAtMs: 0 };
  }

  const today = utcDayKey(nowMs);
  const newestMutualDay = mutualDays[0].day;
  // Streak breaks if more than 1 full UTC day elapsed without mutual activity
  if (today - newestMutualDay > 1) {
    return { streakCount: 0, expiresAtMs: 0 };
  }

  let streakCount = 1;
  let expectedPrevDay = newestMutualDay - 1;
  for (let i = 1; i < mutualDays.length; i += 1) {
    if (mutualDays[i].day === expectedPrevDay) {
      streakCount += 1;
      expectedPrevDay -= 1;
    } else if (mutualDays[i].day < expectedPrevDay) {
      break;
    }
  }

  const expiresAtMs = (newestMutualDay + 2) * ONE_DAY_MS;
  return { streakCount, expiresAtMs };
}

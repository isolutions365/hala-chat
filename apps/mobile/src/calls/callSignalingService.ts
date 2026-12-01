/**
 * Phase 4 VoIP Call & WebRTC Signaling Service (100% compatible with Hala's Web client & firestore.rules).
 */

export type CallMediaType = 'voice' | 'video';

export type CallStatus =
  | 'calling'
  | 'ringing'
  | 'ongoing'
  | 'ended'
  | 'declined'
  | 'missed'
  | 'cancelled';

export interface MobileCallRecord {
  id: string;
  chatId?: string;
  callerId: string;
  callerName: string;
  callerAvatar?: string | null;
  callerPhone?: string;
  calleeId: string;
  calleeName: string;
  calleeAvatar?: string | null;
  calleePhone?: string;
  type: CallMediaType;
  status: CallStatus;
  startedAt: string;
  connectedAt?: string | null;
  endedAt?: string | null;
  durationSeconds?: number;
}

export interface SanitizedSdp {
  type: 'offer' | 'answer' | 'pranswer' | 'rollback';
  sdp: string;
}

export interface SanitizedIceCandidate {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export interface CallSignalPayload {
  id?: string;
  type: 'offer' | 'answer' | 'candidate';
  from: string;
  to: string;
  sdp?: SanitizedSdp;
  candidate?: SanitizedIceCandidate;
  timestamp: string;
}

export interface CallSignalingAdapter {
  createCall(callId: string, docData: MobileCallRecord): Promise<void>;
  updateCall(
    callId: string,
    patch: Partial<Pick<MobileCallRecord, 'status' | 'connectedAt' | 'endedAt' | 'durationSeconds'>>
  ): Promise<void>;
  fetchCallById(callId: string): Promise<MobileCallRecord | null>;
  subscribeToIncomingCalls(
    uid: string,
    onCalls: (calls: MobileCallRecord[]) => void,
    onError?: (err: unknown) => void
  ): () => void;
  subscribeToCall(
    callId: string,
    onCall: (call: MobileCallRecord | null) => void,
    onError?: (err: unknown) => void
  ): () => void;
  sendSignal(callId: string, signal: CallSignalPayload): Promise<void>;
  subscribeToSignals(
    callId: string,
    targetUid: string,
    onSignal: (signal: CallSignalPayload) => void,
    onError?: (err: unknown) => void
  ): () => void;
  cleanupCallSignaling(callId: string): Promise<void>;
  fetchUserCallHistory?(uid: string, limit?: number): Promise<MobileCallRecord[]>;
}

const INCOMING_RING_WINDOW_MS = 60_000;

/**
 * firestore.rules requires `map(d, 'sdp', 2)`: strictly `{ type, sdp }`.
 */
export function sanitizeSdpPayload(raw: {
  type?: string | null;
  sdp?: string | null;
}): SanitizedSdp {
  const sdpType = (raw.type || 'offer') as SanitizedSdp['type'];
  return {
    type: sdpType,
    sdp: String(raw.sdp || ''),
  };
}

/**
 * firestore.rules requires `map(d, 'candidate', 5)`: max 5 keys on candidate map.
 */
export function sanitizeIceCandidatePayload(raw: {
  candidate?: string | null;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}): SanitizedIceCandidate {
  const out: SanitizedIceCandidate = {
    candidate: String(raw.candidate || ''),
  };
  if (raw.sdpMid !== undefined && raw.sdpMid !== null) {
    out.sdpMid = String(raw.sdpMid);
  }
  if (typeof raw.sdpMLineIndex === 'number' && Number.isFinite(raw.sdpMLineIndex)) {
    out.sdpMLineIndex = raw.sdpMLineIndex;
  }
  if (raw.usernameFragment !== undefined && raw.usernameFragment !== null) {
    out.usernameFragment = String(raw.usernameFragment);
  }
  return out;
}

export function selectFreshIncomingCall(
  calls: readonly MobileCallRecord[],
  nowMs = Date.now()
): MobileCallRecord | null {
  const fresh = calls.filter((c) => {
    if (c.status !== 'calling' && c.status !== 'ringing') return false;
    const startedMs = Date.parse(c.startedAt);
    if (Number.isNaN(startedMs)) return false;
    return nowMs - startedMs <= INCOMING_RING_WINDOW_MS;
  });
  if (fresh.length === 0) return null;
  fresh.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  return fresh[0];
}

export class MobileCallSignalingService {
  private readonly adapter: CallSignalingAdapter;

  constructor(adapter: CallSignalingAdapter) {
    this.adapter = adapter;
  }

  async initiateCall(params: {
    callId?: string;
    chatId?: string;
    callerId: string;
    callerName: string;
    callerAvatar?: string | null;
    callerPhone?: string;
    calleeId: string;
    calleeName: string;
    calleeAvatar?: string | null;
    calleePhone?: string;
    type: CallMediaType;
  }): Promise<MobileCallRecord> {
    if (!params.callerId || !params.calleeId || params.callerId === params.calleeId) {
      throw new Error('Caller and callee must be distinct valid users.');
    }
    const callId =
      params.callId || `call_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const record: MobileCallRecord = {
      id: callId,
      callerId: params.callerId.slice(0, 128),
      callerName: (params.callerName || 'Hala User').slice(0, 100),
      calleeId: params.calleeId.slice(0, 128),
      calleeName: (params.calleeName || 'Hala Contact').slice(0, 100),
      type: params.type,
      status: 'calling',
      startedAt: new Date().toISOString().slice(0, 40),
      durationSeconds: 0,
      ...(params.chatId ? { chatId: params.chatId.slice(0, 128) } : {}),
      ...(params.callerAvatar ? { callerAvatar: params.callerAvatar.slice(0, 65000) } : {}),
      ...(params.calleeAvatar ? { calleeAvatar: params.calleeAvatar.slice(0, 65000) } : {}),
      ...(params.callerPhone ? { callerPhone: params.callerPhone.slice(0, 25) } : {}),
      ...(params.calleePhone ? { calleePhone: params.calleePhone.slice(0, 25) } : {}),
    };

    await this.adapter.createCall(callId, record);
    return record;
  }

  async fetchCallById(callId: string): Promise<MobileCallRecord | null> {
    return this.adapter.fetchCallById(callId);
  }

  async markCallRinging(callId: string): Promise<void> {
    await this.adapter.updateCall(callId, {
      status: 'ringing',
    });
  }

  async answerCall(callId: string): Promise<void> {
    await this.adapter.updateCall(callId, {
      status: 'ongoing',
      connectedAt: new Date().toISOString().slice(0, 40),
    });
  }

  async declineCall(callId: string): Promise<void> {
    await this.adapter.updateCall(callId, {
      status: 'declined',
      endedAt: new Date().toISOString().slice(0, 40),
      durationSeconds: 0,
    });
    await this.adapter.cleanupCallSignaling(callId).catch(() => {});
  }

  async endCall(
    callId: string,
    opts?: { currentStatus?: CallStatus; connectedAt?: string | null; markMissed?: boolean }
  ): Promise<void> {
    const endedMs = Date.now();
    const endedAt = new Date(endedMs).toISOString().slice(0, 40);
    let durationSeconds = 0;

    if (opts?.connectedAt) {
      const connMs = Date.parse(opts.connectedAt);
      if (!Number.isNaN(connMs) && endedMs >= connMs) {
        durationSeconds = Math.min(86400, Math.round((endedMs - connMs) / 1000));
      }
    }

    const nextStatus: CallStatus =
      opts?.currentStatus === 'calling' || opts?.currentStatus === 'ringing'
        ? opts?.markMissed
          ? 'missed'
          : 'cancelled'
        : 'ended';

    await this.adapter.updateCall(callId, {
      status: nextStatus,
      endedAt,
      durationSeconds,
    });
    await this.adapter.cleanupCallSignaling(callId).catch(() => {});
  }

  subscribeToIncomingCalls(
    uid: string,
    onIncoming: (call: MobileCallRecord | null) => void,
    onError?: (err: unknown) => void
  ): () => void {
    return this.adapter.subscribeToIncomingCalls(
      uid,
      (calls) => {
        onIncoming(selectFreshIncomingCall(calls));
      },
      onError
    );
  }

  subscribeToCall(
    callId: string,
    onCall: (call: MobileCallRecord | null) => void,
    onError?: (err: unknown) => void
  ): () => void {
    return this.adapter.subscribeToCall(callId, onCall, onError);
  }

  async sendSdpSignal(params: {
    callId: string;
    type: 'offer' | 'answer';
    from: string;
    to: string;
    sdp: { type?: string | null; sdp?: string | null };
  }): Promise<void> {
    const payload: CallSignalPayload = {
      type: params.type,
      from: params.from.slice(0, 128),
      to: params.to.slice(0, 128),
      sdp: sanitizeSdpPayload(params.sdp),
      timestamp: new Date().toISOString().slice(0, 40),
    };
    await this.adapter.sendSignal(params.callId, payload);
  }

  async sendIceCandidate(params: {
    callId: string;
    from: string;
    to: string;
    candidate: {
      candidate?: string | null;
      sdpMid?: string | null;
      sdpMLineIndex?: number | null;
      usernameFragment?: string | null;
    };
  }): Promise<void> {
    const payload: CallSignalPayload = {
      type: 'candidate',
      from: params.from.slice(0, 128),
      to: params.to.slice(0, 128),
      candidate: sanitizeIceCandidatePayload(params.candidate),
      timestamp: new Date().toISOString().slice(0, 40),
    };
    await this.adapter.sendSignal(params.callId, payload);
  }

  subscribeToSignals(
    callId: string,
    ownUid: string,
    onSignal: (signal: CallSignalPayload) => void,
    onError?: (err: unknown) => void
  ): () => void {
    const seenIds = new Set<string>();
    return this.adapter.subscribeToSignals(
      callId,
      ownUid,
      (sig) => {
        if (sig.id) {
          if (seenIds.has(sig.id)) return;
          seenIds.add(sig.id);
        }
        onSignal(sig);
      },
      onError
    );
  }

  async fetchCallHistory(uid: string, limit = 30): Promise<MobileCallRecord[]> {
    if (!this.adapter.fetchUserCallHistory) return [];
    const rows = await this.adapter.fetchUserCallHistory(uid, limit);
    return [...rows].sort((a, b) =>
      String(b.startedAt || '').localeCompare(String(a.startedAt || ''))
    );
  }
}

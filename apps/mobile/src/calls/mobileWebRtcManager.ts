import type { MobileCallSignalingService } from './callSignalingService';

/**
 * React Native WebRTC Session Manager (`react-native-webrtc`).
 * Interoperates 100% with Web's `HalaWebRTCController` (H.264 SDP prioritization,
 * ICE candidate buffering, glare rollback, and `getIceServers` TURN fallback).
 */

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface MediaTrackLike {
  id: string;
  kind: 'audio' | 'video';
  enabled: boolean;
  stop(): void;
  _switchCamera?: () => void;
}

export interface MediaStreamLike {
  id?: string;
  toURL?: () => string;
  getTracks(): MediaTrackLike[];
  getAudioTracks(): MediaTrackLike[];
  getVideoTracks(): MediaTrackLike[];
  addTrack?(track: MediaTrackLike): void;
}

export interface PeerConnectionLike {
  signalingState: string;
  connectionState?: string;
  iceConnectionState: string;
  remoteDescription: { type?: string; sdp?: string } | null;
  onicecandidate: ((event: { candidate?: any }) => void) | null;
  ontrack: ((event: { track?: MediaTrackLike; streams?: MediaStreamLike[] }) => void) | null;
  onconnectionstatechange: (() => void) | null;
  oniceconnectionstatechange: (() => void) | null;
  addTrack(track: MediaTrackLike, stream: MediaStreamLike): void;
  createOffer(opts?: { offerToReceiveAudio?: boolean; offerToReceiveVideo?: boolean }): Promise<{
    type: string;
    sdp?: string;
  }>;
  createAnswer(): Promise<{ type: string; sdp?: string }>;
  setLocalDescription(desc: { type: string; sdp?: string }): Promise<void>;
  setRemoteDescription(desc: { type: string; sdp?: string }): Promise<void>;
  addIceCandidate(cand: any): Promise<void>;
  close(): void;
}

export interface WebRtcRuntimeAdapter {
  createPeerConnection(config: {
    iceServers: IceServerConfig[];
    iceCandidatePoolSize?: number;
  }): PeerConnectionLike;
  createMediaStream(tracks?: MediaTrackLike[]): MediaStreamLike;
  getUserMedia(constraints: {
    audio: boolean | Record<string, unknown>;
    video: boolean | Record<string, unknown>;
  }): Promise<MediaStreamLike>;
  setSpeakerphoneOn?(enabled: boolean): void;
}

export const FALLBACK_ICE_SERVERS: IceServerConfig[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  {
    urls: [
      'turn:openrelay.metered.ca:80',
      'turn:openrelay.metered.ca:443',
      'turn:openrelay.metered.ca:443?transport=tcp',
    ],
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
];

export function prioritizeH264InSdp(sdp: string): string {
  const lines = sdp.split('\r\n');
  const videoLineIdx = lines.findIndex((line) => line.startsWith('m=video'));
  if (videoLineIdx === -1) return sdp;

  const mLine = lines[videoLineIdx];
  const parts = mLine.split(' ');
  const payloads = parts.slice(3);
  const h264Payloads: string[] = [];

  for (const line of lines) {
    if (line.startsWith('a=rtpmap:') && line.toLowerCase().includes('h264')) {
      const payload = line.split(':')[1]?.split(' ')[0];
      if (payload) h264Payloads.push(payload);
    }
  }
  if (h264Payloads.length === 0) return sdp;

  const otherPayloads = payloads.filter((p) => !h264Payloads.includes(p));
  lines[videoLineIdx] = `${parts.slice(0, 3).join(' ')} ${[...h264Payloads, ...otherPayloads].join(' ')}`;
  return lines.join('\r\n');
}

export function resolveNativeWebRtcAdapter(): WebRtcRuntimeAdapter | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const wrtc = require('react-native-webrtc');
    if (!wrtc?.RTCPeerConnection || !wrtc?.mediaDevices) return null;
    return {
      createPeerConnection: (cfg) => new wrtc.RTCPeerConnection(cfg),
      createMediaStream: (tracks = []) => new wrtc.MediaStream(tracks),
      getUserMedia: (constraints) => wrtc.mediaDevices.getUserMedia(constraints),
    };
  } catch {
    return null;
  }
}

export interface MobileWebRtcOptions {
  callId: string;
  currentUserId: string;
  targetUserId: string;
  isVideo: boolean;
  signaling: MobileCallSignalingService;
  fetchIceServers?: () => Promise<IceServerConfig[]>;
  runtime?: WebRtcRuntimeAdapter | null;
  onLocalStream?: (stream: MediaStreamLike) => void;
  onRemoteStream?: (stream: MediaStreamLike) => void;
  onConnectionStateChange?: (state: string) => void;
  onIceConnectionStateChange?: (state: string) => void;
  onError?: (err: Error) => void;
}

export class MobileWebRtcManager {
  private readonly options: MobileWebRtcOptions;
  private readonly runtime: WebRtcRuntimeAdapter | null;
  private pc: PeerConnectionLike | null = null;
  private localStream: MediaStreamLike | null = null;
  private remoteStream: MediaStreamLike | null = null;
  private signalingUnsub: (() => void) | null = null;
  private pendingCandidates: any[] = [];
  private isCaller = false;
  private isClosed = false;

  constructor(options: MobileWebRtcOptions) {
    this.options = options;
    this.runtime =
      options.runtime !== undefined ? options.runtime : resolveNativeWebRtcAdapter();
  }

  isWebRtcAvailable(): boolean {
    return Boolean(this.runtime);
  }

  async start(isCaller: boolean): Promise<MediaStreamLike | null> {
    this.isCaller = isCaller;
    if (!this.runtime) {
      return null;
    }

    const iceServers =
      (await this.options.fetchIceServers?.().catch(() => null)) || FALLBACK_ICE_SERVERS;

    try {
      this.localStream = await this.runtime.getUserMedia({
        audio: true,
        video: this.options.isVideo
          ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }
          : false,
      });
      this.options.onLocalStream?.(this.localStream);
    } catch (err) {
      this.options.onError?.(
        err instanceof Error ? err : new Error('Microphone/Camera permission failed.')
      );
      return null;
    }

    this.pc = this.runtime.createPeerConnection({
      iceServers,
      iceCandidatePoolSize: 8,
    });
    this.remoteStream = this.runtime.createMediaStream();

    for (const track of this.localStream.getTracks()) {
      this.pc.addTrack(track, this.localStream);
    }

    this.pc.ontrack = (event) => {
      if (!this.runtime) return;
      if (event.streams && event.streams[0]) {
        this.remoteStream = event.streams[0];
      } else if (event.track && this.remoteStream?.addTrack) {
        this.remoteStream.addTrack(event.track);
      }
      if (this.remoteStream) {
        const cloned = this.runtime.createMediaStream(this.remoteStream.getTracks());
        this.remoteStream = cloned;
        this.options.onRemoteStream?.(cloned);
      }
    };

    this.pc.onicecandidate = (event) => {
      if (!event.candidate || this.isClosed) return;
      const raw =
        typeof event.candidate.toJSON === 'function'
          ? event.candidate.toJSON()
          : event.candidate;
      void this.options.signaling
        .sendIceCandidate({
          callId: this.options.callId,
          from: this.options.currentUserId,
          to: this.options.targetUserId,
          candidate: raw,
        })
        .catch(() => {});
    };

    this.pc.onconnectionstatechange = () => {
      if (this.pc?.connectionState) {
        this.options.onConnectionStateChange?.(this.pc.connectionState);
      }
    };

    this.pc.oniceconnectionstatechange = () => {
      if (this.pc?.iceConnectionState) {
        this.options.onIceConnectionStateChange?.(this.pc.iceConnectionState);
      }
    };

    this.signalingUnsub = this.options.signaling.subscribeToSignals(
      this.options.callId,
      this.options.currentUserId,
      (signal) => {
        void this.handleIncomingSignal(signal);
      }
    );

    if (isCaller) {
      await this.createAndSendOffer();
    }

    return this.localStream;
  }

  private async handleIncomingSignal(signal: {
    type: 'offer' | 'answer' | 'candidate';
    sdp?: { type: string; sdp: string };
    candidate?: any;
  }): Promise<void> {
    if (!this.pc || this.isClosed) return;

    try {
      if (signal.type === 'offer' && !this.isCaller && signal.sdp) {
        if (this.pc.signalingState !== 'stable') {
          await Promise.all([
            this.pc.setLocalDescription({ type: 'rollback' }),
            this.pc.setRemoteDescription(signal.sdp),
          ]);
        } else {
          await this.pc.setRemoteDescription(signal.sdp);
        }

        await this.flushPendingCandidates();

        const answer = await this.pc.createAnswer();
        const sdpStr = answer.sdp ? prioritizeH264InSdp(answer.sdp) : answer.sdp;
        const normalizedAnswer = { type: answer.type, sdp: sdpStr };
        await this.pc.setLocalDescription(normalizedAnswer);
        await this.options.signaling.sendSdpSignal({
          callId: this.options.callId,
          type: 'answer',
          from: this.options.currentUserId,
          to: this.options.targetUserId,
          sdp: normalizedAnswer,
        });
      } else if (signal.type === 'answer' && this.isCaller && signal.sdp) {
        if (this.pc.signalingState === 'have-local-offer') {
          await this.pc.setRemoteDescription(signal.sdp);
          await this.flushPendingCandidates();
        }
      } else if (signal.type === 'candidate' && signal.candidate) {
        if (this.pc.remoteDescription?.type) {
          await this.pc.addIceCandidate(signal.candidate);
        } else {
          this.pendingCandidates.push(signal.candidate);
        }
      }
    } catch (err) {
      this.options.onError?.(
        err instanceof Error ? err : new Error('WebRTC signaling exchange failed.')
      );
    }
  }

  private async flushPendingCandidates(): Promise<void> {
    if (!this.pc) return;
    while (this.pendingCandidates.length > 0) {
      const cand = this.pendingCandidates.shift();
      if (cand) {
        await this.pc.addIceCandidate(cand);
      }
    }
  }

  async createAndSendOffer(): Promise<void> {
    if (!this.pc || this.isClosed) return;
    const offer = await this.pc.createOffer({
      offerToReceiveAudio: true,
      offerToReceiveVideo: this.options.isVideo,
    });
    const sdpStr = offer.sdp ? prioritizeH264InSdp(offer.sdp) : offer.sdp;
    const normalizedOffer = { type: offer.type, sdp: sdpStr };
    await this.pc.setLocalDescription(normalizedOffer);
    await this.options.signaling.sendSdpSignal({
      callId: this.options.callId,
      type: 'offer',
      from: this.options.currentUserId,
      to: this.options.targetUserId,
      sdp: normalizedOffer,
    });
  }

  setMicEnabled(enabled: boolean): void {
    this.localStream?.getAudioTracks().forEach((track) => {
      track.enabled = enabled;
    });
  }

  setCameraEnabled(enabled: boolean): void {
    this.localStream?.getVideoTracks().forEach((track) => {
      track.enabled = enabled;
    });
  }

  switchCamera(): void {
    this.localStream?.getVideoTracks().forEach((track) => {
      track._switchCamera?.();
    });
  }

  close(): void {
    this.isClosed = true;
    this.signalingUnsub?.();
    this.signalingUnsub = null;
    this.pendingCandidates = [];
    this.localStream?.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {}
    });
    this.localStream = null;
    try {
      this.pc?.close();
    } catch {}
    this.pc = null;
    this.remoteStream = null;
  }
}

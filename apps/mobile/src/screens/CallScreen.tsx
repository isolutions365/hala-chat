import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import type {
  MobileCallRecord,
  MobileCallSignalingService,
} from '../calls/callSignalingService';
import type { NativeCallKitService } from '../calls/nativeCallKitService';
import {
  MobileWebRtcManager,
  type IceServerConfig,
  type MediaStreamLike,
} from '../calls/mobileWebRtcManager';
import { formatHalaDigits, useHalaTheme } from '../theme/halaTheme';
import {
  HalaEndCallIcon,
  HalaMicIcon,
  HalaSpeakerIcon,
  HalaVideoCallIcon,
} from '../components/HalaIcons';

import type { NotificationPreferences } from '../notifications/notificationPreferences';
import {
  DEFAULT_NOTIFICATION_PREFS,
  resolveCallToneRawName,
  resolveRingbackToneRawName,
} from '../notifications/notificationPreferences';
import {
  startNativeCallRingback,
  startNativeCallRingtone,
  stopNativeCallAudio,
} from '../notifications/nativeNotificationBridge';

interface CallScreenProps {
  uid: string;
  isRtl: boolean;
  initialCall: MobileCallRecord;
  callSignaling: MobileCallSignalingService;
  callKit: NativeCallKitService;
  fetchIceServers: () => Promise<IceServerConfig[]>;
  notifPrefs?: NotificationPreferences;
  onCallFinished: () => void;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function CallScreen({
  uid,
  isRtl,
  initialCall,
  callSignaling,
  callKit,
  fetchIceServers,
  notifPrefs = DEFAULT_NOTIFICATION_PREFS,
  onCallFinished,
}: CallScreenProps): React.JSX.Element {
  const { palette, prefs } = useHalaTheme();
  const isCaller = initialCall.callerId === uid;
  const peerId = isCaller ? initialCall.calleeId : initialCall.callerId;
  const peerName = isCaller ? initialCall.calleeName : initialCall.callerName;
  const isVideo = initialCall.type === 'video';

  const [callState, setCallState] = useState<MobileCallRecord>(initialCall);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(isVideo);
  const [speakerOn, setSpeakerOn] = useState(isVideo);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [connLabel, setConnLabel] = useState<string>(
    initialCall.status === 'calling'
      ? isCaller
        ? isRtl
          ? 'جاري الطلب...'
          : 'Calling...'
        : isRtl
          ? 'مكالمة واردة'
          : 'Incoming Call'
      : initialCall.status === 'ringing'
        ? isCaller
          ? isRtl
            ? 'يرن الآن...'
            : 'Ringing...'
          : isRtl
            ? 'مكالمة واردة'
            : 'Incoming Call'
        : isRtl
          ? 'جاري التوصيل...'
          : 'Connecting...'
  );
  const [localStream, setLocalStream] = useState<MediaStreamLike | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStreamLike | null>(null);

  const rtcRef = useRef<MobileWebRtcManager | null>(null);
  const startedRtcRef = useRef(false);
  const finishedRef = useRef(false);

  const RTCViewComp = useMemo(() => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const wrtc = require('react-native-webrtc') as {
        RTCView?: React.ComponentType<any>;
      };
      return wrtc?.RTCView ?? null;
    } catch {
      return null;
    }
  }, []);

  const cleanupAndExit = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    stopNativeCallAudio();
    rtcRef.current?.close();
    rtcRef.current = null;
    callKit.reportCallEnded(initialCall.id);
    onCallFinished();
  }, [callKit, initialCall.id, onCallFinished]);

  // Watch live call document status (calling -> ringing wake ACK -> ongoing / ended)
  useEffect(() => {
    const unsub = callSignaling.subscribeToCall(initialCall.id, (updated) => {
      if (!updated) {
        cleanupAndExit();
        return;
      }
      setCallState(updated);
      if (isCaller) {
        if (updated.status === 'calling') {
          setConnLabel(isRtl ? 'جاري الطلب...' : 'Calling...');
        } else if (updated.status === 'ringing') {
          setConnLabel(isRtl ? 'يرن الآن...' : 'Ringing...');
        }
      }
      if (
        updated.status === 'ended' ||
        updated.status === 'declined' ||
        updated.status === 'missed' ||
        updated.status === 'cancelled'
      ) {
        cleanupAndExit();
      }
    });
    return () => unsub();
  }, [callSignaling, initialCall.id, isCaller, isRtl, cleanupAndExit]);

  // Play copyright-free Calling / Ringing tones cleanly and stop on answer or exit
  useEffect(() => {
    const status = callState.status;
    if (status === 'calling' || status === 'ringing') {
      if (isCaller) {
        startNativeCallRingback(status, resolveRingbackToneRawName(notifPrefs));
      } else {
        startNativeCallRingtone(resolveCallToneRawName(notifPrefs), notifPrefs.vibrationEnabled);
      }
    } else {
      stopNativeCallAudio();
    }
    return () => {
      stopNativeCallAudio();
    };
  }, [callState.status, isCaller, notifPrefs]);

  // Start WebRTC engine when outgoing caller OR once callee answers ('ongoing')
  useEffect(() => {
    const shouldRunRtc = isCaller || callState.status === 'ongoing';
    if (!shouldRunRtc || startedRtcRef.current) return;
    startedRtcRef.current = true;

    const manager = new MobileWebRtcManager({
      callId: initialCall.id,
      currentUserId: uid,
      targetUserId: peerId,
      isVideo,
      signaling: callSignaling,
      fetchIceServers,
      onLocalStream: (stream) => setLocalStream(stream),
      onRemoteStream: (stream) => setRemoteStream(stream),
      onConnectionStateChange: (state) => {
        if (state === 'connected') {
          setConnLabel(isRtl ? 'متصل • مشفر' : 'Connected • Encrypted');
        } else if (state === 'failed' || state === 'disconnected') {
          setConnLabel(isRtl ? 'إعادة محاولة الاتصال...' : 'Reconnecting...');
        }
      },
      onIceConnectionStateChange: (state) => {
        if (state === 'connected' || state === 'completed') {
          setConnLabel(isRtl ? 'متصل • صوت نقي' : 'Connected • HD Audio');
        }
      },
      onError: (err) => setConnLabel(err.message),
    });

    rtcRef.current = manager;
    void manager.start(isCaller);
  }, [
    isCaller,
    callState.status,
    initialCall.id,
    uid,
    peerId,
    isVideo,
    callSignaling,
    fetchIceServers,
    isRtl,
  ]);

  // Cleanup WebRTC when CallScreen unmounts
  useEffect(() => {
    return () => {
      rtcRef.current?.close();
      rtcRef.current = null;
    };
  }, []);

  // Call timer when ongoing
  useEffect(() => {
    if (callState.status !== 'ongoing') return;
    setConnLabel(isRtl ? 'متصل الآن' : 'Connected');
    const startedMs = callState.connectedAt ? Date.parse(callState.connectedAt) : Date.now();
    const timer = setInterval(() => {
      const diff = Math.max(0, Math.floor((Date.now() - startedMs) / 1000));
      setElapsedSec(diff);
    }, 1000);
    return () => clearInterval(timer);
  }, [callState.status, callState.connectedAt, isRtl]);

  const handleAnswer = useCallback(async () => {
    await callSignaling.answerCall(initialCall.id);
  }, [callSignaling, initialCall.id]);

  const handleDecline = useCallback(async () => {
    await callSignaling.declineCall(initialCall.id);
    cleanupAndExit();
  }, [callSignaling, initialCall.id, cleanupAndExit]);

  const handleHangup = useCallback(async () => {
    await callSignaling.endCall(initialCall.id, {
      currentStatus: callState.status,
      connectedAt: callState.connectedAt,
    });
    cleanupAndExit();
  }, [callSignaling, initialCall.id, callState.status, callState.connectedAt, cleanupAndExit]);

  const toggleMute = useCallback(() => {
    const next = !micMuted;
    setMicMuted(next);
    rtcRef.current?.setMicEnabled(!next);
    callKit.setMuted(initialCall.id, next);
  }, [micMuted, callKit, initialCall.id]);

  const toggleCamera = useCallback(() => {
    const next = !cameraEnabled;
    setCameraEnabled(next);
    rtcRef.current?.setCameraEnabled(next);
  }, [cameraEnabled]);

  const toggleSpeaker = useCallback(() => {
    setSpeakerOn((s) => !s);
  }, []);

  const remoteUrl = remoteStream?.toURL?.();
  const localUrl = localStream?.toURL?.();

  return (
    <View style={styles.container}>
      {isVideo && RTCViewComp && remoteUrl ? (
        <RTCViewComp
          streamURL={remoteUrl}
          style={styles.remoteVideo}
          objectFit="cover"
        />
      ) : (
        <View style={styles.audioCenter}>
          <View style={styles.avatarRing}>
            <Text style={styles.avatarText}>
              {(peerName || 'H').slice(0, 1).toUpperCase()}
            </Text>
          </View>
          <Text style={styles.peerName}>{peerName}</Text>
          <Text style={styles.callStatusText}>
            {callState.status === 'ongoing'
              ? formatHalaDigits(formatDuration(elapsedSec), prefs.numeralStyle)
              : connLabel}
          </Text>
          <Text style={styles.callKindBadge}>
            {isVideo
              ? isRtl
                ? 'مكالمة فيديو مشفرة'
                : 'Encrypted Video Call'
              : isRtl
                ? 'مكالمة صوتية مشفرة'
                : 'Encrypted Voice Call'}
          </Text>
        </View>
      )}

      {isVideo && RTCViewComp && localUrl && cameraEnabled && (
        <View style={styles.localPip}>
          <RTCViewComp
            streamURL={localUrl}
            style={styles.localVideo}
            objectFit="cover"
            mirror
          />
        </View>
      )}

      {!isCaller && (callState.status === 'calling' || callState.status === 'ringing') ? (
        <View style={styles.incomingBar}>
          <TouchableOpacity style={styles.declineBtn} onPress={() => void handleDecline()}>
            <Text style={styles.actionText}>{isRtl ? 'رفض' : 'Decline'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.answerBtn} onPress={() => void handleAnswer()}>
            <Text style={styles.actionText}>{isRtl ? 'رد' : 'Answer'}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.controlsBar}>
          <TouchableOpacity
            style={[styles.ctrlBtn, micMuted && styles.ctrlBtnActive]}
            onPress={toggleMute}
          >
            <HalaMicIcon
              size={20}
              color="#FFFFFF"
              accentColor={palette.gold}
              muted={micMuted}
            />
            <Text style={styles.ctrlLabel}>{isRtl ? 'كتم' : 'Mute'}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.ctrlBtn, speakerOn && styles.ctrlBtnActive]}
            onPress={toggleSpeaker}
          >
            <HalaSpeakerIcon
              size={20}
              color="#FFFFFF"
              accentColor={palette.gold}
              active={speakerOn}
            />
            <Text style={styles.ctrlLabel}>{isRtl ? 'سماعة' : 'Speaker'}</Text>
          </TouchableOpacity>

          {isVideo && (
            <>
              <TouchableOpacity
                style={[styles.ctrlBtn, !cameraEnabled && styles.ctrlBtnActive]}
                onPress={toggleCamera}
              >
                <HalaVideoCallIcon
                  size={20}
                  color={cameraEnabled ? '#FFFFFF' : '#9CA3AF'}
                  accentColor={palette.gold}
                />
                <Text style={styles.ctrlLabel}>{isRtl ? 'كاميرا' : 'Video'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.ctrlBtn}
                onPress={() => rtcRef.current?.switchCamera()}
              >
                <Text style={styles.ctrlIcon}>🔄</Text>
                <Text style={styles.ctrlLabel}>{isRtl ? 'تبديل' : 'Flip'}</Text>
              </TouchableOpacity>
            </>
          )}

          <TouchableOpacity
            style={[
              styles.hangupBtn,
              prefs.endCallStyle === 'circle' && styles.hangupCircle,
              prefs.endCallStyle === 'glass' && styles.hangupGlass,
            ]}
            onPress={() => void handleHangup()}
          >
            <HalaEndCallIcon
              size={20}
              color={prefs.endCallStyle === 'glass' ? '#FB7185' : '#FFFFFF'}
            />
            {prefs.endCallStyle !== 'circle' && (
              <Text
                style={[
                  styles.hangupText,
                  prefs.endCallStyle === 'glass' && { color: '#FB7185' },
                ]}
              >
                {isRtl ? 'إنهاء' : 'End'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A1918',
    justifyContent: 'space-between',
  },
  remoteVideo: {
    ...StyleSheet.absoluteFillObject,
  },
  audioCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  avatarRing: {
    width: 108,
    height: 108,
    borderRadius: 54,
    backgroundColor: '#087F75',
    borderWidth: 3,
    borderColor: '#2DD4BF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: 42,
    fontWeight: '800',
  },
  peerName: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '800',
    textAlign: 'center',
  },
  callStatusText: {
    color: '#5EEAD4',
    fontSize: 16,
    fontWeight: '600',
    marginTop: 8,
  },
  callKindBadge: {
    color: '#9CA3AF',
    fontSize: 12,
    marginTop: 10,
  },
  localPip: {
    position: 'absolute',
    top: 24,
    right: 16,
    width: 104,
    height: 148,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: '#2DD4BF',
  },
  localVideo: {
    flex: 1,
  },
  incomingBar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingBottom: 38,
    paddingHorizontal: 24,
    gap: 16,
  },
  declineBtn: {
    flex: 1,
    backgroundColor: '#DC2626',
    paddingVertical: 16,
    borderRadius: 28,
    alignItems: 'center',
  },
  answerBtn: {
    flex: 1,
    backgroundColor: '#16A34A',
    paddingVertical: 16,
    borderRadius: 28,
    alignItems: 'center',
  },
  actionText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  controlsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: 'rgba(17,24,39,0.85)',
    marginHorizontal: 14,
    marginBottom: 24,
    paddingVertical: 14,
    paddingHorizontal: 10,
    borderRadius: 24,
    gap: 6,
  },
  ctrlBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
  },
  ctrlBtnActive: {
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  ctrlIcon: {
    fontSize: 20,
  },
  ctrlLabel: {
    color: '#E5E7EB',
    fontSize: 10,
    marginTop: 2,
    fontWeight: '600',
  },
  hangupBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#E11D48',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 999,
  },
  hangupCircle: {
    width: 48,
    height: 48,
    paddingHorizontal: 0,
    paddingVertical: 0,
    borderRadius: 24,
  },
  hangupGlass: {
    backgroundColor: 'rgba(225, 29, 72, 0.2)',
    borderWidth: 1,
    borderColor: '#FB7185',
  },
  hangupText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
});

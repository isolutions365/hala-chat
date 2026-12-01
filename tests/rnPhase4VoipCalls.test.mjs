import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  MobileCallSignalingService,
  sanitizeSdpPayload,
  sanitizeIceCandidatePayload,
  selectFreshIncomingCall,
} = await import('../apps/mobile/src/calls/callSignalingService.ts');
const {
  NativeCallKitService,
  toDeterministicCallUuid,
} = await import('../apps/mobile/src/calls/nativeCallKitService.ts');
const {
  MobileWebRtcManager,
  prioritizeH264InSdp,
} = await import('../apps/mobile/src/calls/mobileWebRtcManager.ts');

const FIRESTORE_CALL_ALLOWED_KEYS = new Set([
  'id',
  'chatId',
  'callerId',
  'callerName',
  'callerAvatar',
  'callerPhone',
  'calleeId',
  'calleeName',
  'calleeAvatar',
  'calleePhone',
  'type',
  'status',
  'startedAt',
  'connectedAt',
  'endedAt',
  'durationSeconds',
]);

const FIRESTORE_SIGNAL_ALLOWED_KEYS = new Set([
  'type',
  'from',
  'to',
  'sdp',
  'candidate',
  'timestamp',
]);

function createStrictFirestoreCallBus() {
  const calls = new Map();
  const signals = new Map();
  const callWatchers = new Map();
  const signalWatchers = new Map();
  const incomingWatchers = new Map();

  const notifyCall = (callId) => {
    const doc = calls.get(callId) ?? null;
    for (const cb of callWatchers.get(callId) ?? []) cb(doc);
    if (doc?.calleeId) {
      const list = Array.from(calls.values()).filter(
        (c) => c.calleeId === doc.calleeId && (c.status === 'calling' || c.status === 'ringing')
      );
      for (const cb of incomingWatchers.get(doc.calleeId) ?? []) cb(list);
    }
  };

  const adapter = {
    async createCall(callId, docData) {
      assert.equal(docData.id, callId);
      assert.ok(['calling', 'ringing'].includes(docData.status));
      assert.notEqual(docData.callerId, docData.calleeId);
      assert.ok(['voice', 'video'].includes(docData.type));
      for (const key of Object.keys(docData)) {
        assert.ok(FIRESTORE_CALL_ALLOWED_KEYS.has(key), `Disallowed call key: ${key}`);
      }
      calls.set(callId, { ...docData });
      notifyCall(callId);
    },
    async updateCall(callId, patch) {
      const prev = calls.get(callId);
      assert.ok(prev, `Call ${callId} missing`);
      const allowedPatchKeys = new Set(['status', 'connectedAt', 'endedAt', 'durationSeconds']);
      for (const k of Object.keys(patch)) {
        assert.ok(allowedPatchKeys.has(k), `Cannot mutate ${k} on calls/{id}`);
      }
      if (prev.status === 'calling') {
        assert.ok(['ringing', 'ongoing', 'declined', 'ended', 'missed', 'cancelled'].includes(patch.status));
      } else if (prev.status === 'ringing') {
        assert.ok(['ongoing', 'declined', 'ended', 'missed', 'cancelled'].includes(patch.status));
      } else if (prev.status === 'ongoing') {
        assert.equal(patch.status, 'ended');
      }
      calls.set(callId, { ...prev, ...patch });
      notifyCall(callId);
    },
    async fetchCallById(callId) {
      return calls.get(callId) ?? null;
    },
    subscribeToIncomingCalls(uid, onCalls) {
      const set = incomingWatchers.get(uid) ?? new Set();
      set.add(onCalls);
      incomingWatchers.set(uid, set);
      return () => set.delete(onCalls);
    },
    subscribeToCall(callId, onCall) {
      const set = callWatchers.get(callId) ?? new Set();
      set.add(onCall);
      callWatchers.set(callId, set);
      onCall(calls.get(callId) ?? null);
      return () => set.delete(onCall);
    },
    async sendSignal(callId, signal) {
      for (const key of Object.keys(signal)) {
        assert.ok(FIRESTORE_SIGNAL_ALLOWED_KEYS.has(key), `Disallowed signal key: ${key}`);
      }
      if (signal.sdp) {
        assert.ok(Object.keys(signal.sdp).length <= 2, 'firestore.rules requires map(sdp, 2)');
      }
      if (signal.candidate) {
        assert.ok(
          Object.keys(signal.candidate).length <= 5,
          'firestore.rules requires map(candidate, 5)'
        );
      }
      const list = signals.get(callId) ?? [];
      const stored = { ...signal, id: `sig_${list.length + 1}` };
      list.push(stored);
      signals.set(callId, list);
      for (const entry of signalWatchers.get(callId) ?? []) {
        if (entry.targetUid === stored.to) {
          entry.cb(stored);
        }
      }
    },
    subscribeToSignals(callId, targetUid, onSignal) {
      const set = signalWatchers.get(callId) ?? new Set();
      const entry = { targetUid, cb: onSignal };
      set.add(entry);
      signalWatchers.set(callId, set);
      for (const existing of signals.get(callId) ?? []) {
        if (existing.to === targetUid) onSignal(existing);
      }
      return () => set.delete(entry);
    },
    async cleanupCallSignaling(callId) {
      signals.delete(callId);
    },
  };

  return { adapter, calls, signals };
}

test('SDP & ICE sanitizers enforce firestore.rules map size caps and selectFreshIncomingCall filters stale calls', () => {
  const sdp = sanitizeSdpPayload({
    type: 'offer',
    sdp: 'v=0...',
    extraNoiseField: 'strip-me',
  });
  assert.deepEqual(Object.keys(sdp), ['type', 'sdp']);

  const cand = sanitizeIceCandidatePayload({
    candidate: 'candidate:1 1 UDP 2122252543 192.0.2.1 54321 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
    usernameFragment: 'ufrag',
    address: 'extra1',
    port: 54321,
  });
  assert.ok(Object.keys(cand).length <= 5);
  assert.equal(cand.sdpMid, '0');

  const now = Date.now();
  const picked = selectFreshIncomingCall(
    [
      {
        id: 'stale_call',
        callerId: 'u1',
        callerName: 'Old',
        calleeId: 'u2',
        calleeName: 'Me',
        type: 'voice',
        status: 'ringing',
        startedAt: new Date(now - 90_000).toISOString(),
      },
      {
        id: 'fresh_call',
        callerId: 'u3',
        callerName: 'Faisal',
        calleeId: 'u2',
        calleeName: 'Me',
        type: 'video',
        status: 'ringing',
        startedAt: new Date(now - 5_000).toISOString(),
      },
    ],
    now
  );
  assert.equal(picked?.id, 'fresh_call');
});

test('MobileCallSignalingService obeys firestore.rules lifecycle transitions and deduplicates signaling docs', async () => {
  const { adapter, calls } = createStrictFirestoreCallBus();
  const service = new MobileCallSignalingService(adapter);

  const incomingEvents = [];
  const stopIncoming = service.subscribeToIncomingCalls('uid_callee', (c) => {
    incomingEvents.push(c);
  });

  const created = await service.initiateCall({
    chatId: 'chat_1',
    callerId: 'uid_caller',
    callerName: 'Tariq',
    calleeId: 'uid_callee',
    calleeName: 'Noura',
    type: 'video',
  });
  assert.equal(created.status, 'calling');
  assert.equal(incomingEvents.at(-1)?.id, created.id);

  // Callee device wakes up and sends ringing ACK
  await service.markCallRinging(created.id);
  assert.equal(calls.get(created.id).status, 'ringing');

  // Answer -> ongoing
  await service.answerCall(created.id);
  const answered = calls.get(created.id);
  assert.equal(answered.status, 'ongoing');
  assert.ok(answered.connectedAt);

  // Deduplicated signal subscription
  const received = [];
  const stopSig = service.subscribeToSignals(created.id, 'uid_callee', (s) => received.push(s));
  await service.sendSdpSignal({
    callId: created.id,
    type: 'offer',
    from: 'uid_caller',
    to: 'uid_callee',
    sdp: { type: 'offer', sdp: 'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96 102\r\na=rtpmap:102 H264/90000' },
  });
  assert.equal(received.length, 1);
  stopSig();

  // End ongoing call -> calculates durationSeconds and cleans up signaling
  await service.endCall(created.id, {
    currentStatus: 'ongoing',
    connectedAt: new Date(Date.now() - 12_000).toISOString(),
  });
  const ended = calls.get(created.id);
  assert.equal(ended.status, 'ended');
  assert.ok(ended.durationSeconds >= 11);

  stopIncoming();
});

test('MobileWebRtcManager exchanges H.264 SDP Offer/Answer and buffers ICE candidates until remoteDescription is set', async () => {
  const { adapter } = createStrictFirestoreCallBus();
  const signaling = new MobileCallSignalingService(adapter);
  const call = await signaling.initiateCall({
    chatId: 'chat_rtc',
    callerId: 'u_caller',
    callerName: 'Caller',
    calleeId: 'u_callee',
    calleeName: 'Callee',
    type: 'video',
  });

  // Verify H.264 payload prioritization puts payload 102 ahead of 96
  const sampleSdp =
    'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96 102\r\na=rtpmap:96 VP8/90000\r\na=rtpmap:102 H264/90000';
  const prioritized = prioritizeH264InSdp(sampleSdp);
  assert.ok(prioritized.includes('m=video 9 UDP/TLS/RTP/SAVPF 102 96'));

  // Build deterministic dual PeerConnection mock
  function createMockWebRtcAdapter() {
    return {
      createMediaStream(tracks = []) {
        const list = [...tracks];
        return {
          getTracks: () => list,
          getAudioTracks: () => list.filter((t) => t.kind === 'audio'),
          getVideoTracks: () => list.filter((t) => t.kind === 'video'),
          addTrack: (t) => list.push(t),
        };
      },
      async getUserMedia({ video }) {
        const audioTrack = { id: 'aud_1', kind: 'audio', enabled: true, stop() {} };
        const videoTrack = video
          ? { id: 'vid_1', kind: 'video', enabled: true, stop() {}, _switchCamera() {} }
          : null;
        const tracks = videoTrack ? [audioTrack, videoTrack] : [audioTrack];
        return {
          getTracks: () => tracks,
          getAudioTracks: () => [audioTrack],
          getVideoTracks: () => (videoTrack ? [videoTrack] : []),
        };
      },
      createPeerConnection() {
        const addedCandidates = [];
        const pc = {
          signalingState: 'stable',
          connectionState: 'new',
          iceConnectionState: 'new',
          remoteDescription: null,
          onicecandidate: null,
          ontrack: null,
          onconnectionstatechange: null,
          oniceconnectionstatechange: null,
          addedCandidates,
          addTrack() {},
          async createOffer() {
            return { type: 'offer', sdp: sampleSdp };
          },
          async createAnswer() {
            return { type: 'answer', sdp: sampleSdp };
          },
          async setLocalDescription(desc) {
            pc.signalingState = desc.type === 'offer' ? 'have-local-offer' : 'stable';
            // Emit a sample ICE candidate asynchronously
            queueMicrotask(() => {
              pc.onicecandidate?.({
                candidate: {
                  candidate: 'candidate:1 1 UDP 123 10.0.0.1 5000 typ host',
                  sdpMid: '0',
                  sdpMLineIndex: 0,
                },
              });
            });
          },
          async setRemoteDescription(desc) {
            pc.remoteDescription = desc;
            pc.connectionState = 'connected';
            pc.iceConnectionState = 'connected';
            pc.onconnectionstatechange?.();
          },
          async addIceCandidate(cand) {
            assert.ok(pc.remoteDescription, 'ICE candidate applied only after remoteDescription');
            addedCandidates.push(cand);
          },
          close() {
            pc.signalingState = 'closed';
          },
        };
        return pc;
      },
    };
  }

  let callerState = '';
  let calleeState = '';
  const callerRtc = new MobileWebRtcManager({
    callId: call.id,
    currentUserId: 'u_caller',
    targetUserId: 'u_callee',
    isVideo: true,
    signaling,
    runtime: createMockWebRtcAdapter(),
    onConnectionStateChange: (s) => {
      callerState = s;
    },
  });

  const calleeRtc = new MobileWebRtcManager({
    callId: call.id,
    currentUserId: 'u_callee',
    targetUserId: 'u_caller',
    isVideo: true,
    signaling,
    runtime: createMockWebRtcAdapter(),
    onConnectionStateChange: (s) => {
      calleeState = s;
    },
  });

  // Start callee first so it subscribes, then caller initiates Offer -> Answer + ICE exchange
  const calleeStream = await calleeRtc.start(false);
  const callerStream = await callerRtc.start(true);
  await new Promise((r) => setTimeout(r, 40));

  assert.equal(callerState, 'connected');
  assert.equal(calleeState, 'connected');

  callerRtc.setMicEnabled(false);
  assert.equal(callerStream.getAudioTracks()[0].enabled, false);
  calleeRtc.setCameraEnabled(false);
  assert.equal(calleeStream.getVideoTracks()[0].enabled, false);

  callerRtc.close();
  calleeRtc.close();
});

test('NativeCallKitService maps Firestore callIds to RFC-4122 UUIDs, saves FCM tokens, and wakes calls from push data', async () => {
  const uuid1 = toDeterministicCallUuid('call_1700_riyadh');
  const uuid2 = toDeterministicCallUuid('call_1700_riyadh');
  assert.equal(uuid1, uuid2);
  assert.match(uuid1, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

  const savedTokens = [];
  const displayedCalls = [];
  const listeners = new Map();
  let foregroundHandler = null;

  const callKit = new NativeCallKitService({
    platform: 'android',
    saveFcmToken: async (uid, token, platform) => {
      savedTokens.push({ uid, token, platform });
    },
    callKeep: {
      async setup() {},
      displayIncomingCall(uuid, _handle, name, _type, hasVideo) {
        displayedCalls.push({ uuid, name, hasVideo });
      },
      addEventListener(event, cb) {
        listeners.set(event, cb);
      },
    },
    messaging: {
      async requestPermission() {
        return 1;
      },
      async getToken() {
        return 'fcm_tok_android_15';
      },
      onMessage(cb) {
        foregroundHandler = cb;
        return () => {};
      },
      async getInitialNotification() {
        return {
          data: {
            type: 'call',
            callId: 'call_killed_wake_1',
            callType: 'video',
            callerName: 'Khalid',
          },
        };
      },
    },
  });

  const answeredIds = [];
  const pushWakes = [];
  await callKit.initialize({
    onAnswerCall: (id) => answeredIds.push(id),
    onIncomingCallPush: (p) => pushWakes.push(p),
  });
  await callKit.registerPushTokenForUser('uid_khalid_peer');

  assert.equal(savedTokens[0].token, 'fcm_tok_android_15');
  assert.equal(savedTokens[0].platform, 'android');
  assert.equal(pushWakes[0].callId, 'call_killed_wake_1');
  assert.equal(displayedCalls[0].hasVideo, true);

  // Native OS Answer button triggers with RFC-4122 UUID -> resolves cleanly back to Firestore callId
  listeners.get('answerCall')({ callUUID: displayedCalls[0].uuid });
  assert.deepEqual(answeredIds, ['call_killed_wake_1']);

  // Foreground FCM push also triggers incoming wake
  foregroundHandler({
    data: {
      type: 'call',
      callId: 'call_fg_2',
      callType: 'voice',
      callerName: 'Amira',
    },
  });
  assert.equal(pushWakes[1].callId, 'call_fg_2');
  assert.equal(pushWakes[1].callType, 'voice');
  // Calling registerPushTokenForUser again for same uid must not leak/duplicate onTokenRefresh listeners
  let tokenRefreshRegisterCount = 0;
  const dedupeCallKit = new NativeCallKitService({
    platform: 'android',
    saveFcmToken: async () => {},
    messaging: {
      async requestPermission() {
        return 1;
      },
      async getToken() {
        return 'tok:abc1234567890';
      },
      onTokenRefresh() {
        tokenRefreshRegisterCount += 1;
        return () => {};
      },
    },
  });
  await dedupeCallKit.registerPushTokenForUser('uid_same');
  await dedupeCallKit.registerPushTokenForUser('uid_same');
  assert.equal(tokenRefreshRegisterCount, 1);
  dedupeCallKit.dispose();

  callKit.dispose();
});


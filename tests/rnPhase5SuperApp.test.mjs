import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { test } from 'node:test';

const rnCrypto = await import('../apps/mobile/src/crypto/e2eeProtocol.ts');
const {
  createInMemoryKeyValueStore,
  LocalChatRepository,
} = await import('../apps/mobile/src/storage/sqliteRepo.ts');
const {
  createInMemorySqliteFallback,
} = await import('../apps/mobile/src/firebase/rnFirebaseAdapters.ts');
const {
  MobileChatMessagingService,
} = await import('../apps/mobile/src/messaging/chatMessagingService.ts');
const {
  calculatePrayerTimes,
  calculateQiblaBearing,
  getNextPrayer,
  getQiblaAlignment,
  gregorianToHijri,
  PRAYER_CITY_PRESETS,
} = await import('../apps/mobile/src/features/prayerService.ts');
const {
  SuperAppSocialService,
} = await import('../apps/mobile/src/social/superAppSocialService.ts');

test('Phase 5 chat polls & encrypted locations obey firestore.rules and round-trip E2EE', async () => {
  const repoA = new LocalChatRepository(createInMemorySqliteFallback(), createInMemoryKeyValueStore());
  const repoB = new LocalChatRepository(createInMemorySqliteFallback(), createInMemoryKeyValueStore());
  await repoA.ensureReady();
  await repoB.ensureReady();

  const keysA = await rnCrypto.generateIdentityKeyPair(webcrypto);
  const keysB = await rnCrypto.generateIdentityKeyPair(webcrypto);
  await repoA.saveIdentityKeys('uid_a', keysA);
  await repoB.saveIdentityKeys('uid_b', keysB);

  const remoteMessages = [];
  const voteUpdates = [];
  let listener = null;

  const firestoreAdapter = {
    subscribeToMessages(_chatId, onSnapshot) {
      listener = onSnapshot;
      onSnapshot([...remoteMessages]);
      return () => {
        listener = null;
      };
    },
    async createMessage(_chatId, messageId, payload) {
      if (payload.type === 'poll') {
        assert.ok(payload.pollData, 'Poll payload must include pollData');
        assert.ok(payload.pollData.options.length >= 2 && payload.pollData.options.length <= 10);
        assert.equal(payload.pollData.totalVotes, 0);
        for (const opt of payload.pollData.options) {
          assert.deepEqual(opt.votes, []);
        }
      }
      if (payload.type === 'location') {
        assert.ok(payload.content.startsWith('e2ee:v1:'), 'Location must be E2EE encrypted');
      }
      remoteMessages.push({ id: messageId, ...payload });
      listener?.([...remoteMessages]);
    },
    async updateChatLastMessage() {},
    async updateMessageVotes(chatId, messageId, pollVotes) {
      voteUpdates.push({ chatId, messageId, pollVotes });
      const doc = remoteMessages.find((m) => m.id === messageId);
      if (doc) doc.pollVotes = pollVotes;
    },
  };

  const serviceA = new MobileChatMessagingService({
    repo: repoA,
    firestore: firestoreAdapter,
    cryptoProvider: webcrypto,
  });
  const serviceB = new MobileChatMessagingService({
    repo: repoB,
    firestore: firestoreAdapter,
    cryptoProvider: webcrypto,
  });

  const ctxA = { chatId: 'chat_ab', type: '1-1', peerUid: 'uid_b', peerPublicKeyJwk: keysB.publicKeyJwk };
  const ctxB = { chatId: 'chat_ab', type: '1-1', peerUid: 'uid_a', peerPublicKeyJwk: keysA.publicKeyJwk };

  // Validation guards on polls
  await assert.rejects(
    () =>
      serviceA.sendPollMessage({
        uid: 'uid_a',
        senderName: 'Amira',
        ctx: ctxA,
        question: 'Coffee?',
        options: ['Only one'],
      }),
    /At least 2 poll options/
  );

  // Valid single-choice & multi-choice poll creation (12 options trimmed to 10 max)
  const manyOptions = Array.from({ length: 12 }, (_, idx) => `Option ${idx + 1}`);
  const pollRow = await serviceA.sendPollMessage({
    uid: 'uid_a',
    senderName: 'Amira',
    ctx: ctxA,
    question: 'Where for Iftar tonight?',
    options: manyOptions,
    allowMultiple: true,
  });
  assert.equal(pollRow.type, 'poll');
  const createdPollData = JSON.parse(pollRow.plaintext_cache).pollData;
  assert.equal(createdPollData.options.length, 10);

  // Vote multi-choice toggle on/off + cache sync
  const votesAfterAdd = await serviceA.voteChatPoll({
    chatId: 'chat_ab',
    messageId: pollRow.id,
    uid: 'uid_a',
    optionId: 'opt_1',
    currentPollVotes: {},
    allowMultiple: true,
  });
  assert.deepEqual(votesAfterAdd.uid_a, ['opt_1']);

  const votesSecondOpt = await serviceA.voteChatPoll({
    chatId: 'chat_ab',
    messageId: pollRow.id,
    uid: 'uid_a',
    optionId: 'opt_2',
    currentPollVotes: votesAfterAdd,
    allowMultiple: true,
  });
  assert.deepEqual(votesSecondOpt.uid_a, ['opt_1', 'opt_2']);

  const votesRemoved = await serviceA.voteChatPoll({
    chatId: 'chat_ab',
    messageId: pollRow.id,
    uid: 'uid_a',
    optionId: 'opt_1',
    currentPollVotes: votesSecondOpt,
    allowMultiple: true,
  });
  assert.deepEqual(votesRemoved.uid_a, ['opt_2']);
  assert.equal(voteUpdates.length, 3);

  // Encrypted Location share -> decrypted cleanly on B
  const locRow = await serviceA.sendEncryptedLocation({
    uid: 'uid_a',
    senderName: 'Amira',
    ctx: ctxA,
    lat: 24.713552,
    lng: 46.675296,
    locationName: 'Boulevard Riyadh City',
  });
  assert.equal(locRow.type, 'location');

  let receivedB = [];
  const stopB = serviceB.subscribeChatMessages('uid_b', ctxB, (rows) => {
    receivedB = rows;
  });
  await new Promise((r) => setTimeout(r, 25));

  const syncedLocation = receivedB.find((m) => m.id === locRow.id);
  assert.ok(syncedLocation, 'Receiver B should sync the location message');
  const decodedLoc = JSON.parse(syncedLocation.plaintext_cache);
  assert.equal(decodedLoc.locationName, 'Boulevard Riyadh City');
  assert.equal(decodedLoc.lat, 24.713552);
  assert.equal(decodedLoc.lng, 46.675296);

  stopB();
});

test('prayerService calculates valid chronological MWL prayer times, Qibla bearing & alignment, and Hijri date', () => {
  const riyadh = PRAYER_CITY_PRESETS.find((c) => c.id === 'riyadh');
  assert.ok(riyadh);

  const sampleDate = new Date(2026, 2, 15, 10, 0, 0); // March 15, 2026
  const times = calculatePrayerTimes(riyadh.lat, riyadh.lng, sampleDate, 3);
  for (const key of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']) {
    assert.match(times[key], /^\d{2}:\d{2}$/, `Invalid HH:MM for ${key}: ${times[key]}`);
  }
  assert.ok(times.fajr < times.dhuhr);
  assert.ok(times.dhuhr < times.asr);
  assert.ok(times.asr < times.maghrib);
  assert.ok(times.maghrib < times.isha);

  // Midday check -> next prayer should be Dhuhr/Asr depending on solar noon; at 03:00 -> Fajr
  const earlyMorning = new Date(2026, 2, 15, 3, 0, 0);
  const nextAt3am = getNextPrayer(times, earlyMorning);
  assert.equal(nextAt3am.name, 'Fajr');
  assert.equal(nextAt3am.time, times.fajr);

  // Late night after Isha -> wraps to Fajr tomorrow
  const lateNight = new Date(2026, 2, 15, 23, 55, 0);
  const nextLate = getNextPrayer(times, lateNight);
  assert.equal(nextLate.name, 'Fajr');
  assert.ok(nextLate.remainingMs > 0);

  // Riyadh -> Makkah bearing is roughly WSW (~244 deg)
  const bearingRiyadh = calculateQiblaBearing(riyadh.lat, riyadh.lng);
  assert.ok(bearingRiyadh >= 238 && bearingRiyadh <= 250, `Unexpected Riyadh Qibla bearing: ${bearingRiyadh}`);

  // Compass alignment wrap-around across 360 -> 0 boundary
  const alignedWrap = getQiblaAlignment(2, 359);
  assert.equal(alignedWrap.isAligned, true);
  assert.equal(Math.round(alignedWrap.signedDeltaDeg), 3);

  const offTarget = getQiblaAlignment(244, 100);
  assert.equal(offTarget.isAligned, false);
  assert.ok(offTarget.absDeltaDeg > 5);

  const hijri = gregorianToHijri(sampleDate);
  assert.ok(hijri.year >= 1447 && hijri.year <= 1448);
  assert.ok(hijri.month >= 1 && hijri.month <= 12);
  assert.ok(hijri.day >= 1 && hijri.day <= 30);
  assert.ok(hijri.monthNameEn.length > 0 && hijri.monthNameAr.length > 0);
});

test('SuperAppSocialService enforces firestore.rules query caps, atomic likes, RSVPs, and channel subscriptions', async () => {
  const capturedLimits = {};
  const likesStore = new Map([['reel_1', new Set()]]);
  const countsStore = new Map([['reel_1', 12]]);
  const channelSubs = [];

  const service = new SuperAppSocialService({
    async listReels(_uid, limit) {
      capturedLimits.reels = limit;
      return [
        {
          id: 'reel_1',
          authorId: 'u_creator',
          videoUrl: 'https://example.com/reel1.mp4',
          thumbnailUrl: 'https://example.com/thumb1.jpg',
          caption: 'Diriyah Night Lights',
          likesCount: countsStore.get('reel_1') ?? 0,
          commentsCount: 4,
          likedByMe: likesStore.get('reel_1')?.has('uid_me') ?? false,
        },
      ];
    },
    async toggleReelLike(reelId, uid, currentlyLiked, currentLikesCount) {
      const set = likesStore.get(reelId) ?? new Set();
      let next;
      if (currentlyLiked) {
        set.delete(uid);
        next = Math.max(0, currentLikesCount - 1);
      } else {
        set.add(uid);
        next = currentLikesCount + 1;
      }
      likesStore.set(reelId, set);
      countsStore.set(reelId, next);
      return next;
    },
    async listPublicCommunities(limit) {
      capturedLimits.communities = limit;
      return [
        {
          id: 'grp_riyadh',
          name: 'Riyadh Founders Majlis',
          description: 'Tech & coffee meetups',
          coverUrl: '',
          isPublic: true,
          memberCount: 240,
        },
      ];
    },
    async listPublicCommunityPosts(limit) {
      capturedLimits.posts = limit;
      return [
        {
          id: 'evt_1',
          authorId: 'u_host',
          authorName: 'Faisal',
          groupId: 'grp_riyadh',
          groupName: 'Riyadh Founders Majlis',
          postType: 'event',
          eventDate: '2026-04-10',
          going: ['u_host'],
          text: 'KAFD Roof Gathering',
          imageUrl: '',
          likesCount: 9,
          commentsCount: 2,
        },
      ];
    },
    async toggleEventRsvp(_postId, uid, currentGoing) {
      const next = new Set(currentGoing);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return Array.from(next);
    },
    async listPublicChannels(_uid, limit) {
      capturedLimits.channels = limit;
      return [
        {
          id: 'ch_hala',
          name: 'Hala Updates',
          description: 'Official releases',
          subscriberCount: 5000,
          subscribedByMe: false,
        },
      ];
    },
    async subscribeToChannel(channelId, uid, userName) {
      channelSubs.push({ channelId, uid, userName });
    },
  });

  // firestore.rules caps reels <= 50 and communityPosts <= 30
  await service.fetchReels('uid_me', 200);
  await service.fetchCommunityPosts(100);
  await service.fetchPublicCommunities(80);
  await service.fetchPublicChannels('uid_me', 90);
  assert.equal(capturedLimits.reels, 50);
  assert.equal(capturedLimits.posts, 30);
  assert.equal(capturedLimits.communities, 50);
  assert.equal(capturedLimits.channels, 50);

  // Atomic reel like & unlike
  const liked = await service.toggleReelLike('reel_1', 'uid_me', false, 12);
  assert.deepEqual(liked, { liked: true, likesCount: 13 });
  const unliked = await service.toggleReelLike('reel_1', 'uid_me', true, 13);
  assert.deepEqual(unliked, { liked: false, likesCount: 12 });

  // RSVP add then remove
  const rsvpAdded = await service.toggleEventRsvp('evt_1', 'uid_me', ['u_host', 'u_host']);
  assert.deepEqual(rsvpAdded, ['u_host', 'uid_me']);
  const rsvpRemoved = await service.toggleEventRsvp('evt_1', 'uid_me', rsvpAdded);
  assert.deepEqual(rsvpRemoved, ['u_host']);

  // Channel subscription truncates name to 100 chars max
  const longName = 'A'.repeat(140);
  await service.subscribeChannel('ch_hala', 'uid_me', longName);
  assert.equal(channelSubs[0].userName.length, 100);
});

test('formatNonTextPreview formats decrypted location JSON, polls, and reply prefixes cleanly', async () => {
  const { formatNonTextPreview } = await import('../apps/mobile/src/sync/firestoreChatSync.ts');

  assert.equal(
    formatNonTextPreview('location', '{"lat":24.7136,"lng":46.6753,"locationName":"Riyadh"}'),
    '📍 Riyadh'
  );
  assert.equal(
    formatNonTextPreview('text', '{"lat":21.4858,"lng":39.1925}'),
    '📍 Location'
  );
  assert.equal(
    formatNonTextPreview('poll', '{"question":"Dinner spot?"}'),
    '📊 Dinner spot?'
  );
  assert.equal(
    formatNonTextPreview('text', '↩ Earlier message\nSounds great!'),
    'Sounds great!'
  );
});

test('parseCustomizationPrefs & resolveHalaPalette validate presets and fallback safely', async () => {
  const {
    DEFAULT_CUSTOMIZATION_PREFS,
    formatHalaDigits,
    getTypographyTokens,
    parseCustomizationPrefs,
    resolveHalaPalette,
  } = await import('../apps/mobile/src/theme/halaTheme.tsx');

  const defaults = parseCustomizationPrefs('not-valid-json');
  assert.deepEqual(defaults, DEFAULT_CUSTOMIZATION_PREFS);
  assert.equal(defaults.dockBarStyle, 'center_orb');
  assert.equal(defaults.dockAnimStyle, 'spring_bounce');
  assert.equal(defaults.iconPackStyle, 'two_tone');
  assert.equal(defaults.cameraIconStyle, 'optical_ring');

  const custom = parseCustomizationPrefs(
    JSON.stringify({
      accentPreset: 'gold',
      chatWallpaper: 'emerald_mist',
      bubbleStyle: 'capsule',
      dockStyle: 'capsule_minimal',
      dockBarStyle: 'glass_capsule',
      dockAnimStyle: 'squish_pop',
      filterBarStyle: 'underline',
      iconPackStyle: 'crescent_prism',
      cameraIconStyle: 'dual_aperture',
      endCallStyle: 'glass',
      fontPersonality: 'reader',
      fontSizeScale: 'lg',
      textWeight: 'bold',
      numeralStyle: 'arabic',
      customGreeting: 'Salam Riyadh ✨',
      vibeChip: 'coffee',
      reactionEmojis: ['🤍', '🤲', '✨', '🌹', '😊', '👍'],
      showStoriesRow: false,
      showGreeting: false,
      rowDensity: 'compact',
      composerShortcut: 'none',
      showQuickLensOnRow: true,
    })
  );

  assert.equal(custom.accentPreset, 'gold');
  assert.equal(custom.chatWallpaper, 'emerald_mist');
  assert.equal(custom.bubbleStyle, 'capsule');
  assert.equal(custom.dockStyle, 'capsule_minimal');
  assert.equal(custom.dockBarStyle, 'glass_capsule');
  assert.equal(custom.dockAnimStyle, 'squish_pop');
  assert.equal(custom.filterBarStyle, 'underline');
  assert.equal(custom.iconPackStyle, 'crescent_prism');
  assert.equal(custom.cameraIconStyle, 'dual_aperture');
  assert.equal(custom.endCallStyle, 'glass');
  assert.equal(custom.fontPersonality, 'reader');
  assert.equal(custom.fontSizeScale, 'lg');
  assert.equal(custom.textWeight, 'bold');
  assert.equal(custom.numeralStyle, 'arabic');
  assert.equal(custom.customGreeting, 'Salam Riyadh ✨');
  assert.equal(custom.vibeChip, 'coffee');
  assert.equal(custom.showStoriesRow, false);
  assert.equal(custom.showQuickLensOnRow, true);

  assert.equal(formatHalaDigits('12:30', 'arabic'), '١٢:٣٠');
  assert.equal(formatHalaDigits('99+', 'western'), '99+');

  const rtlTypo = getTypographyTokens(custom, true);
  assert.equal(rtlTypo.letterSpacing, 0);
  assert.equal(rtlTypo.bodyFontWeight, '600');
  assert.equal(rtlTypo.scale, 1.12);

  const ltrTypo = getTypographyTokens(custom, false);
  assert.ok(ltrTypo.letterSpacing > 0);

  const palette = resolveHalaPalette('dark', custom);
  assert.equal(palette.primary, '#B45309');
  assert.equal(palette.chatCanvas, '#071B1A');
});

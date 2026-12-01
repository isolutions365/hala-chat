import assert from 'node:assert/strict';
import { test } from 'node:test';
import jsQR from 'jsqr';

const {
  generateMobileContactQrPayload,
  parseMobileContactQrPayload,
  encodeQrMatrix,
} = await import('../apps/mobile/src/utils/qrContact.ts');

const {
  DEFAULT_NOTIFICATION_PREFS,
  normalizeNotificationPreferences,
  serializeNativeNotificationPrefs,
  applyChatMuteDuration,
  isChatMuted,
  loadNotificationPreferences,
  saveNotificationPreferences,
} = await import('../apps/mobile/src/notifications/notificationPreferences.ts');

function decodeQrMatrixWithJsQr(matrix, scale = 4, quiet = 4) {
  const n = matrix.length;
  const imgSize = (n + quiet * 2) * scale;
  const rgba = new Uint8ClampedArray(imgSize * imgSize * 4);
  rgba.fill(255);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!matrix[r][c]) continue;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const py = (r + quiet) * scale + dy;
          const px = (c + quiet) * scale + dx;
          const idx = (py * imgSize + px) * 4;
          rgba[idx] = 4;
          rgba[idx + 1] = 26;
          rgba[idx + 2] = 21;
          rgba[idx + 3] = 255;
        }
      }
    }
  }
  return jsQR(rgba, imgSize, imgSize);
}

test('encodeQrMatrix renders scannable ISO-18004 QR codes decoded cleanly by jsQR', () => {
  const samples = [
    generateMobileContactQrPayload({
      id: 'user_abc_123',
      name: 'Ahmed Khan',
      phone: '+966501234567',
    }),
    generateMobileContactQrPayload({
      id: 'uid_tariq_saudi_998877',
      name: 'Tariq Al-Mansoor',
      phone: '+966559988776',
      status: 'Available on Hala',
    }),
  ];

  for (const payload of samples) {
    const matrix = encodeQrMatrix(payload);
    assert.ok(matrix.length >= 21);
    const decoded = decodeQrMatrixWithJsQr(matrix);
    assert.ok(decoded, `jsQR failed to decode payload: ${payload}`);
    assert.equal(decoded.data, payload);

    const parsed = parseMobileContactQrPayload(decoded.data);
    assert.ok(parsed);
    assert.ok(parsed.id);
    assert.ok(parsed.phone);
  }
});

test('parseMobileContactQrPayload parses Hala JSON, URLs, vCard, tel URI, phone, and bare IDs', () => {
  const p1 = parseMobileContactQrPayload(
    '{"v":1,"type":"hala_contact","id":"u_100","name":"Noura","phone":"+966501112222"}'
  );
  assert.equal(p1?.id, 'u_100');
  assert.equal(p1?.name, 'Noura');
  assert.equal(p1?.phone, '+966501112222');

  const p2 = parseMobileContactQrPayload('hala://contact?id=u_200&name=Omar&phone=%2B971501234567');
  assert.equal(p2?.id, 'u_200');
  assert.equal(p2?.name, 'Omar');
  assert.equal(p2?.phone, '+971501234567');

  const p3 = parseMobileContactQrPayload(
    'BEGIN:VCARD\nFN:Sara Ali\nTEL:+966509998888\nNOTE:Hala ID: u_300\nEND:VCARD'
  );
  assert.equal(p3?.id, 'u_300');
  assert.equal(p3?.name, 'Sara Ali');
  assert.equal(p3?.phone, '+966509998888');

  const p4 = parseMobileContactQrPayload('tel:+923001234567');
  assert.equal(p4?.phone, '+923001234567');

  const p5 = parseMobileContactQrPayload('+966 50 123 4567');
  assert.equal(p5?.phone, '+966501234567');

  const p6 = parseMobileContactQrPayload('user_uid_xyz789');
  assert.equal(p6?.id, 'user_uid_xyz789');
});

test('NotificationPreferences normalizes, serializes for native Android, and applies mute durations', async () => {
  const storeMap = new Map();
  const mockRepo = {
    async getPreference(k) {
      return storeMap.get(k) ?? null;
    },
    async setPreference(k, v) {
      storeMap.set(k, v);
    },
  };

  const initial = await loadNotificationPreferences(mockRepo);
  assert.deepEqual(initial, DEFAULT_NOTIFICATION_PREFS);

  const normalized = normalizeNotificationPreferences({
    messageToneId: 'harp',
    callToneId: 'oud',
    ringbackToneId: 'sonar',
    groupMode: 'mentions',
    lockscreenPrivacy: 'private',
    vibrationEnabled: false,
    mutedChatIds: { chat_1: -1, bad: 'invalid' },
  });
  assert.equal(normalized.messageToneId, 'harp');
  assert.equal(normalized.callToneId, 'oud');
  assert.equal(normalized.ringbackToneId, 'sonar');
  assert.equal(normalized.groupMode, 'mentions');
  assert.equal(normalized.lockscreenPrivacy, 'private');
  assert.equal(normalized.vibrationEnabled, false);
  assert.deepEqual(normalized.mutedChatIds, { chat_1: -1 });

  const nativeJson = JSON.parse(serializeNativeNotificationPrefs(normalized));
  assert.equal(nativeJson.messageTone, 'hala_msg_harp');
  assert.equal(nativeJson.callTone, 'hala_call_oud');
  assert.equal(nativeJson.ringbackTone, 'hala_ringback_sonar');
  assert.equal(nativeJson.lockscreenPrivacy, 'private');

  const now = 1_700_000_000_000;
  let muted = applyChatMuteDuration(normalized, 'chat_8h', '8h', now);
  assert.equal(isChatMuted(muted, 'chat_8h', now + 1000), true);
  assert.equal(isChatMuted(muted, 'chat_8h', now + 9 * 3600 * 1000), false);

  muted = applyChatMuteDuration(muted, 'chat_always', 'always', now);
  assert.equal(isChatMuted(muted, 'chat_always', now + 1e12), true);

  muted = applyChatMuteDuration(muted, 'chat_always', 'unmute', now);
  assert.equal(isChatMuted(muted, 'chat_always', now), false);

  await saveNotificationPreferences(mockRepo, muted);
  const reloaded = await loadNotificationPreferences(mockRepo);
  assert.equal(reloaded.callToneId, 'oud');
  assert.equal(reloaded.messageToneId, 'harp');
});

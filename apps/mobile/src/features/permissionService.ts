import { PermissionsAndroid, Platform } from 'react-native';

export type MobilePermissionKind = 'notifications' | 'camera' | 'microphone' | 'location';

export interface PermissionStatusMap {
  notifications: boolean;
  camera: boolean;
  microphone: boolean;
  location: boolean;
}

const ANDROID_POST_NOTIFICATIONS =
  (PermissionsAndroid.PERMISSIONS as Record<string, string>).POST_NOTIFICATIONS ||
  'android.permission.POST_NOTIFICATIONS';

function isAndroidApi33OrHigher(): boolean {
  if (Platform.OS !== 'android') return false;
  const ver = typeof Platform.Version === 'number' ? Platform.Version : Number(Platform.Version);
  return Number.isFinite(ver) && ver >= 33;
}

export async function checkAllPermissions(): Promise<PermissionStatusMap> {
  if (Platform.OS === 'android') {
    const checkSafe = async (perm: string): Promise<boolean> => {
      try {
        return await PermissionsAndroid.check(perm as any);
      } catch {
        return false;
      }
    };

    const [notif, cam, mic, loc] = await Promise.all([
      isAndroidApi33OrHigher() ? checkSafe(ANDROID_POST_NOTIFICATIONS) : Promise.resolve(true),
      checkSafe(PermissionsAndroid.PERMISSIONS.CAMERA),
      checkSafe(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO),
      checkSafe(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION),
    ]);

    return {
      notifications: notif,
      camera: cam,
      microphone: mic,
      location: loc,
    };
  }

  // iOS / non-Android fallback using Expo modules where available
  let notifications = true;
  let camera = false;
  let microphone = false;
  let location = false;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications = require('expo-notifications');
    if (Notifications?.getPermissionsAsync) {
      const res = await Notifications.getPermissionsAsync();
      notifications = Boolean(res?.granted || res?.status === 'granted');
    }
  } catch {}

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ExpoCamera = require('expo-camera');
    if (ExpoCamera?.Camera?.getCameraPermissionsAsync) {
      const camRes = await ExpoCamera.Camera.getCameraPermissionsAsync();
      camera = Boolean(camRes?.granted);
    }
    if (ExpoCamera?.Camera?.getMicrophonePermissionsAsync) {
      const micRes = await ExpoCamera.Camera.getMicrophonePermissionsAsync();
      microphone = Boolean(micRes?.granted);
    }
  } catch {}

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ExpoLocation = require('expo-location');
    if (ExpoLocation?.getForegroundPermissionsAsync) {
      const locRes = await ExpoLocation.getForegroundPermissionsAsync();
      location = Boolean(locRes?.granted);
    }
  } catch {}

  return { notifications, camera, microphone, location };
}

export async function requestSinglePermission(kind: MobilePermissionKind): Promise<boolean> {
  if (Platform.OS === 'android') {
    try {
      if (kind === 'notifications') {
        if (!isAndroidApi33OrHigher()) return true;
        const res = await PermissionsAndroid.request(ANDROID_POST_NOTIFICATIONS as any);
        return res === PermissionsAndroid.RESULTS.GRANTED;
      }
      if (kind === 'camera') {
        const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
        return res === PermissionsAndroid.RESULTS.GRANTED;
      }
      if (kind === 'microphone') {
        const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
        return res === PermissionsAndroid.RESULTS.GRANTED;
      }
      if (kind === 'location') {
        const res = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
        );
        return res === PermissionsAndroid.RESULTS.GRANTED;
      }
    } catch {
      return false;
    }
  }

  // iOS / Expo fallback
  try {
    if (kind === 'notifications') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Notifications = require('expo-notifications');
      const res = await Notifications?.requestPermissionsAsync?.();
      return Boolean(res?.granted || res?.status === 'granted');
    }
    if (kind === 'camera') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ExpoCamera = require('expo-camera');
      const res = await ExpoCamera?.Camera?.requestCameraPermissionsAsync?.();
      return Boolean(res?.granted);
    }
    if (kind === 'microphone') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ExpoCamera = require('expo-camera');
      const res = await ExpoCamera?.Camera?.requestMicrophonePermissionsAsync?.();
      return Boolean(res?.granted);
    }
    if (kind === 'location') {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ExpoLocation = require('expo-location');
      const res = await ExpoLocation?.requestForegroundPermissionsAsync?.();
      return Boolean(res?.granted);
    }
  } catch {}
  return false;
}

export async function requestAllEssentialPermissions(): Promise<PermissionStatusMap> {
  if (Platform.OS === 'android') {
    const list: string[] = [
      PermissionsAndroid.PERMISSIONS.CAMERA,
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
    ];
    if (isAndroidApi33OrHigher()) {
      list.unshift(ANDROID_POST_NOTIFICATIONS);
    }
    try {
      const results = await PermissionsAndroid.requestMultiple(list as any);
      return {
        notifications: isAndroidApi33OrHigher()
          ? results[ANDROID_POST_NOTIFICATIONS as keyof typeof results] ===
            PermissionsAndroid.RESULTS.GRANTED
          : true,
        camera:
          results[PermissionsAndroid.PERMISSIONS.CAMERA] === PermissionsAndroid.RESULTS.GRANTED,
        microphone:
          results[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] ===
          PermissionsAndroid.RESULTS.GRANTED,
        location:
          results[PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION] ===
          PermissionsAndroid.RESULTS.GRANTED,
      };
    } catch {
      return checkAllPermissions();
    }
  }

  const notifications = await requestSinglePermission('notifications');
  const camera = await requestSinglePermission('camera');
  const microphone = await requestSinglePermission('microphone');
  const location = await requestSinglePermission('location');
  return { notifications, camera, microphone, location };
}

export interface LiveCoordinatesResult {
  lat: number;
  lng: number;
  label: string;
}

/**
 * Fetches real device GPS coordinates via `expo-location`, requesting runtime permission first.
 * Returns null cleanly if permission is denied or GPS times out.
 */
export async function fetchCurrentDeviceLocation(
  isRtl: boolean
): Promise<LiveCoordinatesResult | null> {
  const granted = await requestSinglePermission('location');
  if (!granted) return null;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ExpoLocation = require('expo-location');
    if (!ExpoLocation?.getCurrentPositionAsync) return null;

    const pos = await Promise.race([
      ExpoLocation.getCurrentPositionAsync({
        accuracy: ExpoLocation.Accuracy?.Balanced ?? 3,
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 6500)),
    ]);

    if (!pos?.coords) return null;
    const lat = Number(pos.coords.latitude);
    const lng = Number(pos.coords.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    let label = isRtl ? 'موقعي الحالي' : 'My Live Location';
    try {
      if (ExpoLocation.reverseGeocodeAsync) {
        const places = await Promise.race([
          ExpoLocation.reverseGeocodeAsync({ latitude: lat, longitude: lng }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
        ]);
        const first = Array.isArray(places) ? places[0] : null;
        if (first) {
          const parts = [first.district || first.street, first.city || first.region].filter(Boolean);
          if (parts.length > 0) {
            label = parts.join(', ');
          }
        }
      }
    } catch {}

    return { lat, lng, label };
  } catch {
    return null;
  }
}

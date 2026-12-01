import { NativeModules, Platform } from 'react-native';

export interface AndroidSystemInsets {
  top: number;
  bottom: number;
  imeBottom: number;
  imeVisible: boolean;
}

export interface PickedDeviceAttachment {
  uri: string;
  name: string;
  mimeType: string;
  size: number;
  base64: string;
}

interface HalaDeviceToolsNative {
  getSystemInsets?: () => Promise<AndroidSystemInsets>;
  pickMediaOrFile?: (mimeFilter: string) => Promise<PickedDeviceAttachment | null>;
  openBase64File?: (
    base64Data: string,
    fileName?: string | null,
    mimeType?: string | null
  ) => Promise<boolean>;
}

function getToolsNative(): HalaDeviceToolsNative | null {
  if (Platform.OS !== 'android') return null;
  const mod = (NativeModules as Record<string, unknown>).HalaDeviceTools;
  return (mod as HalaDeviceToolsNative) || null;
}

export async function getAndroidSystemInsets(): Promise<AndroidSystemInsets> {
  const native = getToolsNative();
  if (!native?.getSystemInsets) {
    return { top: 0, bottom: 0, imeBottom: 0, imeVisible: false };
  }
  try {
    const res = await native.getSystemInsets();
    return {
      top: Number(res?.top) || 0,
      bottom: Number(res?.bottom) || 0,
      imeBottom: Number(res?.imeBottom) || 0,
      imeVisible: Boolean(res?.imeVisible),
    };
  } catch {
    return { top: 0, bottom: 0, imeBottom: 0, imeVisible: false };
  }
}

export async function pickDeviceImage(): Promise<PickedDeviceAttachment | null> {
  const native = getToolsNative();
  if (!native?.pickMediaOrFile) {
    throw new Error('Photo picker is available on Android device builds.');
  }
  return native.pickMediaOrFile('image/*');
}

export async function pickDeviceFile(): Promise<PickedDeviceAttachment | null> {
  const native = getToolsNative();
  if (!native?.pickMediaOrFile) {
    throw new Error('File picker is available on Android device builds.');
  }
  return native.pickMediaOrFile('*/*');
}

export async function openDecryptedDeviceFile(params: {
  base64Data: string;
  fileName?: string;
  mimeType?: string;
}): Promise<boolean> {
  const native = getToolsNative();
  if (!native?.openBase64File) {
    return false;
  }
  return native.openBase64File(
    params.base64Data,
    params.fileName || 'attachment',
    params.mimeType || '*/*'
  );
}

/**
 * Snapchat-style Screenshot Detection Watcher using `expo-screen-capture`.
 * Fires a debounced callback when the user captures a screenshot inside a sensitive/snap chat.
 */

export interface ScreenshotWatcherOptions {
  cooldownMs?: number;
  onScreenshotDetected: () => void;
}

export function attachScreenshotWatcher(options: ScreenshotWatcherOptions): () => void {
  const cooldownMs = options.cooldownMs ?? 3000;
  let lastTriggerAt = 0;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ScreenCapture = require('expo-screen-capture');
    if (ScreenCapture?.addScreenshotListener) {
      const sub = ScreenCapture.addScreenshotListener(() => {
        const now = Date.now();
        if (now - lastTriggerAt < cooldownMs) return;
        lastTriggerAt = now;
        options.onScreenshotDetected();
      });
      return () => {
        try {
          sub?.remove?.();
        } catch {}
      };
    }
  } catch {
    // Running in non-native/test environment
  }

  return () => {};
}

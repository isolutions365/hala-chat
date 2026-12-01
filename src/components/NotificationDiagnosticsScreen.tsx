import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  PhoneCall,
  RefreshCw,
  Settings,
  Smartphone,
} from 'lucide-react';
import {
  AndroidChannelDiagnostics,
  AndroidNotificationDiagnostics,
  getAndroidNotificationBridge,
  getAndroidNotificationDiagnostics,
  scheduleAndroidTestIncomingCall,
} from '../services/notifications';

interface NotificationDiagnosticsScreenProps {
  isRtl: boolean;
  onClose: () => void;
}

function formatYesNo(val: boolean | undefined): string {
  return val ? 'Yes' : 'No';
}

function formatTimestamp(timeMs?: number): string {
  if (!timeMs || !Number.isFinite(timeMs) || timeMs <= 0) return 'None';
  try {
    return new Date(timeMs).toLocaleString();
  } catch {
    return String(timeMs);
  }
}

export function formatNotificationDiagnosticsReport(
  diag: AndroidNotificationDiagnostics
): string {
  const fcm = diag.lastFcmMessage;
  const lastFcmLines = fcm?.received
    ? [
        `  time: ${formatTimestamp(fcm.timeMs)} (${fcm.timeMs})`,
        `  priority: ${fcm.priorityLabel || fcm.priority}`,
        `  originalPriority: ${fcm.originalPriorityLabel || fcm.originalPriority}`,
        `  type: ${fcm.type || 'unknown'}`,
      ]
    : ['  None received yet'];

  return [
    'Hala Notification Diagnostics',
    `Build.VERSION.SDK_INT: ${diag.sdkInt}${diag.androidRelease ? ` (Android ${diag.androidRelease})` : ''}`,
    `manufacturer: ${diag.manufacturer}${diag.model ? ` (${diag.model})` : ''}`,
    `notificationsEnabled: ${formatYesNo(diag.notificationsEnabled)}`,
    `canUseFullScreenIntent: ${formatYesNo(diag.canUseFullScreenIntent)}`,
    `isIgnoringBatteryOptimizations: ${formatYesNo(diag.isIgnoringBatteryOptimizations)}`,
    `app standby bucket: ${diag.appStandbyBucketLabel} (${diag.appStandbyBucket})`,
    `FCM token present: ${formatYesNo(diag.fcmTokenPresent)}`,
    `Channel [${diag.channels.calls.id}]:`,
    `  importance: ${diag.channels.calls.importanceLabel}`,
    `  sound uri: ${diag.channels.calls.soundUri}`,
    `  lockscreen visibility: ${diag.channels.calls.lockscreenVisibilityLabel}`,
    `Channel [${diag.channels.messages.id}]:`,
    `  importance: ${diag.channels.messages.importanceLabel}`,
    `  sound uri: ${diag.channels.messages.soundUri}`,
    `  lockscreen visibility: ${diag.channels.messages.lockscreenVisibilityLabel}`,
    'Last received FCM message:',
    ...lastFcmLines,
  ].join('\n');
}

const DiagnosticRow: React.FC<{
  label: string;
  value: string;
  accent?: 'ok' | 'warn' | 'neutral';
  mono?: boolean;
}> = ({ label, value, accent = 'neutral', mono = true }) => {
  const valueColor =
    accent === 'ok'
      ? 'text-emerald-700 dark:text-emerald-400'
      : accent === 'warn'
        ? 'text-rose-600 dark:text-rose-400'
        : 'text-slate-900 dark:text-slate-100';

  return (
    <div className="flex items-start justify-between gap-3 py-2.5">
      <span className="text-xs text-slate-600 dark:text-slate-400 shrink-0">{label}</span>
      <span
        dir="ltr"
        className={`text-xs font-semibold text-end break-all ${mono ? 'font-mono tabular-nums' : ''} ${valueColor}`}
      >
        {value}
      </span>
    </div>
  );
};

const ChannelDiagnosticsBlock: React.FC<{
  title: string;
  channel: AndroidChannelDiagnostics;
}> = ({ title, channel }) => (
  <div className="p-4 bg-slate-50 dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl space-y-1">
    <div className="flex items-center justify-between pb-1.5 border-b border-slate-200/80 dark:border-slate-800">
      <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">{title}</h4>
      <span dir="ltr" className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
        {channel.id}
      </span>
    </div>
    <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
      <DiagnosticRow
        label="Importance"
        value={channel.importanceLabel}
        accent={channel.importance >= 4 ? 'ok' : 'warn'}
      />
      <DiagnosticRow label="Sound URI" value={channel.soundUri} />
      <DiagnosticRow
        label="Lockscreen visibility"
        value={channel.lockscreenVisibilityLabel}
        accent={channel.lockscreenVisibility === 1 ? 'ok' : 'neutral'}
      />
    </div>
  </div>
);

export const NotificationDiagnosticsScreen: React.FC<NotificationDiagnosticsScreenProps> = ({
  isRtl,
  onClose,
}) => {
  const [diag, setDiag] = useState<AndroidNotificationDiagnostics | null>(() =>
    getAndroidNotificationDiagnostics()
  );
  const [countdown, setCountdown] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const refreshDiagnostics = useCallback(() => {
    const bridge = getAndroidNotificationBridge();
    if (bridge && typeof bridge.refreshFcmToken === 'function') {
      try {
        bridge.refreshFcmToken();
      } catch {
        // ignore
      }
    }
    setDiag(getAndroidNotificationDiagnostics());
  }, []);

  useEffect(() => {
    refreshDiagnostics();
    const onRefreshEvent = () => refreshDiagnostics();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshDiagnostics();
      }
    };
    window.addEventListener('focus', onRefreshEvent);
    window.addEventListener('hala-android-fcm-token', onRefreshEvent);
    window.addEventListener('hala-android-notification-permission', onRefreshEvent);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('focus', onRefreshEvent);
      window.removeEventListener('hala-android-fcm-token', onRefreshEvent);
      window.removeEventListener('hala-android-notification-permission', onRefreshEvent);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [refreshDiagnostics]);

  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      const clearId = setTimeout(() => {
        setCountdown(null);
        refreshDiagnostics();
      }, 1200);
      return () => clearTimeout(clearId);
    }
    const timer = setTimeout(() => {
      setCountdown((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => clearTimeout(timer);
  }, [countdown, refreshDiagnostics]);

  const handleTestIncomingCall = () => {
    const scheduled = scheduleAndroidTestIncomingCall(10);
    if (scheduled) {
      setCountdown(10);
    }
  };

  const handleCopyReport = async () => {
    if (!diag) return;
    const text = formatNotificationDiagnosticsReport(diag);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Clipboard unavailable');
      }
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const bridge = getAndroidNotificationBridge();

  return (
    <div
      className="flex flex-col h-full max-h-[85vh] bg-white dark:bg-slate-950"
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-white dark:bg-slate-950 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
            aria-label={isRtl ? 'رجوع' : 'Back'}
          >
            {isRtl ? <ArrowRight className="w-5 h-5" /> : <ArrowLeft className="w-5 h-5" />}
          </button>
          <div className="min-w-0">
            <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm truncate">
              Notification diagnostics
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Android channels, permissions, battery & FCM status
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {diag && (
            <button
              type="button"
              onClick={handleCopyReport}
              className="min-h-[44px] px-2.5 flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
              aria-label="Copy diagnostics"
            >
              {copied ? (
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={refreshDiagnostics}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-[#087F75] dark:hover:text-teal-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
            aria-label="Refresh diagnostics"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {!diag ? (
          <div className="p-5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-center space-y-2">
            <Smartphone className="w-8 h-8 text-slate-400 dark:text-slate-500 mx-auto" />
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Android Native Bridge Unavailable
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Open Settings &gt; Notification diagnostics inside the Hala Android APK to inspect
              channels, full-screen intent permission, standby bucket, and FCM delivery metrics.
            </p>
          </div>
        ) : (
          <>
            {/* Test Incoming Call CTA */}
            <div className="p-4 bg-slate-50 dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl space-y-3">
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Lock-Screen Call Wakeup Test
                </h4>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Schedules a test notification via <span className="font-mono">showIncomingCallNotification</span> in 10 seconds using a wake timer so you can lock the phone first.
                </p>
              </div>
              <button
                type="button"
                onClick={handleTestIncomingCall}
                disabled={countdown !== null && countdown > 0}
                className="w-full min-h-[44px] py-2.5 px-4 bg-[#087F75] hover:bg-[#06685F] disabled:bg-amber-600 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <PhoneCall className="w-4 h-4 shrink-0" />
                <span className="tabular-nums">
                  {countdown !== null && countdown > 0
                    ? `Triggering in ${countdown}s — lock phone now`
                    : countdown === 0
                      ? 'Incoming call triggered!'
                      : 'Test incoming call in 10 seconds'}
                </span>
              </button>
            </div>

            {/* Device, Permissions & Power */}
            <div className="p-4 bg-slate-50 dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl space-y-1">
              <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 pb-1.5 border-b border-slate-200/80 dark:border-slate-800">
                Device, Permissions &amp; Power
              </h4>
              <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                <DiagnosticRow
                  label="Build.VERSION.SDK_INT"
                  value={`${diag.sdkInt}${diag.androidRelease ? ` (Android ${diag.androidRelease})` : ''}`}
                />
                <DiagnosticRow
                  label="Manufacturer"
                  value={`${diag.manufacturer}${diag.model ? ` · ${diag.model}` : ''}`}
                />
                <DiagnosticRow
                  label="notificationsEnabled"
                  value={formatYesNo(diag.notificationsEnabled)}
                  accent={diag.notificationsEnabled ? 'ok' : 'warn'}
                />
                <DiagnosticRow
                  label="canUseFullScreenIntent"
                  value={formatYesNo(diag.canUseFullScreenIntent)}
                  accent={diag.canUseFullScreenIntent ? 'ok' : 'warn'}
                />
                <DiagnosticRow
                  label="isIgnoringBatteryOptimizations"
                  value={formatYesNo(diag.isIgnoringBatteryOptimizations)}
                  accent={diag.isIgnoringBatteryOptimizations ? 'ok' : 'warn'}
                />
                <DiagnosticRow
                  label="App standby bucket"
                  value={diag.appStandbyBucketLabel}
                />
                <DiagnosticRow
                  label="FCM token present"
                  value={diag.fcmTokenPresent ? 'Yes' : 'No'}
                  accent={diag.fcmTokenPresent ? 'ok' : 'warn'}
                />
              </div>

              {(!diag.notificationsEnabled ||
                !diag.canUseFullScreenIntent ||
                !diag.isIgnoringBatteryOptimizations) &&
                bridge && (
                <div className="pt-2.5 flex flex-wrap gap-2">
                  {!diag.notificationsEnabled && bridge.openNotificationSettings && (
                    <button
                      type="button"
                      onClick={() => bridge.openNotificationSettings?.()}
                      className="min-h-[40px] px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      <span>Open Notification Settings</span>
                    </button>
                  )}
                  {!diag.canUseFullScreenIntent && bridge.openFullScreenIntentSettings && (
                    <button
                      type="button"
                      onClick={() => bridge.openFullScreenIntentSettings?.()}
                      className="min-h-[40px] px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      <span>Allow Full-Screen Intent</span>
                    </button>
                  )}
                  {!diag.isIgnoringBatteryOptimizations && bridge.openBatteryOptimizationSettings && (
                    <button
                      type="button"
                      onClick={() => bridge.openBatteryOptimizationSettings?.()}
                      className="min-h-[40px] px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      <span>Allow Unrestricted Battery</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Notification Channels */}
            <ChannelDiagnosticsBlock title="Calls Channel" channel={diag.channels.calls} />
            <ChannelDiagnosticsBlock title="Messages Channel" channel={diag.channels.messages} />

            {/* Last Received FCM Message */}
            <div className="p-4 bg-slate-50 dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl space-y-1">
              <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 pb-1.5 border-b border-slate-200/80 dark:border-slate-800">
                Last Received FCM Message
              </h4>
              {diag.lastFcmMessage?.received ? (
                <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                  <DiagnosticRow label="Time" value={formatTimestamp(diag.lastFcmMessage.timeMs)} />
                  <DiagnosticRow
                    label="Priority"
                    value={diag.lastFcmMessage.priorityLabel || String(diag.lastFcmMessage.priority ?? '')}
                  />
                  <DiagnosticRow
                    label="Original Priority"
                    value={
                      diag.lastFcmMessage.originalPriorityLabel ||
                      String(diag.lastFcmMessage.originalPriority ?? '')
                    }
                  />
                  <DiagnosticRow label="Type" value={diag.lastFcmMessage.type || 'unknown'} />
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                  No FCM message received yet in this install.
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

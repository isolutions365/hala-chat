import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Film,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Scissors,
  Sparkles,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { Language } from '../../types';
import {
  MAX_REEL_CAPTION_LENGTH,
  MAX_REEL_DURATION_SECONDS,
  MAX_REEL_FILE_SIZE_BYTES,
  publishReel,
  type ReelPublishController,
} from '../../services/reels';
import {
  WEB_HALA_REEL_FILTERS,
  WebLiveFilterAtmosphere,
  WebReelFilterOverlay,
  buildRealTimeCssFilter,
  getWebHalaFilter,
  type WebHalaFilterId,
} from './ReelFilterOverlay';

interface ReelUploadScreenProps {
  language: Language;
  onBack: () => void;
  onPublished: () => void;
}

function formatDurationSeconds(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

async function captureThumbnailAtTime(
  video: HTMLVideoElement,
  seekSec: number,
  cssFilter: string
): Promise<Blob | null> {
  return new Promise((resolve) => {
    const width = video.videoWidth || 720;
    const height = video.videoHeight || 1280;
    const scale = Math.min(1, 540 / Math.max(width, 1));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const drawFrame = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        if (cssFilter && cssFilter !== 'none') {
          ctx.filter = cssFilter;
        }
        ctx.drawImage(video, 0, 0, targetW, targetH);
        canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.84);
      } catch {
        resolve(null);
      }
    };

    if (Math.abs(video.currentTime - seekSec) < 0.15 && video.readyState >= 2) {
      drawFrame();
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', onSeeked);
      drawFrame();
    };
    const onSeeked = () => finish();

    video.addEventListener('seeked', onSeeked, { once: true });
    setTimeout(finish, 700);
    try {
      video.currentTime = seekSec;
    } catch {
      finish();
    }
  });
}

export const ReelUploadScreen: React.FC<ReelUploadScreenProps> = ({
  language,
  onBack,
  onPublished,
}) => {
  const isRtl = language === 'ar';
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const liveCameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  const [mode, setMode] = useState<'camera' | 'upload'>('upload');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraReady, setCameraReady] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string>('');
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordElapsed, setRecordElapsed] = useState<number>(0);

  const [activeFilterId, setActiveFilterId] = useState<WebHalaFilterId>('hala_emerald');
  const [filterIntensity, setFilterIntensity] = useState<number>(0.8);
  const [showFilterOverlay, setShowFilterOverlay] = useState<boolean>(true);
  const [comparingOriginal, setComparingOriginal] = useState<boolean>(false);

  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [videoDuration, setVideoDuration] = useState<number>(0);
  const [trimStart, setTrimStart] = useState<number>(0);
  const [trimEnd, setTrimEnd] = useState<number>(0);
  const [caption, setCaption] = useState<string>('');
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [isPublishing, setIsPublishing] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [uploadStage, setUploadStage] = useState<'idle' | 'thumbnail' | 'video' | 'saving' | 'done'>('idle');
  const [errorMessage, setErrorMessage] = useState<string>('');

  const controllerRef = useRef<ReelPublishController | null>(null);
  const thumbnailBlobRef = useRef<Blob | null>(null);
  const resumableSessionRef = useRef<{
    reelId: string;
    uploadUrl?: string;
    bytesTransferred: number;
  } | null>(null);

  const activeFilter = useMemo(() => getWebHalaFilter(activeFilterId), [activeFilterId]);
  const liveCssFilter = useMemo(
    () => buildRealTimeCssFilter(activeFilter, filterIntensity, comparingOriginal),
    [activeFilter, filterIntensity, comparingOriginal]
  );

  const stopCameraStream = useCallback(() => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    }
    mediaRecorderRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setCameraReady(false);
    setIsRecording(false);
  }, []);

  useEffect(() => {
    if (mode !== 'camera' || videoFile) {
      stopCameraStream();
      return;
    }
    let cancelled = false;
    setCameraError('');
    setCameraReady(false);

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          isRtl
            ? 'الكاميرا غير مدعومة في هذا المتصفح. يمكنك رفع فيديو مباشرة.'
            : 'Live camera is unavailable in this browser. Upload a video instead.'
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode, width: { ideal: 720 }, height: { ideal: 1280 } },
          audio: true,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        mediaStreamRef.current = stream;
        if (liveCameraVideoRef.current) {
          liveCameraVideoRef.current.srcObject = stream;
          await liveCameraVideoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      } catch {
        if (!cancelled) {
          setCameraError(
            isRtl
              ? 'يرجى السماح بالوصول للكاميرا والميكروفون للتصوير المباشر.'
              : 'Allow camera and microphone permissions to record live.'
          );
        }
      }
    };

    void startCamera();
    return () => {
      cancelled = true;
      stopCameraStream();
    };
  }, [mode, facingMode, videoFile, isRtl, stopCameraStream]);

  useEffect(() => {
    if (!videoFile) {
      setPreviewUrl('');
      setVideoDuration(0);
      setTrimStart(0);
      setTrimEnd(0);
      resumableSessionRef.current = null;
      return;
    }
    const objectUrl = URL.createObjectURL(videoFile);
    setPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [videoFile]);

  const handleToggleLiveRecord = () => {
    if (isRecording) {
      try {
        mediaRecorderRef.current?.stop();
      } catch {}
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      setIsRecording(false);
      return;
    }

    const stream = mediaStreamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      setCameraError(
        isRtl
          ? 'التسجيل المباشر غير متاح على هذا المتصفح.'
          : 'Live video recording is not supported on this browser.'
      );
      return;
    }

    recordChunksRef.current = [];
    const preferredMime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
      ? 'video/webm;codecs=vp9,opus'
      : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : '';

    const recorder = preferredMime
      ? new MediaRecorder(stream, { mimeType: preferredMime })
      : new MediaRecorder(stream);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        recordChunksRef.current.push(ev.data);
      }
    };

    recorder.onstop = () => {
      const blob = new Blob(recordChunksRef.current, {
        type: recorder.mimeType || 'video/webm',
      });
      if (blob.size > 0) {
        const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
        const recordedFile = new File([blob], `hala_reel_${Date.now()}.${ext}`, {
          type: blob.type || 'video/webm',
        });
        setVideoFile(recordedFile);
      }
    };

    mediaRecorderRef.current = recorder;
    recorder.start(250);
    setIsRecording(true);
    setRecordElapsed(0);

    const startedAt = Date.now();
    recordTimerRef.current = window.setInterval(() => {
      const sec = Math.floor((Date.now() - startedAt) / 1000);
      setRecordElapsed(sec);
      if (sec >= MAX_REEL_DURATION_SECONDS) {
        try {
          recorder.stop();
        } catch {}
        if (recordTimerRef.current) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        setIsRecording(false);
      }
    }, 250);
  };

  const handleStageTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleStageTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const dx = (e.changedTouches[0]?.clientX ?? touchStartXRef.current) - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(dx) < 42) return;
    const idx = Math.max(
      0,
      WEB_HALA_REEL_FILTERS.findIndex((f) => f.id === activeFilterId)
    );
    const step = (isRtl ? dx > 0 : dx < 0) ? 1 : -1;
    const nextIdx =
      (idx + step + WEB_HALA_REEL_FILTERS.length) % WEB_HALA_REEL_FILTERS.length;
    setActiveFilterId(WEB_HALA_REEL_FILTERS[nextIdx].id);
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    if (!chosen) return;

    if (!chosen.type.startsWith('video/') && !/\.(mp4|mov|webm|m4v)$/i.test(chosen.name)) {
      setErrorMessage(isRtl ? 'يرجى اختيار ملف فيديو صالح.' : 'Please choose a valid video file.');
      e.target.value = '';
      return;
    }
    if (chosen.size <= 0 || chosen.size > MAX_REEL_FILE_SIZE_BYTES) {
      setErrorMessage(
        isRtl
          ? 'حجم الفيديو يجب أن يكون أقل من 500 ميغابايت.'
          : 'Video file must be under 500 MB.'
      );
      e.target.value = '';
      return;
    }

    setErrorMessage('');
    resumableSessionRef.current = null;
    setShowFilterOverlay(true);
    setVideoFile(chosen);
  };

  const handleLoadedMetadata = () => {
    const video = previewVideoRef.current;
    if (!video) return;
    const rawDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const roundedDur = Math.max(0.5, Number(rawDur.toFixed(1)));
    setVideoDuration(roundedDur);
    setTrimStart(0);
    setTrimEnd(Math.min(roundedDur, MAX_REEL_DURATION_SECONDS));
  };

  const handlePreviewTimeUpdate = () => {
    const video = previewVideoRef.current;
    if (!video || trimEnd <= trimStart) return;
    if (video.currentTime >= trimEnd || video.currentTime < trimStart) {
      video.currentTime = trimStart;
    }
  };

  const handleStartChange = (nextStartRaw: number) => {
    const nextStart = Math.max(0, Math.min(nextStartRaw, Math.max(0, videoDuration - 1)));
    let nextEnd = trimEnd;
    if (nextEnd <= nextStart) {
      nextEnd = Math.min(videoDuration, nextStart + 1);
    }
    if (nextEnd - nextStart > MAX_REEL_DURATION_SECONDS) {
      nextEnd = Math.min(videoDuration, nextStart + MAX_REEL_DURATION_SECONDS);
    }
    setTrimStart(Number(nextStart.toFixed(1)));
    setTrimEnd(Number(nextEnd.toFixed(1)));
    resumableSessionRef.current = null;
    if (previewVideoRef.current) {
      previewVideoRef.current.currentTime = nextStart;
    }
  };

  const handleEndChange = (nextEndRaw: number) => {
    const nextEnd = Math.min(videoDuration, Math.max(nextEndRaw, trimStart + 1));
    let nextStart = trimStart;
    if (nextEnd - nextStart > MAX_REEL_DURATION_SECONDS) {
      nextStart = Math.max(0, nextEnd - MAX_REEL_DURATION_SECONDS);
    }
    setTrimStart(Number(nextStart.toFixed(1)));
    setTrimEnd(Number(nextEnd.toFixed(1)));
    resumableSessionRef.current = null;
    if (previewVideoRef.current) {
      previewVideoRef.current.currentTime = nextStart;
    }
  };

  const clearSelectedVideo = () => {
    if (isPublishing) return;
    setVideoFile(null);
    setErrorMessage('');
    resumableSessionRef.current = null;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const selectedDuration = Math.max(0, trimEnd - trimStart);
  const canPublish = Boolean(
    videoFile &&
      !isPublishing &&
      selectedDuration > 0 &&
      selectedDuration <= MAX_REEL_DURATION_SECONDS + 0.05
  );

  const executePublish = async (isRetry = false) => {
    if (!videoFile) return;

    if (videoFile.size <= 0 || videoFile.size > MAX_REEL_FILE_SIZE_BYTES) {
      setErrorMessage(
        isRtl
          ? 'حجم الفيديو يجب أن يكون أقل من 500 ميغابايت.'
          : 'Video file must be under 500 MB.'
      );
      return;
    }
    if (selectedDuration <= 0 || selectedDuration > MAX_REEL_DURATION_SECONDS + 0.05) {
      setErrorMessage(
        isRtl
          ? 'مدة المقطع لا يمكن أن تتجاوز 90 ثانية.'
          : 'Reel clip duration cannot exceed 90 seconds.'
      );
      return;
    }

    setIsPublishing(true);
    setIsPaused(false);
    setErrorMessage('');
    if (!isRetry) {
      setUploadProgress(1);
      setUploadStage('thumbnail');
    } else {
      setUploadStage('video');
    }

    try {
      if (!isRetry || !thumbnailBlobRef.current) {
        let thumbBlob: Blob | null = null;
        if (previewVideoRef.current) {
          previewVideoRef.current.pause();
          const finalFilter = buildRealTimeCssFilter(activeFilter, filterIntensity, false);
          thumbBlob = await captureThumbnailAtTime(
            previewVideoRef.current,
            trimStart,
            finalFilter
          );
        }
        thumbnailBlobRef.current = thumbBlob;
      }

      await publishReel({
        file: videoFile,
        thumbnailBlob: thumbnailBlobRef.current,
        caption,
        trimStart,
        trimEnd,
        totalDuration: videoDuration,
        onProgress: (p, stage) => {
          setUploadProgress(p);
          if (stage && (stage === 'thumbnail' || stage === 'video' || stage === 'saving')) {
            setUploadStage(stage);
          }
        },
        onStageChange: (stage) => {
          if (stage !== 'done') {
            setUploadStage(stage);
          }
        },
        onTaskCreated: (_task, ctrl) => {
          controllerRef.current = ctrl;
        },
        onResumableSession: (session) => {
          resumableSessionRef.current = session;
        },
        controllerRef,
        existingReelId: isRetry ? resumableSessionRef.current?.reelId : null,
        resumeUploadUrl: isRetry ? resumableSessionRef.current?.uploadUrl : undefined,
        resumeBytesTransferred: isRetry ? resumableSessionRef.current?.bytesTransferred : undefined,
      });

      resumableSessionRef.current = null;
      setIsPublishing(false);
      onPublished();
    } catch (err: any) {
      const msg = err?.message || '';
      if (msg.includes('canceled') || msg.includes('cancelled')) {
        setIsPublishing(false);
        setIsPaused(false);
        setUploadStage('idle');
        setUploadProgress(0);
        return;
      }
      setErrorMessage(
        msg && !String(msg).startsWith('{')
          ? msg
          : isRtl
            ? 'تعذر نشر الريل. تحقق من الاتصال وحاول مجدداً.'
            : 'Could not publish reel. Check your connection and try again.'
      );
      setIsPublishing(false);
      setIsPaused(false);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!videoFile || !canPublish) return;
    await executePublish(false);
  };

  const handleCancelUpload = () => {
    if (controllerRef.current) {
      controllerRef.current.cancel();
      controllerRef.current = null;
    }
    resumableSessionRef.current = null;
    setIsPublishing(false);
    setIsPaused(false);
    setUploadStage('idle');
    setUploadProgress(0);
    setErrorMessage('');
  };

  const handlePauseUpload = () => {
    if (controllerRef.current) {
      const ok = controllerRef.current.pause();
      if (ok) {
        setIsPaused(true);
      }
    }
  };

  const handleResumeUpload = () => {
    if (controllerRef.current) {
      const ok = controllerRef.current.resume();
      if (ok) {
        setIsPaused(false);
        return;
      }
    }
    executePublish(true);
  };

  const handleRetryUpload = () => {
    if (controllerRef.current && controllerRef.current.isPaused()) {
      const ok = controllerRef.current.resume();
      if (ok) {
        setIsPaused(false);
        setErrorMessage('');
        return;
      }
    }
    executePublish(true);
  };

  return (
    <div
      className="flex-1 min-h-0 flex flex-col bg-slate-50 dark:bg-[#040B0E] text-slate-900 dark:text-slate-100"
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      <header className="px-4 py-3 bg-white dark:bg-[#08151B] border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 pt-[max(14px,env(safe-area-inset-top))] sm:pt-3.5">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            disabled={isPublishing}
            onClick={() => {
              stopCameraStream();
              onBack();
            }}
            aria-label={isRtl ? 'رجوع' : 'Back'}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            <BackIcon className="w-5 h-5" />
          </button>
          <h2 className="text-base font-bold text-[#112330] dark:text-white truncate">
            {isRtl ? 'استوديو أضواء هلا' : 'Hala Stage Studio'}
          </h2>
        </div>

        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
          {isRtl ? activeFilter.labelAr : activeFilter.labelEn} ·{' '}
          {isRtl ? 'حتى 90 ثانية' : '90s max'}
        </span>
      </header>

      <form
        onSubmit={handlePublish}
        className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 pb-[max(24px,env(safe-area-inset-bottom))]"
      >
        <div className="max-w-lg mx-auto space-y-5">
          {/* Capture Source Switcher (Upload Video vs Live Camera) */}
          {!videoFile && (
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-200/75 dark:bg-[#0D1E26]">
              <button
                type="button"
                onClick={() => setMode('camera')}
                className={`min-h-[42px] rounded-lg text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  mode === 'camera'
                    ? 'bg-[#087F75] text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Camera className="w-4 h-4" />
                <span>{isRtl ? 'تصوير مباشر بالفلاتر' : 'Live Camera & Filters'}</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('upload')}
                className={`min-h-[42px] rounded-lg text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  mode === 'upload'
                    ? 'bg-[#087F75] text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Upload className="w-4 h-4" />
                <span>{isRtl ? 'رفع من الجهاز' : 'Upload Video'}</span>
              </button>
            </div>
          )}

          {/* Mode A: Live Camera Stage with Real-Time Instagram-Style Filter Overlay */}
          {!videoFile && mode === 'camera' && (
            <div className="space-y-4">
              <div
                onTouchStart={handleStageTouchStart}
                onTouchEnd={handleStageTouchEnd}
                className="relative rounded-3xl overflow-hidden bg-[#040B0E] aspect-[9/16] max-h-[520px] mx-auto flex items-center justify-center border border-[#087F75]/35 shadow-xl"
              >
                <video
                  ref={liveCameraVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-cover transition-[filter] duration-150 ${
                    facingMode === 'user' ? 'scale-x-[-1]' : ''
                  }`}
                  style={{ filter: liveCssFilter }}
                />

                <WebLiveFilterAtmosphere
                  filter={activeFilter}
                  intensity={filterIntensity}
                  bypass={comparingOriginal}
                />

                {/* Top live recording status */}
                {isRecording && (
                  <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-rose-600/90 text-white text-xs font-bold tabular-nums">
                    ● {formatDurationSeconds(recordElapsed)} / {formatDurationSeconds(MAX_REEL_DURATION_SECONDS)}
                  </div>
                )}

                {/* Instagram-style vertical side rail */}
                <div
                  className={`absolute top-3 ${
                    isRtl ? 'left-3' : 'right-3'
                  } z-20 flex flex-col gap-2`}
                >
                  <button
                    type="button"
                    disabled={isRecording}
                    onClick={() =>
                      setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))
                    }
                    aria-label={isRtl ? 'تبديل الكاميرا' : 'Flip camera'}
                    className="min-w-[44px] min-h-[44px] rounded-2xl bg-[#040B0E]/60 hover:bg-[#087F75]/75 border border-white/15 text-white flex items-center justify-center backdrop-blur-md cursor-pointer disabled:opacity-40"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFilterOverlay((v) => !v)}
                    aria-label={isRtl ? 'الفلاتر' : 'Toggle filters'}
                    className={`min-w-[44px] min-h-[44px] rounded-2xl border flex items-center justify-center backdrop-blur-md transition-colors cursor-pointer ${
                      showFilterOverlay
                        ? 'bg-[#087F75]/80 border-[#F5C451] text-[#F5C451]'
                        : 'bg-[#040B0E]/60 border-white/15 text-white hover:bg-[#087F75]/60'
                    }`}
                  >
                    <Sparkles className="w-4 h-4" />
                  </button>
                </div>

                {cameraError && (
                  <div className="absolute inset-0 z-30 bg-[#040B0E]/90 flex flex-col items-center justify-center p-6 text-center gap-3">
                    <Camera className="w-10 h-10 text-[#F5C451]" />
                    <p className="text-sm font-semibold text-white">{cameraError}</p>
                    <button
                      type="button"
                      onClick={() => setMode('upload')}
                      className="min-h-[42px] px-5 rounded-xl bg-[#087F75] text-white text-xs font-bold cursor-pointer"
                    >
                      {isRtl ? 'اختر فيديو من الجهاز' : 'Choose Video From Device'}
                    </button>
                  </div>
                )}

                {!cameraError && (
                  <WebReelFilterOverlay
                    visible={showFilterOverlay && !isRecording}
                    activeFilterId={activeFilterId}
                    intensity={filterIntensity}
                    isRtl={isRtl}
                    comparing={comparingOriginal}
                    onSelectFilter={setActiveFilterId}
                    onChangeIntensity={setFilterIntensity}
                    onCompareChange={setComparingOriginal}
                  />
                )}
              </div>

              {/* Emerald-Gold Concentric Record Shutter */}
              {cameraReady && !cameraError && (
                <div className="flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleLiveRecord}
                    aria-label={isRecording ? 'Stop recording' : 'Start recording'}
                    className={`w-[72px] h-[72px] rounded-full border-4 flex items-center justify-center transition-transform active:scale-95 cursor-pointer ${
                      isRecording ? 'border-rose-500' : 'border-[#F5C451]'
                    }`}
                  >
                    {isRecording ? (
                      <Square className="w-6 h-6 fill-rose-500 text-rose-500" />
                    ) : (
                      <span className="w-[54px] h-[54px] rounded-full bg-[#087F75] block" />
                    )}
                  </button>
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {isRecording
                      ? isRtl
                        ? 'اضغط للإيقاف'
                        : 'Tap to stop'
                      : isRtl
                        ? 'اضغط للتسجيل · جرب الفلاتر مباشرة'
                        : 'Tap to record · Preview filters live'}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Mode B: File Picker */}
          {!videoFile && mode === 'upload' && (
            <label className="block rounded-3xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A171D] hover:border-[#087F75] transition-colors p-8 text-center cursor-pointer">
              <div className="w-14 h-14 rounded-2xl bg-teal-50 dark:bg-[#087F75]/20 text-[#087F75] dark:text-[#14B8A6] flex items-center justify-center mx-auto mb-3">
                <Upload className="w-7 h-7" />
              </div>
              <p className="text-sm font-bold text-[#112330] dark:text-white">
                {isRtl ? 'اختر فيديو للريل' : 'Choose a video for your Reel'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {isRtl
                  ? 'MP4 أو WebM أو MOV · حتى 500 ميغابايت · مع فلاتر فورية'
                  : 'MP4, WebM, or MOV · Up to 500 MB · With live Hala filters'}
              </p>
              <span className="inline-flex items-center justify-center mt-4 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#087F75] text-white text-xs font-semibold">
                {isRtl ? 'تحديد فيديو' : 'Select Video'}
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/*"
                onChange={handleFileSelected}
                className="sr-only"
              />
            </label>
          )}

          {/* Post-Select / Post-Record Video Preview Stage + Real-Time Filter Overlay */}
          {videoFile && (
            <div className="space-y-4">
              <div
                onTouchStart={handleStageTouchStart}
                onTouchEnd={handleStageTouchEnd}
                className="relative rounded-3xl overflow-hidden bg-[#040B0E] aspect-[9/16] max-h-[500px] mx-auto flex items-center justify-center border border-[#087F75]/35 shadow-xl"
              >
                <video
                  ref={previewVideoRef}
                  src={previewUrl}
                  controls={!showFilterOverlay}
                  autoPlay
                  loop
                  playsInline
                  onLoadedMetadata={handleLoadedMetadata}
                  onTimeUpdate={handlePreviewTimeUpdate}
                  className="w-full h-full object-cover transition-[filter] duration-150"
                  style={{ filter: liveCssFilter }}
                />

                <WebLiveFilterAtmosphere
                  filter={activeFilter}
                  intensity={filterIntensity}
                  bypass={comparingOriginal}
                />

                {/* Top-right floating Instagram-style controls */}
                {!isPublishing && (
                  <div
                    className={`absolute top-3 ${
                      isRtl ? 'left-3' : 'right-3'
                    } z-20 flex flex-col gap-2`}
                  >
                    <button
                      type="button"
                      onClick={clearSelectedVideo}
                      aria-label={isRtl ? 'إزالة الفيديو' : 'Remove video'}
                      className="min-w-[42px] min-h-[42px] rounded-2xl bg-[#040B0E]/65 hover:bg-black/85 border border-white/15 text-white flex items-center justify-center backdrop-blur-md cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowFilterOverlay((v) => !v)}
                      aria-label={isRtl ? 'تبديل الفلاتر' : 'Toggle real-time filters'}
                      className={`min-w-[42px] min-h-[42px] rounded-2xl border flex items-center justify-center backdrop-blur-md transition-colors cursor-pointer ${
                        showFilterOverlay
                          ? 'bg-[#087F75]/85 border-[#F5C451] text-[#F5C451]'
                          : 'bg-[#040B0E]/65 border-white/15 text-white hover:bg-[#087F75]/70'
                      }`}
                    >
                      <Sparkles className="w-4 h-4" />
                    </button>
                  </div>
                )}

                <WebReelFilterOverlay
                  visible={showFilterOverlay && !isPublishing}
                  activeFilterId={activeFilterId}
                  intensity={filterIntensity}
                  isRtl={isRtl}
                  comparing={comparingOriginal}
                  onSelectFilter={setActiveFilterId}
                  onChangeIntensity={setFilterIntensity}
                  onCompareChange={setComparingOriginal}
                  onCloseTray={() => setShowFilterOverlay(false)}
                />
              </div>

              {/* Trim Controls (90s limit) */}
              {videoDuration > 0 && (
                <div className="rounded-2xl bg-white dark:bg-[#0A171D] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#112330] dark:text-white">
                      <Scissors className="w-4 h-4 text-[#087F75] dark:text-[#14B8A6]" />
                      <span>{isRtl ? 'تحديد المقطع' : 'Trim clip'}</span>
                    </div>
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                      {formatDurationSeconds(trimStart)} – {formatDurationSeconds(trimEnd)} ·{' '}
                      {Math.round(selectedDuration)}s / {MAX_REEL_DURATION_SECONDS}s
                    </span>
                  </div>

                  {videoDuration > MAX_REEL_DURATION_SECONDS && (
                    <p className="text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl px-3 py-2">
                      {isRtl
                        ? 'يتجاوز الفيديو 90 ثانية؛ تم تحديد أول 90 ثانية ويمكنك تحريك البداية والنهاية.'
                        : 'Video is longer than 90s. Adjust the start and end sliders to pick up to 90s.'}
                    </p>
                  )}

                  <div className="space-y-2.5">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                      <div className="flex justify-between mb-1">
                        <span>{isRtl ? 'البداية' : 'Start'}</span>
                        <span className="tabular-nums">{formatDurationSeconds(trimStart)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0, videoDuration - 1)}
                        step={0.5}
                        disabled={isPublishing}
                        value={trimStart}
                        onChange={(e) => handleStartChange(Number.parseFloat(e.target.value))}
                        className="w-full accent-[#087F75] cursor-pointer"
                      />
                    </label>

                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                      <div className="flex justify-between mb-1">
                        <span>{isRtl ? 'النهاية' : 'End'}</span>
                        <span className="tabular-nums">{formatDurationSeconds(trimEnd)}</span>
                      </div>
                      <input
                        type="range"
                        min={Math.min(videoDuration, trimStart + 1)}
                        max={videoDuration}
                        step={0.5}
                        disabled={isPublishing}
                        value={trimEnd}
                        onChange={(e) => handleEndChange(Number.parseFloat(e.target.value))}
                        className="w-full accent-[#087F75] cursor-pointer"
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* Caption */}
              <div className="rounded-2xl bg-white dark:bg-[#0A171D] border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <label className="block text-xs font-bold text-[#112330] dark:text-white">
                  {isRtl ? 'الوصف' : 'Caption'}
                  <textarea
                    rows={3}
                    dir="auto"
                    maxLength={MAX_REEL_CAPTION_LENGTH}
                    disabled={isPublishing}
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    placeholder={isRtl ? 'اكتب وصفاً للريل…' : 'Write a caption for your reel…'}
                    className="mt-2 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1F27] p-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-hidden focus:bg-white dark:focus:bg-[#112630] focus:border-[#087F75] resize-y"
                  />
                </label>
                <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums text-end">
                  {caption.length}/{MAX_REEL_CAPTION_LENGTH}
                </div>
              </div>
            </div>
          )}

          {/* Upload progress & In-Flight Controls */}
          {(isPublishing || isPaused) && (
            <div className="rounded-2xl bg-white dark:bg-[#0A171D] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs font-semibold text-[#112330] dark:text-white">
                <span className="inline-flex items-center gap-2">
                  {isPaused ? (
                    <Pause className="w-4 h-4 text-amber-500" />
                  ) : (
                    <Loader2 className="w-4 h-4 animate-spin text-[#087F75] dark:text-[#14B8A6]" />
                  )}
                  <span>
                    {isPaused
                      ? isRtl
                        ? 'تم إيقاف الرفع مؤقتاً'
                        : 'Upload paused'
                      : uploadStage === 'thumbnail'
                        ? isRtl
                          ? 'جارٍ تجهيز الغلاف…'
                          : 'Preparing cover…'
                        : uploadStage === 'saving'
                          ? isRtl
                            ? 'جارٍ نشر الريل…'
                            : 'Publishing Reel…'
                          : isRtl
                            ? 'جارٍ رفع الفيديو…'
                            : 'Uploading video…'}
                  </span>
                </span>
                <span className="tabular-nums font-bold text-sm text-[#087F75] dark:text-[#F5C451]">
                  {uploadProgress}%
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#087F75] to-[#F5C451] transition-all duration-150 rounded-full"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                {uploadStage === 'video' &&
                  (isPaused ? (
                    <button
                      type="button"
                      onClick={handleResumeUpload}
                      className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-[#087F75] hover:bg-[#06685F] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{isRtl ? 'استئناف الرفع' : 'Resume Upload'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handlePauseUpload}
                      className="flex-1 min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>{isRtl ? 'إيقاف مؤقت' : 'Pause'}</span>
                    </button>
                  ))}

                <button
                  type="button"
                  onClick={handleCancelUpload}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-700 dark:text-rose-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{isRtl ? 'إلغاء' : 'Cancel'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Error Message with Retry */}
          {errorMessage && (
            <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-4 space-y-3">
              <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-300">
                {errorMessage}
              </p>
              <div className="flex items-center gap-2">
                {videoFile && (
                  <button
                    type="button"
                    onClick={handleRetryUpload}
                    className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-[#087F75] hover:bg-[#06685F] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{isRtl ? 'إعادة المحاولة' : 'Retry'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCancelUpload}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
                >
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              disabled={isPublishing}
              onClick={() => {
                stopCameraStream();
                onBack();
              }}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0A171D] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {isRtl ? 'إغلاق' : 'Close'}
            </button>
            <button
              type="submit"
              disabled={!canPublish}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#F5C451] hover:bg-[#eab33a] disabled:opacity-50 text-[#04241F] text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {isPublishing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{uploadProgress}%</span>
                </>
              ) : (
                <>
                  <Film className="w-4 h-4" />
                  <span>{isRtl ? 'نشر الريل' : 'Publish Reel'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};

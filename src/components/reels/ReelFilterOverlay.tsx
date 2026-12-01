import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, SlidersHorizontal, Sparkles } from 'lucide-react';

export type WebHalaFilterId =
  | 'original'
  | 'hala_emerald'
  | 'alula_gold'
  | 'riyadh_dusk'
  | 'pearl_noor'
  | 'diriyah_film'
  | 'red_sea'
  | 'majlis_noir';

export interface WebHalaReelFilter {
  id: WebHalaFilterId;
  labelEn: string;
  labelAr: string;
  subtitleEn: string;
  subtitleAr: string;
  /** Parameters interpolated cleanly by intensity (0..1) */
  contrast: number; // default 1
  saturate: number; // default 1
  brightness: number; // default 1
  sepia: number; // default 0
  hueRotateDeg: number; // default 0
  grayscale: number; // default 0
  /** Atmospheric gradient wash laid on top of the live video */
  overlayGradient: string;
  overlayOpacity: number;
  vignetteOpacity: number;
  /** Swatch styling for the Instagram-style lens orb */
  orbGradient: string;
  glyph: string;
}

export const WEB_HALA_REEL_FILTERS: WebHalaReelFilter[] = [
  {
    id: 'original',
    labelEn: 'Original',
    labelAr: 'طبيعي',
    subtitleEn: 'Pure ungraded lens',
    subtitleAr: 'نقاء طبيعي بدون تعديل',
    contrast: 1,
    saturate: 1,
    brightness: 1,
    sepia: 0,
    hueRotateDeg: 0,
    grayscale: 0,
    overlayGradient: 'none',
    overlayOpacity: 0,
    vignetteOpacity: 0,
    orbGradient: 'linear-gradient(135deg, #1E293B 0%, #64748B 100%)',
    glyph: '◎',
  },
  {
    id: 'hala_emerald',
    labelEn: 'Hala Emerald',
    labelAr: 'زمرد هلا',
    subtitleEn: 'Signature emerald & gold cinema',
    subtitleAr: 'زمرد وذهب هلا السينمائي',
    contrast: 1.12,
    saturate: 1.18,
    brightness: 1.02,
    sepia: 0.08,
    hueRotateDeg: -6,
    grayscale: 0,
    overlayGradient:
      'linear-gradient(155deg, rgba(245, 196, 81, 0.22) 0%, rgba(8, 127, 117, 0.28) 55%, rgba(2, 44, 41, 0.34) 100%)',
    overlayOpacity: 0.85,
    vignetteOpacity: 0.35,
    orbGradient: 'linear-gradient(135deg, #087F75 0%, #14B8A6 52%, #F5C451 100%)',
    glyph: '✦',
  },
  {
    id: 'alula_gold',
    labelEn: 'AlUla Gold',
    labelAr: 'ذهبي العلا',
    subtitleEn: 'Desert golden-hour luminescence',
    subtitleAr: 'إشراقة شمس العلا الذهبية',
    contrast: 1.08,
    saturate: 1.24,
    brightness: 1.05,
    sepia: 0.26,
    hueRotateDeg: -8,
    grayscale: 0,
    overlayGradient:
      'linear-gradient(160deg, rgba(253, 230, 138, 0.24) 0%, rgba(245, 196, 81, 0.2) 50%, rgba(120, 53, 15, 0.28) 100%)',
    overlayOpacity: 0.82,
    vignetteOpacity: 0.32,
    orbGradient: 'linear-gradient(135deg, #F5C451 0%, #D97706 100%)',
    glyph: '☀',
  },
  {
    id: 'riyadh_dusk',
    labelEn: 'Riyadh Dusk',
    labelAr: 'غروب الرياض',
    subtitleEn: 'Teal shadows & sunset copper',
    subtitleAr: 'ظلال فيروزية وغروب نحاسي',
    contrast: 1.16,
    saturate: 1.2,
    brightness: 0.96,
    sepia: 0.14,
    hueRotateDeg: -10,
    grayscale: 0,
    overlayGradient:
      'linear-gradient(180deg, rgba(234, 88, 12, 0.24) 0%, rgba(15, 118, 110, 0.26) 62%, rgba(4, 47, 46, 0.42) 100%)',
    overlayOpacity: 0.88,
    vignetteOpacity: 0.42,
    orbGradient: 'linear-gradient(135deg, #EA580C 0%, #0F766E 100%)',
    glyph: '◐',
  },
  {
    id: 'pearl_noor',
    labelEn: 'Pearl Noor',
    labelAr: 'نور اللؤلؤ',
    subtitleEn: 'Luminous ivory lift & clarity',
    subtitleAr: 'إضاءة لؤلؤية ناعمة ونقية',
    contrast: 0.96,
    saturate: 1.08,
    brightness: 1.12,
    sepia: 0.1,
    hueRotateDeg: 4,
    grayscale: 0,
    overlayGradient:
      'linear-gradient(145deg, rgba(255, 255, 255, 0.22) 0%, rgba(254, 243, 199, 0.16) 55%, rgba(20, 184, 166, 0.14) 100%)',
    overlayOpacity: 0.78,
    vignetteOpacity: 0.14,
    orbGradient: 'linear-gradient(135deg, #FEF3C7 0%, #2DD4BF 100%)',
    glyph: '✧',
  },
  {
    id: 'diriyah_film',
    labelEn: 'Diriyah 35mm',
    labelAr: 'أفلام الدرعية',
    subtitleEn: 'Vintage sandstone film grain mood',
    subtitleAr: 'طابع سينمائي تراثي دافئ',
    contrast: 1.14,
    saturate: 0.92,
    brightness: 0.98,
    sepia: 0.34,
    hueRotateDeg: -4,
    grayscale: 0.08,
    overlayGradient:
      'linear-gradient(180deg, rgba(245, 196, 81, 0.16) 0%, rgba(180, 83, 9, 0.2) 55%, rgba(69, 26, 3, 0.42) 100%)',
    overlayOpacity: 0.85,
    vignetteOpacity: 0.48,
    orbGradient: 'linear-gradient(135deg, #B45309 0%, #F5C451 100%)',
    glyph: '▣',
  },
  {
    id: 'red_sea',
    labelEn: 'Red Sea',
    labelAr: 'البحر الأحمر',
    subtitleEn: 'Crisp coastal emerald brilliance',
    subtitleAr: 'صفاء ساحلي زمردي مشرق',
    contrast: 1.1,
    saturate: 1.22,
    brightness: 1.04,
    sepia: 0,
    hueRotateDeg: 10,
    grayscale: 0,
    overlayGradient:
      'linear-gradient(160deg, rgba(56, 189, 248, 0.18) 0%, rgba(13, 148, 136, 0.24) 58%, rgba(8, 47, 73, 0.32) 100%)',
    overlayOpacity: 0.82,
    vignetteOpacity: 0.26,
    orbGradient: 'linear-gradient(135deg, #0D9488 0%, #38BDF8 100%)',
    glyph: '◈',
  },
  {
    id: 'majlis_noir',
    labelEn: 'Majlis Noir',
    labelAr: 'نوار المجلس',
    subtitleEn: 'High-contrast obsidian & gold tint',
    subtitleAr: 'تباين ليلي عميق بلمسة ذهبية',
    contrast: 1.28,
    saturate: 0.22,
    brightness: 0.95,
    sepia: 0.18,
    hueRotateDeg: 0,
    grayscale: 0.72,
    overlayGradient:
      'linear-gradient(180deg, rgba(245, 196, 81, 0.12) 0%, rgba(4, 11, 14, 0.24) 50%, rgba(2, 6, 23, 0.48) 100%)',
    overlayOpacity: 0.9,
    vignetteOpacity: 0.56,
    orbGradient: 'linear-gradient(135deg, #0F172A 0%, #334155 58%, #F5C451 100%)',
    glyph: '◆',
  },
];

export function getWebHalaFilter(id: WebHalaFilterId): WebHalaReelFilter {
  return WEB_HALA_REEL_FILTERS.find((f) => f.id === id) ?? WEB_HALA_REEL_FILTERS[0];
}

/**
 * Computes a real-time CSS `filter` string interpolated smoothly by intensity (0..1).
 * Works on both `<video>` elements and `<canvas>` 2D contexts (`ctx.filter`).
 */
export function buildRealTimeCssFilter(
  filter: WebHalaReelFilter,
  intensity: number,
  bypass = false
): string {
  const t = bypass ? 0 : Math.max(0, Math.min(1, intensity));
  if (filter.id === 'original' || t <= 0.01) return 'none';

  const lerp = (base: number, target: number) => base + (target - base) * t;
  const contrast = lerp(1, filter.contrast).toFixed(3);
  const saturate = lerp(1, filter.saturate).toFixed(3);
  const brightness = lerp(1, filter.brightness).toFixed(3);
  const sepia = lerp(0, filter.sepia).toFixed(3);
  const grayscale = lerp(0, filter.grayscale).toFixed(3);
  const hue = (filter.hueRotateDeg * t).toFixed(1);

  return `contrast(${contrast}) saturate(${saturate}) brightness(${brightness}) sepia(${sepia}) grayscale(${grayscale}) hue-rotate(${hue}deg)`;
}

/**
 * Renders the atmospheric gradient + radial vignette layers directly over the video stage.
 */
interface WebLiveFilterAtmosphereProps {
  filter: WebHalaReelFilter;
  intensity: number;
  bypass?: boolean;
}

export const WebLiveFilterAtmosphere: React.FC<WebLiveFilterAtmosphereProps> = ({
  filter,
  intensity,
  bypass = false,
}) => {
  const t = bypass ? 0 : Math.max(0, Math.min(1, intensity));
  if (filter.id === 'original' || t <= 0.01) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {filter.overlayGradient !== 'none' && (
        <div
          className="absolute inset-0 transition-opacity duration-150 mix-blend-soft-light"
          style={{
            backgroundImage: filter.overlayGradient,
            opacity: filter.overlayOpacity * t,
          }}
        />
      )}
      {filter.vignetteOpacity > 0 && (
        <div
          className="absolute inset-0 transition-opacity duration-150"
          style={{
            background:
              'radial-gradient(circle at 50% 48%, rgba(4,11,14,0) 48%, rgba(4,11,14,0.86) 100%)',
            opacity: filter.vignetteOpacity * t,
          }}
        />
      )}
    </div>
  );
};

interface WebReelFilterOverlayProps {
  visible: boolean;
  activeFilterId: WebHalaFilterId;
  intensity: number;
  isRtl: boolean;
  comparing: boolean;
  onSelectFilter: (id: WebHalaFilterId) => void;
  onChangeIntensity: (next: number) => void;
  onCompareChange: (comparing: boolean) => void;
  onCloseTray?: () => void;
}

export const WebReelFilterOverlay: React.FC<WebReelFilterOverlayProps> = ({
  visible,
  activeFilterId,
  intensity,
  isRtl,
  comparing,
  onSelectFilter,
  onChangeIntensity,
  onCompareChange,
  onCloseTray,
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [toastVisible, setToastVisible] = useState(false);
  const [showSlider, setShowSlider] = useState(true);
  const firstRenderRef = useRef(true);

  const activeIndex = Math.max(
    0,
    WEB_HALA_REEL_FILTERS.findIndex((f) => f.id === activeFilterId)
  );
  const activeFilter = WEB_HALA_REEL_FILTERS[activeIndex] ?? WEB_HALA_REEL_FILTERS[0];

  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    setToastVisible(true);
    const timer = window.setTimeout(() => setToastVisible(false), 1100);
    return () => window.clearTimeout(timer);
  }, [activeFilterId]);

  useEffect(() => {
    const container = scrollerRef.current;
    if (!container || !visible) return;
    const activeBtn = container.querySelector<HTMLButtonElement>(
      `button[data-filter-id="${activeFilterId}"]`
    );
    activeBtn?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [activeFilterId, visible]);

  const stepFilter = (delta: number) => {
    const nextIdx =
      (activeIndex + delta + WEB_HALA_REEL_FILTERS.length) % WEB_HALA_REEL_FILTERS.length;
    onSelectFilter(WEB_HALA_REEL_FILTERS[nextIdx].id);
  };

  if (!visible) return null;

  const pct = Math.round(intensity * 100);

  return (
    <>
      {/* Instagram-style transient editorial filter title toast */}
      <div
        aria-live="polite"
        className={`pointer-events-none absolute inset-x-0 top-[34%] z-20 flex flex-col items-center transition-all duration-200 ${
          toastVisible ? 'opacity-100 scale-100' : 'opacity-0 scale-95'
        }`}
      >
        <div className="px-5 py-2.5 rounded-2xl bg-[#040B0E]/60 backdrop-blur-md text-center">
          <p className="text-lg font-extrabold tracking-tight text-white">
            {isRtl ? activeFilter.labelAr : activeFilter.labelEn}
          </p>
          <div className="w-8 h-0.5 bg-[#F5C451] mx-auto my-1 rounded-full" />
          <p className="text-[11px] font-medium text-slate-200">
            {isRtl ? activeFilter.subtitleAr : activeFilter.subtitleEn}
          </p>
        </div>
      </div>

      {/* Bottom floating Instagram-aesthetic real-time lens dock */}
      <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-[#040B0E]/92 via-[#040B0E]/72 to-transparent pt-7 pb-3 px-3 space-y-2.5">
        {/* Real-time intensity slider & Hold-to-Compare */}
        {activeFilter.id !== 'original' && showSlider && (
          <div className="flex items-center gap-2.5 px-1">
            <button
              type="button"
              onMouseDown={() => onCompareChange(true)}
              onMouseUp={() => onCompareChange(false)}
              onMouseLeave={() => onCompareChange(false)}
              onTouchStart={() => onCompareChange(true)}
              onTouchEnd={() => onCompareChange(false)}
              className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                comparing
                  ? 'bg-[#F5C451] text-[#04241F] border-[#F5C451]'
                  : 'bg-[#040B0E]/65 text-[#F5C451] border-[#F5C451]/45 hover:bg-[#087F75]/40'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>
                {comparing
                  ? isRtl
                    ? 'الأصلي'
                    : 'Original'
                  : isRtl
                    ? 'قارن'
                    : 'Compare'}
              </span>
            </button>

            <input
              type="range"
              min={5}
              max={100}
              step={1}
              value={pct}
              aria-label={isRtl ? 'شدة الفلتر' : 'Filter intensity'}
              onChange={(e) => onChangeIntensity(Number(e.target.value) / 100)}
              className="flex-1 h-1.5 rounded-full accent-[#F5C451] cursor-pointer"
            />

            <span className="text-[11px] font-bold text-slate-100 tabular-nums w-9 text-end shrink-0">
              {pct}%
            </span>
          </div>
        )}

        {/* Active filter name & quick utility controls */}
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-[#F5C451] shrink-0" />
            <span className="text-xs font-bold text-white truncate">
              {isRtl ? activeFilter.labelAr : activeFilter.labelEn}
            </span>
            <span aria-hidden="true" className="text-[#F5C451] text-xs font-bold">
              ·
            </span>
            <span className="text-[11px] text-slate-300 truncate">
              {isRtl ? activeFilter.subtitleAr : activeFilter.subtitleEn}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {activeFilter.id !== 'original' && (
              <button
                type="button"
                onClick={() => setShowSlider((s) => !s)}
                aria-label={isRtl ? 'شدة الفلتر' : 'Toggle intensity slider'}
                className={`min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                  showSlider
                    ? 'bg-[#087F75]/60 text-[#F5C451]'
                    : 'bg-white/10 text-slate-200 hover:bg-white/20'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>
            )}
            {onCloseTray && (
              <button
                type="button"
                onClick={onCloseTray}
                className="min-h-[34px] px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white cursor-pointer"
              >
                {isRtl ? 'تم' : 'Done'}
              </button>
            )}
          </div>
        </div>

        {/* Instagram-style horizontal lens tray with emerald/gold center reticle */}
        <div className="relative flex items-center gap-1">
          <button
            type="button"
            onClick={() => stepFilter(isRtl ? 1 : -1)}
            aria-label={isRtl ? 'الفلتر السابق' : 'Previous filter'}
            className="min-w-[34px] min-h-[34px] rounded-full bg-black/50 hover:bg-[#087F75]/70 text-white flex items-center justify-center cursor-pointer shrink-0 border border-white/15"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div
            ref={scrollerRef}
            className="flex-1 flex items-center gap-2.5 overflow-x-auto no-scrollbar py-1.5 px-2 scroll-smooth snap-x snap-mandatory"
          >
            {WEB_HALA_REEL_FILTERS.map((item) => {
              const selected = item.id === activeFilterId;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-filter-id={item.id}
                  onClick={() => onSelectFilter(item.id)}
                  className="snap-center shrink-0 flex flex-col items-center gap-1 cursor-pointer group focus:outline-hidden"
                >
                  <div
                    className={`rounded-full p-[3px] transition-transform duration-150 ${
                      selected
                        ? 'scale-110 bg-gradient-to-tr from-[#087F75] via-[#14B8A6] to-[#F5C451] shadow-[0_0_16px_rgba(245,196,81,0.45)]'
                        : 'bg-white/25 hover:bg-white/45'
                    }`}
                  >
                    <div
                      className="w-11 h-11 rounded-full flex items-center justify-center text-white text-base font-bold border border-[#040B0E]/60"
                      style={{ backgroundImage: item.orbGradient }}
                    >
                      <span className="drop-shadow-xs">{item.glyph}</span>
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-semibold whitespace-nowrap transition-colors ${
                      selected ? 'text-[#F5C451]' : 'text-slate-300 group-hover:text-white'
                    }`}
                  >
                    {isRtl ? item.labelAr : item.labelEn}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => stepFilter(isRtl ? -1 : 1)}
            aria-label={isRtl ? 'الفلتر التالي' : 'Next filter'}
            className="min-w-[34px] min-h-[34px] rounded-full bg-black/50 hover:bg-[#087F75]/70 text-white flex items-center justify-center cursor-pointer shrink-0 border border-white/15"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </>
  );
};

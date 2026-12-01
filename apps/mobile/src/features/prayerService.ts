/**
 * Pure-math Prayer Times (Muslim World League), Qibla bearing, and Hijri calendar utilities
 * for Hala Chat React Native (zero external APIs, instant offline calculation).
 */

export type PrayerName = 'Fajr' | 'Dhuhr' | 'Asr' | 'Maghrib' | 'Isha';

export interface DailyPrayerTimes {
  fajr: string;
  dhuhr: string;
  asr: string;
  maghrib: string;
  isha: string;
}

export interface NextPrayerInfo {
  name: PrayerName;
  time: string;
  remainingMs: number;
  remainingFormatted: string;
}

export interface HijriDateInfo {
  day: number;
  month: number;
  year: number;
  monthNameEn: string;
  monthNameAr: string;
}

export interface QiblaAlignmentInfo {
  signedDeltaDeg: number;
  absDeltaDeg: number;
  needleDeg: number;
  isAligned: boolean;
}

export interface CityLocationPreset {
  id: string;
  nameEn: string;
  nameAr: string;
  lat: number;
  lng: number;
}

const MECCA_LAT = 21.4225;
const MECCA_LNG = 39.8262;
const MWL_FAJR_ANGLE = 18;
const MWL_ISHA_ANGLE = 17;
const SUNSET_ANGLE = 0.833;
const ASR_SHADOW_FACTOR = 1;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

const HIJRI_MONTHS_EN = [
  'Muharram',
  'Safar',
  "Rabi' al-Awwal",
  "Rabi' al-Thani",
  'Jumada al-Ula',
  'Jumada al-Akhirah',
  'Rajab',
  "Sha'ban",
  'Ramadan',
  'Shawwal',
  "Dhu al-Qi'dah",
  'Dhu al-Hijjah',
];

const HIJRI_MONTHS_AR = [
  'محرم',
  'صفر',
  'ربيع الأول',
  'ربيع الآخر',
  'جمادى الأولى',
  'جمادى الآخرة',
  'رجب',
  'شعبان',
  'رمضان',
  'شوال',
  'ذو القعدة',
  'ذو الحجة',
];

export const PRAYER_CITY_PRESETS: CityLocationPreset[] = [
  { id: 'riyadh', nameEn: 'Riyadh', nameAr: 'الرياض', lat: 24.7136, lng: 46.6753 },
  { id: 'mecca', nameEn: 'Makkah', nameAr: 'مكة المكرمة', lat: 21.4225, lng: 39.8262 },
  { id: 'madinah', nameEn: 'Madinah', nameAr: 'المدينة المنورة', lat: 24.4672, lng: 39.6112 },
  { id: 'jeddah', nameEn: 'Jeddah', nameAr: 'جدة', lat: 21.4858, lng: 39.1925 },
  { id: 'dubai', nameEn: 'Dubai', nameAr: 'دبي', lat: 25.2048, lng: 55.2708 },
  { id: 'doha', nameEn: 'Doha', nameAr: 'الدوحة', lat: 25.2854, lng: 51.531 },
  { id: 'kuwait', nameEn: 'Kuwait City', nameAr: 'الكويت', lat: 29.3759, lng: 47.9774 },
  { id: 'cairo', nameEn: 'Cairo', nameAr: 'القاهرة', lat: 30.0444, lng: 31.2357 },
  { id: 'karachi', nameEn: 'Karachi', nameAr: 'كراتشي', lat: 24.8607, lng: 67.0011 },
  { id: 'london', nameEn: 'London', nameAr: 'لندن', lat: 51.5072, lng: -0.1276 },
  { id: 'new_york', nameEn: 'New York', nameAr: 'نيويورك', lat: 40.7128, lng: -74.006 },
];

function sinDeg(deg: number): number {
  return Math.sin(deg * DEG_TO_RAD);
}
function cosDeg(deg: number): number {
  return Math.cos(deg * DEG_TO_RAD);
}
function tanDeg(deg: number): number {
  return Math.tan(deg * DEG_TO_RAD);
}
function asinDeg(x: number): number {
  return Math.asin(Math.max(-1, Math.min(1, x))) * RAD_TO_DEG;
}
function acosDeg(x: number): number {
  return Math.acos(Math.max(-1, Math.min(1, x))) * RAD_TO_DEG;
}
function atanDeg(x: number): number {
  return Math.atan(x) * RAD_TO_DEG;
}
function atan2Deg(y: number, x: number): number {
  return Math.atan2(y, x) * RAD_TO_DEG;
}
function fixAngle(angle: number): number {
  const a = angle - 360 * Math.floor(angle / 360);
  return a < 0 ? a + 360 : a;
}
function fixHour(hour: number): number {
  const h = hour - 24 * Math.floor(hour / 24);
  return h < 0 ? h + 24 : h;
}

function toJulianDay(year: number, month: number, day: number): number {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const a = Math.floor(y / 100);
  const b = 2 - a + Math.floor(a / 4);
  return (
    Math.floor(365.25 * (y + 4716)) +
    Math.floor(30.6001 * (m + 1)) +
    day +
    b -
    1524.5
  );
}

function sunPosition(jd: number): { decl: number; eqt: number } {
  const d = jd - 2451545.0;
  const g = fixAngle(357.529 + 0.98560028 * d);
  const q = fixAngle(280.459 + 0.98564736 * d);
  const L = fixAngle(q + 1.915 * sinDeg(g) + 0.02 * sinDeg(2 * g));
  const e = 23.439 - 0.00000036 * d;
  const raHours = fixHour(atan2Deg(cosDeg(e) * sinDeg(L), cosDeg(L)) / 15);
  let eqt = q / 15 - raHours;
  if (eqt > 12) eqt -= 24;
  if (eqt < -12) eqt += 24;
  const decl = asinDeg(sinDeg(e) * sinDeg(L));
  return { decl, eqt };
}

function midDayHours(jd: number, dayFraction: number): number {
  const { eqt } = sunPosition(jd + dayFraction);
  return fixHour(12 - eqt);
}

function sunDepressionTime(
  jd: number,
  lat: number,
  depressionAngle: number,
  dayFraction: number,
  isMorning: boolean
): number {
  const { decl } = sunPosition(jd + dayFraction);
  const noon = midDayHours(jd, dayFraction);
  const denom = cosDeg(decl) * cosDeg(lat);
  if (Math.abs(denom) < 1e-9) return noon;
  const cosH = (-sinDeg(depressionAngle) - sinDeg(decl) * sinDeg(lat)) / denom;
  const hourAngle = acosDeg(cosH) / 15;
  return noon + (isMorning ? -hourAngle : hourAngle);
}

function asrTimeHours(jd: number, lat: number, shadowFactor: number, dayFraction: number): number {
  const { decl } = sunPosition(jd + dayFraction);
  const noon = midDayHours(jd, dayFraction);
  const alt = atanDeg(1 / (shadowFactor + tanDeg(Math.abs(lat - decl))));
  const denom = cosDeg(decl) * cosDeg(lat);
  if (Math.abs(denom) < 1e-9) return noon;
  const cosH = (sinDeg(alt) - sinDeg(decl) * sinDeg(lat)) / denom;
  const hourAngle = acosDeg(cosH) / 15;
  return noon + hourAngle;
}

function formatHourAsHHMM(hourFloat: number): string {
  const normalized = fixHour(hourFloat);
  const totalMinutes = Math.round(normalized * 60) % 1440;
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function calculatePrayerTimes(
  latitude: number,
  longitude: number,
  date: Date = new Date(),
  tzOffsetHoursOverride?: number
): DailyPrayerTimes {
  const safeLat = Math.max(-65, Math.min(65, latitude));
  const jd = toJulianDay(date.getFullYear(), date.getMonth() + 1, date.getDate()) - longitude / 360;
  const tzOffsetHours = tzOffsetHoursOverride ?? -date.getTimezoneOffset() / 60;
  const tzAdjust = tzOffsetHours - longitude / 15;

  const fajrRaw = sunDepressionTime(jd, safeLat, MWL_FAJR_ANGLE, 5 / 24, true);
  const dhuhrRaw = midDayHours(jd, 12 / 24);
  const asrRaw = asrTimeHours(jd, safeLat, ASR_SHADOW_FACTOR, 13 / 24);
  const maghribRaw = sunDepressionTime(jd, safeLat, SUNSET_ANGLE, 18 / 24, false);
  const ishaRaw = sunDepressionTime(jd, safeLat, MWL_ISHA_ANGLE, 18 / 24, false);

  return {
    fajr: formatHourAsHHMM(fajrRaw + tzAdjust),
    dhuhr: formatHourAsHHMM(dhuhrRaw + tzAdjust),
    asr: formatHourAsHHMM(asrRaw + tzAdjust),
    maghrib: formatHourAsHHMM(maghribRaw + tzAdjust),
    isha: formatHourAsHHMM(ishaRaw + tzAdjust),
  };
}

function parseHHMMToDate(hhmm: string, baseDate: Date, addDays = 0): Date {
  const [hhStr, mmStr] = hhmm.split(':');
  const hh = Number.parseInt(hhStr || '0', 10);
  const mm = Number.parseInt(mmStr || '0', 10);
  return new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + addDays, hh, mm, 0, 0);
}

export function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function getNextPrayer(times: DailyPrayerTimes, now: Date = new Date()): NextPrayerInfo {
  const schedule: Array<{ name: PrayerName; time: string }> = [
    { name: 'Fajr', time: times.fajr },
    { name: 'Dhuhr', time: times.dhuhr },
    { name: 'Asr', time: times.asr },
    { name: 'Maghrib', time: times.maghrib },
    { name: 'Isha', time: times.isha },
  ];
  const nowMs = now.getTime();
  for (const item of schedule) {
    const targetMs = parseHHMMToDate(item.time, now, 0).getTime();
    if (targetMs > nowMs) {
      const remainingMs = targetMs - nowMs;
      return {
        name: item.name,
        time: item.time,
        remainingMs,
        remainingFormatted: formatCountdown(remainingMs),
      };
    }
  }
  const nextFajrMs = parseHHMMToDate(times.fajr, now, 1).getTime();
  const remainingMs = Math.max(0, nextFajrMs - nowMs);
  return {
    name: 'Fajr',
    time: times.fajr,
    remainingMs,
    remainingFormatted: formatCountdown(remainingMs),
  };
}

export function calculateQiblaBearing(latitude: number, longitude: number): number {
  const lat1 = latitude * DEG_TO_RAD;
  const lat2 = MECCA_LAT * DEG_TO_RAD;
  const dLon = (MECCA_LNG - longitude) * DEG_TO_RAD;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return fixAngle(Math.atan2(y, x) * RAD_TO_DEG);
}

export function getQiblaAlignment(qiblaBearingDeg: number, headingDeg: number): QiblaAlignmentInfo {
  const needleDeg = fixAngle(qiblaBearingDeg - headingDeg);
  const signedDeltaDeg = ((needleDeg + 540) % 360) - 180;
  const absDeltaDeg = Math.abs(signedDeltaDeg);
  return {
    signedDeltaDeg,
    absDeltaDeg,
    needleDeg,
    isAligned: absDeltaDeg <= 5,
  };
}

export function gregorianToHijri(date: Date = new Date()): HijriDateInfo {
  const day = date.getDate();
  const month = date.getMonth() + 1;
  const year = date.getFullYear();
  let m = month;
  let y = year;
  if (m < 3) {
    y -= 1;
    m += 12;
  }
  const a = Math.floor(y / 100);
  let b = 2 - a + Math.floor(a / 4);
  if (y < 1583) b = 0;
  const jd =
    Math.floor(365.25 * (y + 4716)) +
    Math.floor(30.6001 * (m + 1)) +
    day +
    b -
    1524;
  const iYear = 10631.0 / 30.0;
  let z = jd - 1948084;
  const cyc = Math.floor(z / 10631.0);
  z -= 10631.0 * cyc;
  const j = Math.floor((z - 8.01 / 60.0) / iYear);
  const hijriYear = 30 * cyc + j;
  z -= Math.floor(j * iYear + 8.01 / 60.0);
  let hijriMonth = Math.floor((z + 28.5001) / 29.5);
  if (hijriMonth === 13) hijriMonth = 12;
  if (hijriMonth < 1) hijriMonth = 1;
  const hijriDay = Math.max(1, Math.floor(z - Math.floor(29.5001 * hijriMonth - 29)));

  return {
    day: hijriDay,
    month: hijriMonth,
    year: hijriYear,
    monthNameEn: HIJRI_MONTHS_EN[hijriMonth - 1] || '',
    monthNameAr: HIJRI_MONTHS_AR[hijriMonth - 1] || '',
  };
}

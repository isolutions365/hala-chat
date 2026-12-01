import React, { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  calculatePrayerTimes,
  calculateQiblaBearing,
  getNextPrayer,
  getQiblaAlignment,
  gregorianToHijri,
  PRAYER_CITY_PRESETS,
  type CityLocationPreset,
} from '../features/prayerService';
import { useHalaTheme } from '../theme/halaTheme';

interface PrayerQiblaScreenProps {
  isRtl: boolean;
  onBack?: () => void;
}

export function PrayerQiblaScreen({
  isRtl,
  onBack,
}: PrayerQiblaScreenProps): React.JSX.Element {
  const { palette } = useHalaTheme();
  const [city, setCity] = useState<CityLocationPreset>(PRAYER_CITY_PRESETS[0]);
  const [headingDeg, setHeadingDeg] = useState<number>(0);

  const now = new Date();
  const times = useMemo(
    () => calculatePrayerTimes(city.lat, city.lng, now),
    [city.lat, city.lng]
  );
  const nextPrayer = useMemo(() => getNextPrayer(times, now), [times]);
  const hijri = useMemo(() => gregorianToHijri(now), []);
  const qiblaBearing = useMemo(
    () => calculateQiblaBearing(city.lat, city.lng),
    [city.lat, city.lng]
  );
  const alignment = useMemo(
    () => getQiblaAlignment(qiblaBearing, headingDeg),
    [qiblaBearing, headingDeg]
  );

  const prayerRows = [
    { key: 'Fajr', ar: 'الفجر', time: times.fajr },
    { key: 'Dhuhr', ar: 'الظهر', time: times.dhuhr },
    { key: 'Asr', ar: 'العصر', time: times.asr },
    { key: 'Maghrib', ar: 'المغرب', time: times.maghrib },
    { key: 'Isha', ar: 'العشاء', time: times.isha },
  ];

  return (
    <View style={[styles.root, { backgroundColor: palette.canvas }]}>
      {onBack && (
        <View
          style={[
            styles.topBar,
            { backgroundColor: palette.surface, borderBottomColor: palette.border },
          ]}
        >
          <TouchableOpacity
            style={[styles.backBtn, { backgroundColor: palette.inputBg }]}
            onPress={onBack}
            activeOpacity={0.8}
          >
            <Text style={[styles.backText, { color: palette.inkPrimary }]}>
              {isRtl ? '→' : '←'}
            </Text>
          </TouchableOpacity>
          <Text style={[styles.topBarTitle, { color: palette.inkPrimary }]}>
            {isRtl ? 'مواقيت الصلاة والقبلة' : 'Prayer Times & Qibla'}
          </Text>
          <View style={{ width: 40 }} />
        </View>
      )}

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.heroCard, { backgroundColor: palette.primaryDark }]}>
          <Text style={styles.hijriText}>
            🌙 {hijri.day} {isRtl ? hijri.monthNameAr : hijri.monthNameEn} {hijri.year} هـ
          </Text>
          <Text style={styles.cityTitle}>
            {isRtl ? city.nameAr : city.nameEn}
          </Text>
          <View style={styles.nextBadge}>
            <Text style={styles.nextLabel}>
              {isRtl
                ? `الصلاة القادمة: ${nextPrayer.name} (${nextPrayer.time}) • متبقي ${nextPrayer.remainingFormatted}`
                : `Next Prayer: ${nextPrayer.name} at ${nextPrayer.time} (${nextPrayer.remainingFormatted})`}
            </Text>
          </View>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.cityStrip}
        >
          {PRAYER_CITY_PRESETS.map((item) => {
            const active = item.id === city.id;
            return (
              <TouchableOpacity
                key={item.id}
                style={[
                  styles.cityBtn,
                  active
                    ? { backgroundColor: palette.primary, borderColor: palette.primary }
                    : { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
                onPress={() => setCity(item)}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.cityBtnText,
                    { color: active ? '#FFFFFF' : palette.inkPrimary },
                  ]}
                >
                  {isRtl ? item.nameAr : item.nameEn}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <View
          style={[
            styles.timesCard,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          {prayerRows.map((row) => {
            const isNext = nextPrayer.name === row.key;
            return (
              <View
                key={row.key}
                style={[
                  styles.timeRow,
                  isNext && { backgroundColor: palette.primarySoft },
                ]}
              >
                <Text
                  style={[
                    styles.prayerName,
                    {
                      color: isNext
                        ? palette.isDark
                          ? '#ECFDF5'
                          : '#065F56'
                        : palette.inkPrimary,
                    },
                  ]}
                >
                  {isRtl ? row.ar : row.key}
                </Text>
                <Text
                  style={[
                    styles.prayerTime,
                    { color: palette.primaryTintText },
                  ]}
                >
                  {row.time}
                </Text>
              </View>
            );
          })}
        </View>

        <View
          style={[
            styles.qiblaCard,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.qiblaTitle, { color: palette.inkPrimary }]}>
            🧭 {isRtl ? 'اتجاه القبلة' : 'Qibla Compass'} ({Math.round(qiblaBearing)}°)
          </Text>
          <View
            style={[
              styles.compassDial,
              {
                backgroundColor: alignment.isAligned ? palette.primarySoft : palette.inputBg,
                borderColor: alignment.isAligned ? palette.success : palette.border,
              },
            ]}
          >
            <View
              style={[
                styles.needle,
                { transform: [{ rotate: `${alignment.needleDeg}deg` }] },
              ]}
            >
              <Text style={styles.kaabaMarker}>🕋</Text>
            </View>
          </View>
          <Text style={[styles.qiblaHint, { color: palette.primaryTintText }]}>
            {alignment.isAligned
              ? isRtl
                ? 'أنت متجه مباشرة نحو الكعبة المشرفة'
                : 'Aligned with the Kaaba'
              : isRtl
                ? `أدر بمقدار ${Math.round(alignment.absDeltaDeg)}°`
                : `Turn ${Math.round(alignment.absDeltaDeg)}° ${alignment.signedDeltaDeg >= 0 ? 'right' : 'left'}`}
          </Text>
          <View style={styles.headingAdjustRow}>
            <TouchableOpacity
              style={[styles.headingBtn, { backgroundColor: palette.inputBg }]}
              onPress={() => setHeadingDeg((h) => (h + 345) % 360)}
            >
              <Text style={[styles.headingBtnText, { color: palette.inkPrimary }]}>↺ -15°</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.headingBtn, { backgroundColor: palette.primary }]}
              onPress={() => setHeadingDeg(Math.round(qiblaBearing))}
            >
              <Text style={[styles.headingBtnText, { color: '#FFFFFF' }]}>
                🕋 {isRtl ? 'توجيه للقبلة' : 'Snap to Qibla'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.headingBtn, { backgroundColor: palette.inputBg }]}
              onPress={() => setHeadingDeg((h) => (h + 15) % 360)}
            >
              <Text style={[styles.headingBtnText, { color: palette.inkPrimary }]}>↻ +15°</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: {
    fontSize: 18,
    fontWeight: '700',
  },
  topBarTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  container: {
    flex: 1,
  },
  content: {
    padding: 14,
    paddingBottom: 28,
    gap: 14,
  },
  heroCard: {
    borderRadius: 22,
    padding: 20,
    alignItems: 'center',
  },
  hijriText: {
    color: '#F5C451',
    fontSize: 13.5,
    fontWeight: '800',
  },
  cityTitle: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '800',
    marginTop: 4,
  },
  nextBadge: {
    marginTop: 10,
    backgroundColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 14,
  },
  nextLabel: {
    color: '#ECFDF5',
    fontSize: 12.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  cityStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  cityBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 1,
  },
  cityBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  timesCard: {
    borderRadius: 20,
    padding: 10,
    borderWidth: 1,
    gap: 6,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
  },
  prayerName: {
    fontSize: 15,
    fontWeight: '700',
  },
  prayerTime: {
    fontSize: 15,
    fontWeight: '800',
  },
  qiblaCard: {
    borderRadius: 22,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
  },
  qiblaTitle: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 14,
  },
  compassDial: {
    width: 142,
    height: 142,
    borderRadius: 71,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  needle: {
    width: 42,
    height: 120,
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  kaabaMarker: {
    fontSize: 28,
  },
  qiblaHint: {
    fontSize: 13,
    fontWeight: '800',
    marginTop: 12,
    textAlign: 'center',
  },
  headingAdjustRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  headingBtn: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 12,
  },
  headingBtnText: {
    fontSize: 12,
    fontWeight: '800',
  },
});

import React, { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { PRAYER_CITY_PRESETS, type CityLocationPreset } from '../features/prayerService';
import { useHalaTheme } from '../theme/halaTheme';

interface SnapMapScreenProps {
  isRtl: boolean;
  onBack?: () => void;
  onShareLocationToFirstChat?: (city: CityLocationPreset) => void;
}

export function SnapMapScreen({
  isRtl,
  onBack,
  onShareLocationToFirstChat,
}: SnapMapScreenProps): React.JSX.Element {
  const { palette } = useHalaTheme();
  const [selectedCity, setSelectedCity] = useState<CityLocationPreset>(
    PRAYER_CITY_PRESETS[0]
  );
  const [ghostMode, setGhostMode] = useState(false);

  const mapsMod = useMemo(() => {
    const hasMapsKey = Boolean(
      typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY
    );
    if (!hasMapsKey) {
      return { MapView: undefined, Marker: undefined };
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('react-native-maps');
      return {
        MapView: mod?.default as React.ComponentType<any> | undefined,
        Marker: mod?.Marker as React.ComponentType<any> | undefined,
      };
    } catch {
      return { MapView: undefined, Marker: undefined };
    }
  }, []);

  return (
    <View style={[styles.container, { backgroundColor: palette.canvas }]}>
      <View
        style={[
          styles.header,
          {
            backgroundColor: palette.isDark ? palette.surface : palette.primary,
            borderBottomColor: palette.isDark ? palette.border : 'transparent',
            borderBottomWidth: palette.isDark ? 1 : 0,
          },
        ]}
      >
        {onBack && (
          <TouchableOpacity
            style={[
              styles.backBtn,
              {
                backgroundColor: palette.isDark
                  ? palette.surfaceElevated
                  : 'rgba(255,255,255,0.18)',
              },
            ]}
            onPress={onBack}
            activeOpacity={0.8}
          >
            <Text style={styles.backText}>{isRtl ? '→' : '←'}</Text>
          </TouchableOpacity>
        )}

        <View style={styles.headerCenter}>
          <Text style={styles.title}>
            {isRtl ? 'خريطة هلا (Snap Map)' : 'Hala Snap Map'}
          </Text>
          <Text
            style={[
              styles.sub,
              { color: palette.isDark ? palette.primaryTintText : '#CCFBF1' },
            ]}
            numberOfLines={1}
          >
            {ghostMode
              ? isRtl
                ? '👻 وضع الشبح مُفعّل (موقعك مخفي)'
                : '👻 Ghost Mode active (Location hidden)'
              : `${isRtl ? selectedCity.nameAr : selectedCity.nameEn} • ${selectedCity.lat.toFixed(4)}, ${selectedCity.lng.toFixed(4)}`}
          </Text>
        </View>

        <TouchableOpacity
          style={[
            styles.ghostBtn,
            ghostMode
              ? { backgroundColor: palette.gold }
              : {
                  backgroundColor: palette.isDark
                    ? palette.surfaceElevated
                    : 'rgba(255,255,255,0.18)',
                },
          ]}
          onPress={() => setGhostMode((g) => !g)}
          activeOpacity={0.85}
        >
          <Text
            style={[
              styles.ghostText,
              { color: ghostMode ? palette.goldInk : '#FFFFFF' },
            ]}
          >
            {isRtl ? '👻 شبح' : '👻 Ghost'}
          </Text>
        </TouchableOpacity>
      </View>

      <View
        style={[
          styles.mapFrame,
          { borderColor: palette.border, backgroundColor: palette.surfaceElevated },
        ]}
      >
        {mapsMod.MapView ? (
          <mapsMod.MapView
            style={styles.nativeMap}
            region={{
              latitude: selectedCity.lat,
              longitude: selectedCity.lng,
              latitudeDelta: 0.12,
              longitudeDelta: 0.12,
            }}
          >
            {mapsMod.Marker && !ghostMode && (
              <mapsMod.Marker
                coordinate={{
                  latitude: selectedCity.lat,
                  longitude: selectedCity.lng,
                }}
                title={isRtl ? selectedCity.nameAr : selectedCity.nameEn}
              />
            )}
          </mapsMod.MapView>
        ) : (
          <View style={styles.mapFallback}>
            <View style={[styles.radarRingOuter, ghostMode && styles.radarRingGhost]}>
              <View style={styles.radarRingInner}>
                <Text style={styles.pinEmoji}>{ghostMode ? '👻' : '📍'}</Text>
              </View>
            </View>
            <Text style={styles.pinCity}>
              {isRtl ? selectedCity.nameAr : selectedCity.nameEn}
            </Text>
            <Text style={styles.pinCoords}>
              {selectedCity.lat.toFixed(4)}° N, {selectedCity.lng.toFixed(4)}° E
            </Text>
            <Text style={styles.fallbackHint}>
              {isRtl
                ? 'حدد المدينة أدناه لمشاركة موقعك المشفر فوراً داخل المحادثة'
                : 'Select a city below to share your encrypted location pin in chat'}
            </Text>
          </View>
        )}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.cityStrip}
        contentContainerStyle={styles.cityStripContent}
      >
        {PRAYER_CITY_PRESETS.map((city) => {
          const active = city.id === selectedCity.id;
          return (
            <TouchableOpacity
              key={city.id}
              style={[
                styles.cityChip,
                active
                  ? { backgroundColor: palette.primary, borderColor: palette.primary }
                  : { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
              onPress={() => setSelectedCity(city)}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.cityChipText,
                  { color: active ? '#FFFFFF' : palette.inkPrimary },
                ]}
              >
                {isRtl ? city.nameAr : city.nameEn}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {onShareLocationToFirstChat && !ghostMode && (
        <TouchableOpacity
          style={[styles.shareBtn, { backgroundColor: palette.primary }]}
          onPress={() => onShareLocationToFirstChat(selectedCity)}
          activeOpacity={0.88}
        >
          <Text style={styles.shareText}>
            {isRtl
              ? `📍 أرسل موقع ${selectedCity.nameAr} لأول محادثة`
              : `📍 Share ${selectedCity.nameEn} Pin to Chat`}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  headerCenter: {
    flex: 1,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
  },
  sub: {
    fontSize: 11.5,
    marginTop: 2,
    fontWeight: '600',
  },
  ghostBtn: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 14,
  },
  ghostText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  mapFrame: {
    flex: 1,
    margin: 14,
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
  },
  nativeMap: {
    flex: 1,
  },
  mapFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#0A1922',
  },
  radarRingOuter: {
    width: 116,
    height: 116,
    borderRadius: 58,
    backgroundColor: 'rgba(8, 127, 117, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(45, 212, 191, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  radarRingGhost: {
    backgroundColor: 'rgba(245, 196, 81, 0.14)',
    borderColor: 'rgba(245, 196, 81, 0.38)',
  },
  radarRingInner: {
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: 'rgba(13, 43, 42, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinEmoji: {
    fontSize: 38,
  },
  pinCity: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
  },
  pinCoords: {
    color: '#2DD4BF',
    fontSize: 13,
    fontWeight: '700',
    marginTop: 4,
  },
  fallbackHint: {
    color: '#94A3B8',
    fontSize: 12.5,
    textAlign: 'center',
    marginTop: 10,
    lineHeight: 19,
  },
  cityStrip: {
    maxHeight: 54,
  },
  cityStripContent: {
    paddingHorizontal: 14,
    gap: 8,
    alignItems: 'center',
  },
  cityChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 1,
  },
  cityChipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  shareBtn: {
    margin: 14,
    borderRadius: 16,
    paddingVertical: 15,
    alignItems: 'center',
  },
  shareText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '800',
  },
});

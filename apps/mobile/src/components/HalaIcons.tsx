import React from 'react';
import { View } from 'react-native';
import {
  useHalaTheme,
  type CameraIconStylePreset,
  type IconPackStylePreset,
} from '../theme/halaTheme';

interface IconProps {
  size?: number;
  color?: string;
  accentColor?: string;
  styleOverride?: IconPackStylePreset;
}

interface CameraIconProps extends IconProps {
  cameraStyleOverride?: CameraIconStylePreset;
}

function withIconFrame(
  styleKind: IconPackStylePreset,
  size: number,
  color: string,
  accentColor: string,
  inner: React.ReactNode
): React.JSX.Element {
  if (styleKind === 'glass_squircle') {
    const box = Math.round(size * 1.38);
    return (
      <View
        style={{
          width: box,
          height: box,
          borderRadius: Math.round(box * 0.34),
          backgroundColor: 'rgba(8, 127, 117, 0.14)',
          borderWidth: 1,
          borderColor: 'rgba(255, 255, 255, 0.32)',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {inner}
      </View>
    );
  }
  if (styleKind === 'bulk_duotone') {
    const halo = Math.round(size * 1.15);
    return (
      <View
        style={{
          width: halo,
          height: halo,
          borderRadius: halo / 2,
          backgroundColor: 'rgba(8, 127, 117, 0.14)',
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
        }}
      >
        <View
          style={{
            position: 'absolute',
            top: 1,
            right: 1,
            width: Math.max(4, Math.round(size * 0.24)),
            height: Math.max(4, Math.round(size * 0.24)),
            borderRadius: 9,
            backgroundColor: accentColor,
            opacity: 0.72,
          }}
        />
        {inner}
      </View>
    );
  }
  if (styleKind === 'crescent_prism') {
    return (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
        {inner}
        <View
          style={{
            position: 'absolute',
            top: -1,
            right: -1,
            width: Math.max(4, Math.round(size * 0.26)),
            height: Math.max(4, Math.round(size * 0.26)),
            borderRadius: 9,
            borderWidth: 1.4,
            borderColor: accentColor,
            borderRightColor: 'transparent',
            borderBottomColor: 'transparent',
            transform: [{ rotate: '25deg' }],
          }}
        />
      </View>
    );
  }
  return <>{inner}</>;
}

/**
 * Unique Hala Lens Camera icon (4 bespoke styles replacing Snapchat camera).
 */
export function HalaLensIcon({
  size = 20,
  color = '#FFFFFF',
  accentColor = '#F5C451',
  styleOverride,
  cameraStyleOverride,
}: CameraIconProps): React.JSX.Element {
  const { prefs } = useHalaTheme();
  const pack = styleOverride ?? prefs.iconPackStyle;
  const camStyle = cameraStyleOverride ?? prefs.cameraIconStyle;
  const stroke =
    pack === 'monoline'
      ? Math.max(1.5, Number((size * 0.08).toFixed(1)))
      : Math.max(1.9, Number((size * 0.1).toFixed(1)));
  const isSolid = pack === 'bold_solid' || pack === 'bulk_duotone';
  const effectiveAccent = pack === 'monoline' ? color : accentColor;

  if (camStyle === 'crescent_shutter') {
    const ring = Math.round(size * 0.88);
    const iris = Math.round(size * 0.44);
    return withIconFrame(
      pack,
      size,
      color,
      effectiveAccent,
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <View
          style={{
            width: ring,
            height: ring,
            borderRadius: ring / 2,
            borderWidth: stroke + 0.6,
            borderColor: color,
            borderRightColor: effectiveAccent,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: iris,
              height: iris,
              borderRadius: iris / 2,
              backgroundColor: isSolid ? effectiveAccent : 'transparent',
              borderWidth: isSolid ? 0 : stroke,
              borderColor: effectiveAccent,
              transform: [{ rotate: '45deg' }],
            }}
          />
        </View>
      </View>
    );
  }

  if (camStyle === 'prism_viewfinder') {
    const outer = Math.round(size * 0.9);
    const tri = Math.round(size * 0.24);
    return withIconFrame(
      pack,
      size,
      color,
      effectiveAccent,
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <View
          style={{
            width: outer,
            height: outer,
            borderRadius: Math.round(size * 0.26),
            borderWidth: stroke,
            borderColor: color,
            backgroundColor: isSolid ? 'rgba(8, 127, 117, 0.22)' : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: 0,
              height: 0,
              marginTop: -1,
              borderLeftWidth: tri,
              borderRightWidth: tri,
              borderBottomWidth: Math.round(tri * 1.65),
              borderLeftColor: 'transparent',
              borderRightColor: 'transparent',
              borderBottomColor: effectiveAccent,
            }}
          />
        </View>
      </View>
    );
  }

  if (camStyle === 'dual_aperture') {
    const outer = Math.round(size * 0.92);
    const mid = Math.round(size * 0.56);
    const dot = Math.round(size * 0.22);
    return withIconFrame(
      pack,
      size,
      color,
      effectiveAccent,
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <View
          style={{
            width: outer,
            height: outer,
            borderRadius: outer / 2,
            borderWidth: stroke,
            borderColor: color,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: mid,
              height: mid,
              borderRadius: mid / 2,
              borderWidth: stroke,
              borderColor: effectiveAccent,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View
              style={{
                width: dot,
                height: dot,
                borderRadius: dot / 2,
                backgroundColor: color,
              }}
            />
          </View>
        </View>
      </View>
    );
  }

  // Default: optical_ring
  const frameW = Math.round(size * 0.94);
  const frameH = Math.round(size * 0.76);
  const outerRing = Math.round(size * 0.43);
  const innerCore = Math.round(size * 0.17);
  const glintSize = Math.max(3, Math.round(size * 0.15));

  return withIconFrame(
    pack,
    size,
    color,
    effectiveAccent,
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: Math.round(size * 0.36),
          height: Math.max(2.5, Math.round(size * 0.13)),
          borderTopLeftRadius: 3,
          borderTopRightRadius: 3,
          backgroundColor: color,
          marginBottom: -1,
        }}
      />
      <View
        style={{
          width: frameW,
          height: frameH,
          borderRadius: Math.round(size * 0.24),
          borderWidth: stroke,
          borderColor: color,
          backgroundColor: isSolid ? 'rgba(8,127,117,0.22)' : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
        }}
      >
        <View
          style={{
            width: outerRing,
            height: outerRing,
            borderRadius: outerRing / 2,
            borderWidth: stroke,
            borderColor: color,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              width: innerCore,
              height: innerCore,
              borderRadius: innerCore / 2,
              backgroundColor: effectiveAccent,
            }}
          />
        </View>
        <View
          style={{
            position: 'absolute',
            top: Math.max(2, Math.round(size * 0.1)),
            right: Math.max(2, Math.round(size * 0.11)),
            width: glintSize,
            height: glintSize,
            borderRadius: glintSize / 2,
            backgroundColor: effectiveAccent,
          }}
        />
      </View>
    </View>
  );
}

/**
 * Video Call Camcorder glyph.
 */
export function HalaVideoCallIcon({
  size = 18,
  color = '#FFFFFF',
  accentColor = '#F5C451',
  styleOverride,
}: IconProps): React.JSX.Element {
  const { prefs } = useHalaTheme();
  const pack = styleOverride ?? prefs.iconPackStyle;
  const stroke =
    pack === 'monoline'
      ? Math.max(1.5, Number((size * 0.085).toFixed(1)))
      : Math.max(1.8, Number((size * 0.105).toFixed(1)));
  const isSolid = pack === 'bold_solid';
  const effectiveAccent = pack === 'monoline' ? color : accentColor;
  const bodyW = Math.round(size * 0.62);
  const bodyH = Math.round(size * 0.56);

  return withIconFrame(
    pack,
    size,
    color,
    effectiveAccent,
    <View
      style={{
        width: size,
        height: size,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View
        style={{
          width: bodyW,
          height: bodyH,
          borderRadius: Math.round(size * 0.18),
          borderWidth: stroke,
          borderColor: color,
          backgroundColor: isSolid ? color : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: Math.max(3.5, Math.round(size * 0.2)),
            height: Math.max(3.5, Math.round(size * 0.2)),
            borderRadius: 9,
            backgroundColor: effectiveAccent,
          }}
        />
      </View>
      <View
        style={{
          width: 0,
          height: 0,
          marginLeft: Math.max(1.5, Math.round(size * 0.07)),
          borderTopWidth: Math.round(size * 0.2),
          borderBottomWidth: Math.round(size * 0.2),
          borderRightWidth: Math.round(size * 0.25),
          borderTopColor: 'transparent',
          borderBottomColor: 'transparent',
          borderRightColor: pack === 'crescent_prism' ? effectiveAccent : color,
        }}
      />
    </View>
  );
}

/**
 * Voice Call handset glyph with optional acoustic wave arc.
 */
export function HalaVoiceCallIcon({
  size = 17,
  color = '#FFFFFF',
  accentColor = '#F5C451',
  styleOverride,
}: IconProps): React.JSX.Element {
  const { prefs } = useHalaTheme();
  const pack = styleOverride ?? prefs.iconPackStyle;
  const stroke =
    pack === 'monoline'
      ? Math.max(1.8, Number((size * 0.11).toFixed(1)))
      : Math.max(2.1, Number((size * 0.135).toFixed(1)));
  const effectiveAccent = pack === 'monoline' ? color : accentColor;

  return withIconFrame(
    pack,
    size,
    color,
    effectiveAccent,
    <View
      style={{
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
      }}
    >
      <View
        style={{
          width: Math.round(size * 0.72),
          height: Math.round(size * 0.72),
          borderRadius: Math.round(size * 0.36),
          borderLeftWidth: stroke,
          borderBottomWidth: stroke,
          borderTopWidth: 0,
          borderRightWidth: 0,
          borderColor: color,
          transform: [{ rotate: '12deg' }],
          position: 'relative',
        }}
      >
        <View
          style={{
            position: 'absolute',
            top: -1,
            left: -stroke * 0.4,
            width: Math.round(size * 0.24),
            height: Math.round(size * 0.28),
            borderRadius: 3,
            backgroundColor: color,
          }}
        />
        <View
          style={{
            position: 'absolute',
            bottom: -stroke * 0.4,
            right: -1,
            width: Math.round(size * 0.28),
            height: Math.round(size * 0.24),
            borderRadius: 3,
            backgroundColor: color,
          }}
        />
      </View>
      {pack !== 'monoline' && (
        <View
          style={{
            position: 'absolute',
            top: Math.round(size * 0.12),
            right: Math.round(size * 0.14),
            width: Math.round(size * 0.26),
            height: Math.round(size * 0.26),
            borderTopRightRadius: 9,
            borderTopWidth: 1.7,
            borderRightWidth: 1.7,
            borderColor: effectiveAccent,
          }}
        />
      )}
    </View>
  );
}

/**
 * End Call / Hangup curved downward receiver glyph.
 */
export function HalaEndCallIcon({
  size = 20,
  color = '#FFFFFF',
}: IconProps): React.JSX.Element {
  const stroke = Math.max(2.2, Number((size * 0.14).toFixed(1)));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: Math.round(size * 0.84),
          height: Math.round(size * 0.42),
          borderTopLeftRadius: Math.round(size * 0.42),
          borderTopRightRadius: Math.round(size * 0.42),
          borderTopWidth: stroke,
          borderLeftWidth: stroke,
          borderRightWidth: stroke,
          borderBottomWidth: 0,
          borderColor: color,
          marginTop: Math.round(size * 0.12),
        }}
      />
    </View>
  );
}

/**
 * Geometric Microphone glyph (Voice Note & Call Mute).
 */
export function HalaMicIcon({
  size = 18,
  color = '#FFFFFF',
  accentColor = '#F5C451',
  muted = false,
  styleOverride,
}: IconProps & { muted?: boolean }): React.JSX.Element {
  const { prefs } = useHalaTheme();
  const pack = styleOverride ?? prefs.iconPackStyle;
  const stroke = Math.max(1.7, Number((size * 0.1).toFixed(1)));
  const capW = Math.round(size * 0.36);
  const capH = Math.round(size * 0.54);

  return withIconFrame(
    pack,
    size,
    color,
    accentColor,
    <View
      style={{
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
      }}
    >
      <View
        style={{
          width: capW,
          height: capH,
          borderRadius: capW / 2,
          borderWidth: stroke,
          borderColor: color,
          backgroundColor:
            pack === 'bold_solid' || pack === 'two_tone' ? accentColor : 'transparent',
          marginBottom: 1.5,
        }}
      />
      <View
        style={{
          width: Math.round(size * 0.62),
          height: Math.round(size * 0.26),
          borderBottomLeftRadius: 9,
          borderBottomRightRadius: 9,
          borderBottomWidth: stroke,
          borderLeftWidth: stroke,
          borderRightWidth: stroke,
          borderColor: color,
          marginTop: -Math.round(size * 0.16),
        }}
      />
      <View
        style={{
          width: stroke,
          height: Math.max(2.5, Math.round(size * 0.14)),
          backgroundColor: color,
        }}
      />
      {muted && (
        <View
          style={{
            position: 'absolute',
            width: Math.round(size * 0.95),
            height: 2,
            backgroundColor: '#FB7185',
            transform: [{ rotate: '-45deg' }],
            borderRadius: 2,
          }}
        />
      )}
    </View>
  );
}

/**
 * Speaker Acoustic glyph for CallScreen.
 */
export function HalaSpeakerIcon({
  size = 18,
  color = '#FFFFFF',
  accentColor = '#F5C451',
  active = false,
}: IconProps & { active?: boolean }): React.JSX.Element {
  const stroke = Math.max(1.8, Number((size * 0.1).toFixed(1)));
  return (
    <View
      style={{
        width: size,
        height: size,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
      }}
    >
      <View
        style={{
          width: Math.round(size * 0.34),
          height: Math.round(size * 0.42),
          borderRadius: 3,
          backgroundColor: color,
        }}
      />
      <View
        style={{
          width: Math.round(size * 0.24),
          height: Math.round(size * 0.48),
          borderTopRightRadius: 8,
          borderBottomRightRadius: 8,
          borderRightWidth: stroke,
          borderColor: active ? accentColor : color,
        }}
      />
      {active && (
        <View
          style={{
            width: Math.round(size * 0.2),
            height: Math.round(size * 0.72),
            borderTopRightRadius: 10,
            borderBottomRightRadius: 10,
            borderRightWidth: stroke,
            borderColor: accentColor,
          }}
        />
      )}
    </View>
  );
}

/**
 * Geometric Paperclip / Attachment glyph.
 */
export function HalaAttachIcon({
  size = 18,
  color = '#087F75',
  accentColor = '#F5C451',
  styleOverride,
}: IconProps): React.JSX.Element {
  const { prefs } = useHalaTheme();
  const pack = styleOverride ?? prefs.iconPackStyle;
  const stroke = Math.max(1.8, Number((size * 0.105).toFixed(1)));
  return withIconFrame(
    pack,
    size,
    color,
    accentColor,
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: Math.round(size * 0.44),
          height: Math.round(size * 0.8),
          borderRadius: Math.round(size * 0.22),
          borderWidth: stroke,
          borderColor: color,
          transform: [{ rotate: '35deg' }],
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: Math.round(size * 0.2),
            height: Math.round(size * 0.46),
            borderRadius: 9,
            borderWidth: Math.max(1.4, stroke * 0.8),
            borderColor: pack === 'monoline' ? color : accentColor,
          }}
        />
      </View>
    </View>
  );
}

/**
 * Clean geometric Settings Gear glyph.
 */
export function HalaSettingsIcon({
  size = 18,
  color = '#087F75',
  accentColor = '#F5C451',
  styleOverride,
}: IconProps): React.JSX.Element {
  const { prefs } = useHalaTheme();
  const pack = styleOverride ?? prefs.iconPackStyle;
  const stroke = Math.max(2, Number((size * 0.12).toFixed(1)));
  const ring = Math.round(size * 0.72);
  const core = Math.round(size * 0.26);

  return withIconFrame(
    pack,
    size,
    color,
    accentColor,
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: ring,
          height: ring,
          borderRadius: ring / 2,
          borderWidth: stroke + 0.6,
          borderStyle: 'dashed',
          borderColor: color,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: core,
            height: core,
            borderRadius: core / 2,
            backgroundColor: pack === 'monoline' ? 'transparent' : accentColor,
            borderWidth: pack === 'monoline' ? 1.5 : 0,
            borderColor: color,
          }}
        />
      </View>
    </View>
  );
}

/**
 * Precision magnifying glass glyph.
 */
export function HalaSearchIcon({
  size = 17,
  color = '#FFFFFF',
  accentColor = '#F5C451',
  styleOverride,
}: IconProps): React.JSX.Element {
  const { prefs } = useHalaTheme();
  const pack = styleOverride ?? prefs.iconPackStyle;
  const stroke = Math.max(1.8, Number((size * 0.11).toFixed(1)));
  const ring = Math.round(size * 0.62);
  return withIconFrame(
    pack,
    size,
    color,
    accentColor,
    <View style={{ width: size, height: size, position: 'relative' }}>
      <View
        style={{
          position: 'absolute',
          top: Math.round(size * 0.08),
          left: Math.round(size * 0.08),
          width: ring,
          height: ring,
          borderRadius: ring / 2,
          borderWidth: stroke,
          borderColor: color,
        }}
      />
      <View
        style={{
          position: 'absolute',
          bottom: Math.round(size * 0.1),
          right: Math.round(size * 0.08),
          width: Math.round(size * 0.34),
          height: stroke,
          borderRadius: 2,
          backgroundColor: color,
          transform: [{ rotate: '45deg' }],
        }}
      />
    </View>
  );
}

/**
 * Minimal Qibla/Tools Compass icon.
 */
export function HalaCompassIcon({
  size = 19,
  color = '#087F75',
  accentColor = '#F5C451',
  styleOverride,
}: IconProps): React.JSX.Element {
  const { prefs } = useHalaTheme();
  const pack = styleOverride ?? prefs.iconPackStyle;
  const stroke = Math.max(1.8, Number((size * 0.1).toFixed(1)));
  return withIconFrame(
    pack,
    size,
    color,
    accentColor,
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: stroke,
        borderColor: color,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View
        style={{
          width: Math.round(size * 0.38),
          height: Math.round(size * 0.38),
          borderRadius: 2,
          backgroundColor: pack === 'monoline' ? color : accentColor,
          transform: [{ rotate: '45deg' }],
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: Math.max(3, Math.round(size * 0.16)),
            height: Math.max(3, Math.round(size * 0.16)),
            borderRadius: 9,
            backgroundColor: color,
          }}
        />
      </View>
    </View>
  );
}

/**
 * Clean geometric Personalization Palette swatch icon.
 */
export function HalaPaletteIcon({
  size = 19,
  color = '#087F75',
  accentColor = '#F5C451',
  styleOverride,
}: IconProps): React.JSX.Element {
  const { prefs } = useHalaTheme();
  const pack = styleOverride ?? prefs.iconPackStyle;
  const dot = Math.max(4, Math.round(size * 0.23));
  return withIconFrame(
    pack,
    size,
    color,
    accentColor,
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 1.8,
        borderColor: color,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 2,
      }}
    >
      <View style={{ flexDirection: 'row', gap: 2.5, marginBottom: 2.5 }}>
        <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color }} />
        <View
          style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: accentColor }}
        />
      </View>
      <View style={{ flexDirection: 'row', gap: 2.5 }}>
        <View
          style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: '#60A5FA' }}
        />
        <View
          style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: '#F472B6' }}
        />
      </View>
    </View>
  );
}

/**
 * Clean geometric Location Map Pin icon.
 */
export function HalaPinIcon({
  size = 18,
  color = '#087F75',
  accentColor = '#F5C451',
  styleOverride,
}: IconProps): React.JSX.Element {
  const { prefs } = useHalaTheme();
  const pack = styleOverride ?? prefs.iconPackStyle;
  const head = Math.round(size * 0.68);
  const isOutline = pack === 'monoline';

  return withIconFrame(
    pack,
    size,
    color,
    accentColor,
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: head,
          height: head,
          borderTopLeftRadius: head / 2,
          borderTopRightRadius: head / 2,
          borderBottomLeftRadius: head / 2,
          borderBottomRightRadius: 2,
          backgroundColor: isOutline ? 'transparent' : color,
          borderWidth: isOutline ? 1.8 : 0,
          borderColor: color,
          transform: [{ rotate: '45deg' }],
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: Math.max(4, Math.round(head * 0.42)),
            height: Math.max(4, Math.round(head * 0.42)),
            borderRadius: 9,
            backgroundColor: isOutline ? color : accentColor,
          }}
        />
      </View>
    </View>
  );
}

/**
 * Bespoke geometric bottom-dock icons for Chats, Calls, Reels, and Majlis.
 */
export function HalaTabIcon({
  tab,
  size = 19,
  color,
  accentColor = '#F5C451',
  styleOverride,
}: {
  tab: 'chats' | 'communities' | 'reels' | 'calls';
  size?: number;
  color: string;
  accentColor?: string;
  styleOverride?: IconPackStylePreset;
}): React.JSX.Element {
  const { prefs } = useHalaTheme();
  const pack = styleOverride ?? prefs.iconPackStyle;
  const stroke =
    pack === 'monoline'
      ? Math.max(1.5, Number((size * 0.085).toFixed(1)))
      : Math.max(1.8, Number((size * 0.1).toFixed(1)));
  const isSolid = pack === 'bold_solid';
  const effectiveAccent = pack === 'monoline' ? color : accentColor;

  if (tab === 'chats') {
    return withIconFrame(
      pack,
      size,
      color,
      effectiveAccent,
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <View
          style={{
            width: Math.round(size * 0.88),
            height: Math.round(size * 0.72),
            borderRadius: Math.round(size * 0.3),
            borderBottomLeftRadius: 2,
            borderWidth: stroke,
            borderColor: color,
            backgroundColor: isSolid ? color : 'transparent',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2.5,
          }}
        >
          <View
            style={{
              width: 2.5,
              height: 2.5,
              borderRadius: 2,
              backgroundColor: isSolid ? '#FFFFFF' : color,
            }}
          />
          <View
            style={{
              width: 2.5,
              height: 2.5,
              borderRadius: 2,
              backgroundColor: effectiveAccent,
            }}
          />
          <View
            style={{
              width: 2.5,
              height: 2.5,
              borderRadius: 2,
              backgroundColor: isSolid ? '#FFFFFF' : color,
            }}
          />
        </View>
      </View>
    );
  }

  if (tab === 'communities') {
    return withIconFrame(
      pack,
      size,
      color,
      effectiveAccent,
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <View
          style={{
            width: Math.round(size * 0.38),
            height: Math.round(size * 0.38),
            borderRadius: 9,
            borderWidth: stroke,
            borderColor: color,
            backgroundColor: isSolid ? color : 'transparent',
            marginBottom: 1.5,
          }}
        />
        <View
          style={{
            width: Math.round(size * 0.74),
            height: Math.round(size * 0.3),
            borderTopLeftRadius: 8,
            borderTopRightRadius: 8,
            borderWidth: stroke,
            borderBottomWidth: 0,
            borderColor: color,
            backgroundColor: isSolid ? effectiveAccent : 'transparent',
          }}
        />
      </View>
    );
  }

  if (tab === 'reels') {
    return withIconFrame(
      pack,
      size,
      color,
      effectiveAccent,
      <View
        style={{
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.28),
          borderWidth: stroke,
          borderColor: color,
          backgroundColor: isSolid ? color : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: 0,
            height: 0,
            marginLeft: 2,
            borderTopWidth: Math.round(size * 0.19),
            borderBottomWidth: Math.round(size * 0.19),
            borderLeftWidth: Math.round(size * 0.3),
            borderTopColor: 'transparent',
            borderBottomColor: 'transparent',
            borderLeftColor: effectiveAccent,
          }}
        />
      </View>
    );
  }

  return (
    <HalaVoiceCallIcon
      size={size}
      color={color}
      accentColor={accentColor}
      styleOverride={pack}
    />
  );
}

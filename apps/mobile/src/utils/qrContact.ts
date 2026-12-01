/**
 * Zero-dependency Hala Contact QR payload generator, parser, and ISO/IEC 18004
 * Byte-mode QR matrix encoder (Versions 1..10) for pure React Native <View> rendering.
 */

export interface MobileContactQrPayload {
  v: 1;
  type: 'hala_contact';
  id: string;
  name: string;
  phone: string;
  avatarUrl?: string;
  status?: string;
}

export interface ParsedMobileContactQr {
  id?: string;
  name?: string;
  phone?: string;
  avatarUrl?: string;
  status?: string;
  raw: string;
}

export function generateMobileContactQrPayload(user: {
  id: string;
  name: string;
  phone: string;
  avatarUrl?: string | null;
  status?: string | null;
}): string {
  const payload: MobileContactQrPayload = {
    v: 1,
    type: 'hala_contact',
    id: (user.id || '').trim(),
    name: (user.name || 'Hala User').trim().slice(0, 60),
    phone: (user.phone || '').trim().slice(0, 24),
  };
  if (user.status) {
    payload.status = user.status.trim().slice(0, 70);
  }
  const encoded = JSON.stringify(payload);
  // Keep compact enough for fast camera scanning (under ~190 bytes fits V8-M cleanly)
  if (encoded.length <= 190) {
    return encoded;
  }
  return JSON.stringify({
    v: 1,
    type: 'hala_contact',
    id: payload.id,
    name: payload.name.slice(0, 32),
    phone: payload.phone,
  });
}

export function parseMobileContactQrPayload(rawText: string): ParsedMobileContactQr | null {
  const text = (rawText || '').trim();
  if (!text) return null;

  // 1. Native Hala JSON format
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const data = JSON.parse(text) as Record<string, unknown>;
      if (data && (data.type === 'hala_contact' || data.id || data.phone)) {
        return {
          id: typeof data.id === 'string' ? data.id.trim() : undefined,
          name: typeof data.name === 'string' ? data.name.trim() : undefined,
          phone: typeof data.phone === 'string' ? data.phone.trim() : undefined,
          avatarUrl: typeof data.avatarUrl === 'string' ? data.avatarUrl.trim() : undefined,
          status: typeof data.status === 'string' ? data.status.trim() : undefined,
          raw: text,
        };
      }
    } catch {}
  }

  // 2. Deep-link URL: hala://contact?... or https://.../contact?...
  if (/^(?:hala:|https?:)/i.test(text)) {
    try {
      const normalized = text.replace(/^hala:\/\//i, 'https://hala.local/');
      const url = new URL(normalized);
      const id = url.searchParams.get('id')?.trim() || undefined;
      const phone = url.searchParams.get('phone')?.trim() || undefined;
      const name = url.searchParams.get('name')?.trim() || undefined;
      if (id || phone || name) {
        return { id, phone, name, raw: text };
      }
    } catch {}
  }

  // 3. vCard
  if (/BEGIN:VCARD/i.test(text)) {
    const fnMatch = text.match(/^(?:FN|N):(.*)$/im);
    const telMatch = text.match(/^TEL[^:]*:(.*)$/im);
    const noteMatch = text.match(/^NOTE:(.*)$/im);
    const name = fnMatch ? fnMatch[1].replace(/;/g, ' ').trim() : undefined;
    const phone = telMatch ? telMatch[1].trim() : undefined;
    let id: string | undefined;
    if (noteMatch?.[1]) {
      const idExtract = noteMatch[1].match(/Hala\s*ID:\s*([A-Za-z0-9_-]+)/i);
      if (idExtract) id = idExtract[1];
    }
    if (name || phone || id) {
      return { id, name, phone, raw: text };
    }
  }

  // 4. tel: URI or plain phone number
  if (/^tel:/i.test(text)) {
    const phone = text.replace(/^tel:/i, '').trim();
    if (phone) return { phone, raw: text };
  }

  const phoneLike = text.replace(/[\s()-]/g, '');
  if (/^\+?\d{7,16}$/.test(phoneLike)) {
    return { phone: phoneLike, raw: text };
  }

  // 5. Bare Hala User ID token
  if (/^[A-Za-z0-9_-]{8,64}$/.test(text)) {
    return { id: text, raw: text };
  }

  return null;
}

// -----------------------------------------------------------------------------
// Pure-TS QR Code Byte-Mode Matrix Encoder (ISO/IEC 18004, Versions 1..10, ECC M/L)
// -----------------------------------------------------------------------------

interface VersionSpec {
  version: number;
  size: number;
  totalCodewords: number;
  eccPerBlock: number;
  blocks: number;
  dataCapacity: number;
  alignment: number[];
}

// ECC Level M specifications (Versions 1..10) + Version 10 L fallback
const ECC_M_SPECS: VersionSpec[] = [
  { version: 1, size: 21, totalCodewords: 26, eccPerBlock: 10, blocks: 1, dataCapacity: 16, alignment: [] },
  { version: 2, size: 25, totalCodewords: 44, eccPerBlock: 16, blocks: 1, dataCapacity: 28, alignment: [6, 18] },
  { version: 3, size: 29, totalCodewords: 70, eccPerBlock: 26, blocks: 1, dataCapacity: 44, alignment: [6, 22] },
  { version: 4, size: 33, totalCodewords: 100, eccPerBlock: 18, blocks: 2, dataCapacity: 64, alignment: [6, 26] },
  { version: 5, size: 37, totalCodewords: 134, eccPerBlock: 24, blocks: 2, dataCapacity: 86, alignment: [6, 30] },
  { version: 6, size: 41, totalCodewords: 172, eccPerBlock: 16, blocks: 4, dataCapacity: 108, alignment: [6, 34] },
  { version: 7, size: 45, totalCodewords: 196, eccPerBlock: 18, blocks: 4, dataCapacity: 124, alignment: [6, 22, 38] },
  { version: 8, size: 49, totalCodewords: 242, eccPerBlock: 22, blocks: 4, dataCapacity: 154, alignment: [6, 24, 42] },
  { version: 9, size: 53, totalCodewords: 292, eccPerBlock: 22, blocks: 5, dataCapacity: 182, alignment: [6, 26, 46] },
  { version: 10, size: 57, totalCodewords: 346, eccPerBlock: 26, blocks: 5, dataCapacity: 216, alignment: [6, 28, 50] },
];

// Format info strings precomputed for ECC Level M (00) + Masks 0..7 (masked with 0x5412)
const FORMAT_BITS_ECC_M = [
  0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0,
];

// Precomputed Version Information (Versions 7..10, 18-bit Golay)
const VERSION_BITS: Record<number, number> = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
  10: 0x0a4d3,
};

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function computeRsEcc(data: number[], eccCount: number): number[] {
  let gen = [1];
  for (let i = 0; i < eccCount; i++) {
    const next = new Array(gen.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < gen.length; j++) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], factor);
    }
    gen = next;
  }

  const msg = [...data, ...new Array(eccCount).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const coef = msg[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        msg[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return msg.slice(data.length);
}

function encodeUtf8Bytes(input: string): number[] {
  if (typeof TextEncoder !== 'undefined') {
    return Array.from(new TextEncoder().encode(input));
  }
  const utf8: number[] = [];
  for (let i = 0; i < input.length; i++) {
    let code = input.charCodeAt(i);
    if (code < 0x80) {
      utf8.push(code);
    } else if (code < 0x800) {
      utf8.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(++i);
      code = 0x10000 + ((code & 0x3ff) << 10) + (next & 0x3ff);
      utf8.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    } else {
      utf8.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return utf8;
}

function selectMaskMask(maskId: number, r: number, c: number): boolean {
  switch (maskId) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function computePenalty(mat: boolean[][]): number {
  const n = mat.length;
  let score = 0;
  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (mat[r][c] === mat[r][c - 1]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else {
        run = 1;
      }
    }
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (mat[r][c] === mat[r - 1][c]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else {
        run = 1;
      }
    }
  }
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = mat[r][c];
      if (mat[r][c + 1] === v && mat[r + 1][c] === v && mat[r + 1][c + 1] === v) {
        score += 3;
      }
    }
  }
  return score;
}

export function encodeQrMatrix(text: string): boolean[][] {
  let bytes = encodeUtf8Bytes(text);
  // Truncate safely only if extraordinarily long (> 210 bytes)
  if (bytes.length > 210) {
    bytes = bytes.slice(0, 210);
  }

  let spec = ECC_M_SPECS[ECC_M_SPECS.length - 1];
  for (const s of ECC_M_SPECS) {
    const countBits = s.version >= 10 ? 16 : 8;
    const overheadBits = 4 + countBits;
    const totalNeededBytes = Math.ceil((overheadBits + bytes.length * 8) / 8);
    if (totalNeededBytes <= s.dataCapacity) {
      spec = s;
      break;
    }
  }

  // Build data bitstream: mode 0100 (Byte) + length + bytes + terminator + padding
  const bits: number[] = [0, 1, 0, 0];
  const countBits = spec.version >= 10 ? 16 : 8;
  for (let i = countBits - 1; i >= 0; i--) {
    bits.push((bytes.length >> i) & 1);
  }
  for (const b of bytes) {
    for (let i = 7; i >= 0; i--) {
      bits.push((b >> i) & 1);
    }
  }
  const maxDataBits = spec.dataCapacity * 8;
  for (let i = 0; i < 4 && bits.length < maxDataBits; i++) {
    bits.push(0);
  }
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (bits.length < maxDataBits) {
    const pb = padBytes[padIdx % 2];
    for (let i = 7; i >= 0; i--) bits.push((pb >> i) & 1);
    padIdx++;
  }

  const dataCodewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byteVal = 0;
    for (let j = 0; j < 8; j++) byteVal = (byteVal << 1) | bits[i + j];
    dataCodewords.push(byteVal);
  }

  // Split into RS blocks (for versions 1..10 M, group 1 & optional group 2)
  const numBlocks = spec.blocks;
  const totalData = spec.dataCapacity;
  const shortBlockDataLen = Math.floor(totalData / numBlocks);
  const longBlocks = totalData % numBlocks;
  const shortBlocks = numBlocks - longBlocks;

  const dataBlocks: number[][] = [];
  const eccBlocks: number[][] = [];
  let offset = 0;
  for (let b = 0; b < numBlocks; b++) {
    const len = b < shortBlocks ? shortBlockDataLen : shortBlockDataLen + 1;
    const slice = dataCodewords.slice(offset, offset + len);
    offset += len;
    dataBlocks.push(slice);
    eccBlocks.push(computeRsEcc(slice, spec.eccPerBlock));
  }

  // Interleave data codewords + ECC codewords
  const finalCodewords: number[] = [];
  const maxDataLen = shortBlockDataLen + (longBlocks > 0 ? 1 : 0);
  for (let i = 0; i < maxDataLen; i++) {
    for (let b = 0; b < numBlocks; b++) {
      if (i < dataBlocks[b].length) finalCodewords.push(dataBlocks[b][i]);
    }
  }
  for (let i = 0; i < spec.eccPerBlock; i++) {
    for (let b = 0; b < numBlocks; b++) {
      finalCodewords.push(eccBlocks[b][i]);
    }
  }

  const finalBits: number[] = [];
  for (const cw of finalCodewords) {
    for (let i = 7; i >= 0; i--) finalBits.push((cw >> i) & 1);
  }
  // Remainder zero bits (Versions 2..6 need 7, Versions 7..13 need 0)
  const remainderBits = spec.version >= 2 && spec.version <= 6 ? 7 : 0;
  for (let i = 0; i < remainderBits; i++) finalBits.push(0);

  // Place function patterns on base grid
  const n = spec.size;
  const fixed: boolean[][] = Array.from({ length: n }, () => new Array(n).fill(false));
  const base: boolean[][] = Array.from({ length: n }, () => new Array(n).fill(false));

  const setFixed = (r: number, c: number, val: boolean) => {
    if (r >= 0 && r < n && c >= 0 && c < n) {
      fixed[r][c] = true;
      base[r][c] = val;
    }
  };

  const placeFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        if (!inOuter) {
          setFixed(r, c, false);
        } else {
          const isDark =
            dr === 0 ||
            dr === 6 ||
            dc === 0 ||
            dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
          setFixed(r, c, isDark);
        }
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, n - 7);
  placeFinder(n - 7, 0);

  // Alignment patterns
  const alignCoords = spec.alignment;
  for (const r of alignCoords) {
    for (const c of alignCoords) {
      // Skip finder corners
      if ((r === 6 && c === 6) || (r === 6 && c === n - 7) || (r === n - 7 && c === 6)) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const isDark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
          setFixed(r + dr, c + dc, isDark);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    setFixed(6, i, i % 2 === 0);
    setFixed(i, 6, i % 2 === 0);
  }

  // Dark module
  setFixed(n - 8, 8, true);

  // Reserve format info cells
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFixed(8, i, false);
      setFixed(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFixed(8, n - 1 - i, false);
  }
  for (let i = 0; i < 7; i++) {
    setFixed(n - 1 - i, 8, false);
  }

  // Reserve & write version info (V7..V10)
  const verBits = VERSION_BITS[spec.version];
  if (verBits !== undefined) {
    for (let i = 0; i < 18; i++) {
      const bit = ((verBits >> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = (i % 3) + n - 11;
      setFixed(a, b, bit);
      setFixed(b, a, bit);
    }
  }

  // Try all 8 masks and pick lowest penalty
  let bestMatrix = base;
  let bestPenalty = Number.POSITIVE_INFINITY;

  for (let maskId = 0; maskId < 8; maskId++) {
    const mat = base.map((row) => [...row]);
    let bitIdx = 0;
    let dirUp = true;

    for (let colRight = n - 1; colRight >= 1; colRight -= 2) {
      if (colRight === 6) colRight = 5;
      for (let step = 0; step < n; step++) {
        const r = dirUp ? n - 1 - step : step;
        for (let dc = 0; dc < 2; dc++) {
          const c = colRight - dc;
          if (!fixed[r][c]) {
            const bit = bitIdx < finalBits.length ? finalBits[bitIdx] === 1 : false;
            bitIdx++;
            mat[r][c] = selectMaskMask(maskId, r, c) ? !bit : bit;
          }
        }
      }
      dirUp = !dirUp;
    }

    // Write 15-bit format string (ISO/IEC 18004: i=0 -> bit 14 MSB, i=14 -> bit 0 LSB)
    const fmt = FORMAT_BITS_ECC_M[maskId];
    for (let i = 0; i < 15; i++) {
      const bit = ((fmt >> (14 - i)) & 1) === 1;

      // Horizontal format strip (row 8)
      if (i < 6) mat[8][i] = bit;
      else if (i === 6) mat[8][7] = bit;
      else mat[8][n - 15 + i] = bit;

      // Vertical format strip (col 8)
      if (i < 7) mat[n - 1 - i][8] = bit;
      else if (i === 7) mat[8][8] = bit;
      else if (i === 8) mat[7][8] = bit;
      else mat[14 - i][8] = bit;
    }

    const penalty = computePenalty(mat);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMatrix = mat;
    }
  }

  return bestMatrix;
}

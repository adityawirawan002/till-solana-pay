// Zero-dependency QR Code generator (byte mode, versions 2-10, ECC level M).
// Returns a boolean matrix and a crisp SVG. No DOM, no network.
//
// The implementation follows ISO/IEC 18004: data codewords, Reed-Solomon ECC
// over GF(256), block interleaving, function patterns, and format/version bits.

const ECC_LEVEL_M = 0;
const FORMAT_BITS_M = 0;

// Indexed by version 2..10. Each block: [dataCodewords, eccCodewords].
const VERSIONS = {
  2: [[28, 16]],
  3: [[44, 26]],
  4: [[32, 18], [32, 18]],
  5: [[43, 24], [43, 24]],
  6: [[27, 16], [27, 16], [27, 16], [27, 16]],
  7: [[31, 18], [31, 18], [31, 18], [31, 18]],
  8: [[38, 22], [38, 22], [39, 22], [39, 22]],
  9: [[36, 22], [36, 22], [36, 22], [37, 22], [37, 22]],
  10: [[43, 26], [43, 26], [43, 26], [43, 26], [44, 26]]
};

const ALIGNMENT = {
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50]
};

const CAPACITY_BYTES = { 2: 26, 3: 42, 4: 62, 5: 84, 6: 106, 7: 122, 8: 152, 9: 180, 10: 213 };

function gfMul(a, b) {
  let p = 0;
  for (let i = 0; i < 8; i += 1) {
    if (b & 1) p ^= a;
    const hi = a & 0x80;
    a = (a << 1) & 0xff;
    if (hi) a ^= 0x1d;
    b >>= 1;
  }
  return p;
}

// Build the generator polynomial properly (roots at alpha^0..alpha^(n-1)).
function generator(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const root = exp(i);
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

const EXP = new Array(512);
const LOG = new Array(256).fill(0);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x = gfMul(x, 2);
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
}
function exp(i) {
  return EXP[i % 255];
}

function rsRemainder(data, degree) {
  const gen = generator(degree);
  const rem = new Array(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.shift();
    rem.push(0);
    for (let i = 0; i < degree; i += 1) rem[i] ^= gfMul(gen[i + 1], factor);
  }
  return rem;
}

function encodeData(bytes, version) {
  const dataCount = VERSIONS[version].reduce((sum, b) => sum + b[0], 0);
  const bits = [];
  const push = (value, len) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  const capacityBits = dataCount * 8;
  const terminator = Math.min(4, capacityBits - bits.length);
  push(0, terminator);
  while (bits.length % 8 !== 0) bits.push(0);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | bits[i + j];
    out.push(byte);
  }
  let pad = 0xec;
  while (out.length < dataCount) {
    out.push(pad);
    pad = pad === 0xec ? 0x11 : 0xec;
  }
  return out;
}

function interleave(data, version) {
  const spec = VERSIONS[version];
  const blocks = [];
  let offset = 0;
  for (const [dataCount, eccCount] of spec) {
    const chunk = data.slice(offset, offset + dataCount);
    offset += dataCount;
    blocks.push({ data: chunk, ecc: rsRemainder(chunk, eccCount) });
  }
  const out = [];
  const maxLen = Math.max(...blocks.map((b) => b.data.length));
  for (let i = 0; i < maxLen; i += 1) {
    for (const block of blocks) if (i < block.data.length) out.push(block.data[i]);
  }
  const eccLen = Math.max(...blocks.map((b) => b.ecc.length));
  for (let i = 0; i < eccLen; i += 1) {
    for (const block of blocks) if (i < block.ecc.length) out.push(block.ecc[i]);
  }
  return out;
}

function maskFn(mask, x, y) {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
    case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    case 7: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
    default: return false;
  }
}

function formatBits(mask) {
  const data = (FORMAT_BITS_M << 3) | mask;
  let value = data << 10;
  const gen = 0x537;
  for (let i = 14; i >= 10; i -= 1) {
    if ((value >>> i) & 1) value ^= gen << (i - 10);
  }
  return ((data << 10) | value) ^ 0x5412;
}

function versionBits(version) {
  let value = version << 12;
  const gen = 0x1f25;
  for (let i = 17; i >= 12; i -= 1) {
    if ((value >>> i) & 1) value ^= gen << (i - 12);
  }
  return (version << 12) | value;
}

function buildMatrix(version, codewords, mask) {
  const size = 17 + version * 4;
  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));

  const set = (x, y, dark) => {
    modules[y][x] = dark;
    reserved[y][x] = true;
  };

  // Finder patterns + separators.
  for (const [fx, fy] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
    for (let y = -1; y <= 7; y += 1) {
      for (let x = -1; x <= 7; x += 1) {
        const px = fx + x;
        const py = fy + y;
        if (px < 0 || py < 0 || px >= size || py >= size) continue;
        const inRing = x >= 0 && x <= 6 && y >= 0 && y <= 6;
        const dark = inRing && (x === 0 || x === 6 || y === 0 || y === 6 || (x >= 2 && x <= 4 && y >= 2 && y <= 4));
        set(px, py, dark);
      }
    }
  }

  // Timing patterns.
  for (let i = 8; i < size - 8; i += 1) {
    set(i, 6, i % 2 === 0);
    set(6, i, i % 2 === 0);
  }

  // Alignment patterns.
  const centers = ALIGNMENT[version];
  for (const cy of centers) {
    for (const cx of centers) {
      if ((cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6)) continue;
      for (let y = -2; y <= 2; y += 1) {
        for (let x = -2; x <= 2; x += 1) {
          set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
        }
      }
    }
  }

  // Dark module.
  set(8, size - 8, true);

  // Reserve format areas.
  for (let i = 0; i < 9; i += 1) {
    if (!reserved[8][i]) reserved[8][i] = true;
    if (!reserved[i][8]) reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i += 1) {
    reserved[8][size - 1 - i] = true;
    reserved[size - 1 - i][8] = true;
  }

  // Version info for v7+.
  if (version >= 7) {
    const bits = versionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const bit = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      reserved[b][a] = true;
      reserved[a][b] = true;
      modules[b][a] = bit;
      modules[a][b] = bit;
    }
  }

  // Data placement: right-to-left, bottom-to-top, skipping column 6.
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  const bitAt = (i) => {
    if (i >= totalBits) return false;
    const byte = codewords[i >> 3];
    return ((byte >>> (7 - (i & 7))) & 1) === 1;
  };
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      const y = upward ? size - 1 - vert : vert;
      for (let c = 0; c < 2; c += 1) {
        const x = right - c;
        if (reserved[y][x]) continue;
        let dark = bitAt(bitIndex);
        if (maskFn(mask, x, y)) dark = !dark;
        modules[y][x] = dark;
        bitIndex += 1;
      }
    }
    upward = !upward;
  }

  // Format info. modules[row][col].
  const format = formatBits(mask);
  const bit = (i) => ((format >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i += 1) modules[i][8] = bit(i);
  modules[7][8] = bit(6);
  modules[8][8] = bit(7);
  modules[8][7] = bit(8);
  for (let i = 9; i <= 14; i += 1) modules[8][14 - i] = bit(i);
  for (let i = 0; i <= 7; i += 1) modules[8][size - 1 - i] = bit(i);
  for (let i = 8; i <= 14; i += 1) modules[size - 15 + i][8] = bit(i);
  modules[size - 8][8] = true;

  return { modules, size };
}

function penalty(modules, size) {
  let score = 0;
  const line = (get) => {
    let run = 1;
    for (let i = 1; i < size; i += 1) {
      if (get(i) === get(i - 1)) run += 1;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  };
  for (let y = 0; y < size; y += 1) line((x) => modules[y][x]);
  for (let x = 0; x < size; x += 1) line((y) => modules[y][x]);
  let dark = 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) if (modules[y][x]) dark += 1;
  }
  const ratio = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(ratio - 50) / 5) * 10;
  return score;
}

export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(String(text))];
  let version = 2;
  while (version <= 10 && bytes.length > CAPACITY_BYTES[version]) version += 1;
  if (version > 10) throw new Error('QR payload too long (max 213 bytes)');
  const data = encodeData(bytes, version);
  const codewords = interleave(data, version);
  let best = null;
  for (let mask = 0; mask < 8; mask += 1) {
    const built = buildMatrix(version, codewords, mask);
    const score = penalty(built.modules, built.size);
    if (!best || score < best.score) best = { ...built, mask, score };
  }
  return { version, size: best.size, mask: best.mask, modules: best.modules };
}

export function qrSvg(text, { size = 240, margin = 4, dark = '#14211e', light = '#ffffff', label = 'Payment QR code' } = {}) {
  const { modules, size: n, version } = qrMatrix(text);
  const total = n + margin * 2;
  const parts = [];
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      if (modules[y][x]) parts.push(`M${x + margin} ${y + margin}h1v1h-1z`);
    }
  }
  const body = parts.join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${total} ${total}" role="img" aria-label="${escapeAttr(label)}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="${light}"/><path d="${body}" fill="${dark}"/><title>${escapeText(label)}</title></svg>`;
}

function escapeAttr(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function escapeText(s) {
  return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

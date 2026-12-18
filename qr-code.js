// Compact ISO/IEC 18004 QR Code SVG Generator (Versions 1-10, Byte mode, EC Level M)

const EC_LEVEL_M_TABLE = [
  null,
  // [totalCodewords, ecPerBlock, numBlocksGroup1, dataCodewordsGroup1]
  [26, 10, 1, 16],   // V1 (21x21)
  [44, 16, 1, 28],   // V2 (25x25)
  [70, 26, 1, 44],   // V3 (29x29)
  [100, 18, 2, 32],  // V4 (33x33) -> 64 data
  [134, 24, 2, 43],  // V5 (37x37) -> 86 data
  [172, 16, 4, 27],  // V6 (41x41) -> 108 data
  [196, 18, 4, 31],  // V7 (45x45) -> 124 data
  [242, 22, 2, 38, 2, 39], // V8 (49x49) -> 154 data
  [292, 22, 3, 36, 2, 37], // V9 (53x53) -> 182 data
  [346, 26, 4, 43, 1, 44], // V10 (57x57) -> 216 data
];

const ALIGNMENT_POSITIONS = [
  null,
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

// GF(256) with primitive polynomial 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Array(ecLen).fill(0);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.shift();
    rem.push(0);
    for (let i = 0; i < ecLen; i += 1) {
      rem[i] ^= gfMul(gen[i + 1], factor);
    }
  }
  return rem;
}

function encodeDataCodewords(bytes, version) {
  const info = EC_LEVEL_M_TABLE[version];
  const g1Blocks = info[2];
  const g1Data = info[3];
  const g2Blocks = info[4] || 0;
  const g2Data = info[5] || 0;
  const totalData = g1Blocks * g1Data + g2Blocks * g2Data;

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
  };

  // Byte mode indicator (0100), 8-bit count for V1-V9, 16-bit count for V10+
  pushBits(0b0100, 4);
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);

  const capacityBits = totalData * 8;
  const terminatorLen = Math.min(4, capacityBits - bits.length);
  pushBits(0, terminatorLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j += 1) val = (val << 1) | bits[i + j];
    codewords.push(val);
  }

  let padToggle = true;
  while (codewords.length < totalData) {
    codewords.push(padToggle ? 0xec : 0x11);
    padToggle = !padToggle;
  }

  // Split into RS blocks & interleave
  const ecPerBlock = info[1];
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;

  for (let b = 0; b < g1Blocks; b += 1) {
    const slice = codewords.slice(offset, offset + g1Data);
    offset += g1Data;
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEcc(slice, ecPerBlock));
  }
  for (let b = 0; b < g2Blocks; b += 1) {
    const slice = codewords.slice(offset, offset + g2Data);
    offset += g2Data;
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEcc(slice, ecPerBlock));
  }

  const result = [];
  const maxDataLen = Math.max(g1Data, g2Data);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const blk of dataBlocks) {
      if (i < blk.length) result.push(blk[i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i += 1) {
    for (const blk of ecBlocks) result.push(blk[i]);
  }
  return result;
}

function buildMatrix(version, codewords) {
  const size = version * 4 + 17;
  const grid = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, val) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      grid[r][c] = val ? 1 : 0;
      isFunc[r][c] = 1;
    }
  };

  // Finder patterns + separators
  const drawFinder = (top, left) => {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const dist = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        const dark = dist !== 2 && dist !== 4;
        setFunc(top + r, left + c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    const dark = i % 2 === 0;
    setFunc(6, i, dark);
    setFunc(i, 6, dark);
  }

  // Alignment patterns
  const alignPos = ALIGNMENT_POSITIONS[version];
  for (const r of alignPos) {
    for (const c of alignPos) {
      if (isFunc[r][c]) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          setFunc(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
        }
      }
    }
  }

  // Reserve format info + dark module
  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      setFunc(8, i, 0);
      setFunc(i, 8, 0);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunc(8, size - 1 - i, 0);
    setFunc(size - 1 - i, 8, 0);
  }
  setFunc(size - 8, 8, 1);

  // Reserve version info for V7+
  if (version >= 7) {
    let rem = version << 12;
    for (let i = 17; i >= 12; i -= 1) {
      if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
    }
    const vBits = (version << 12) | rem;
    for (let i = 0; i < 18; i += 1) {
      const bit = (vBits >>> i) & 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  // Place data bits zig-zag
  const allBits = [];
  for (const cw of codewords) {
    for (let i = 7; i >= 0; i -= 1) allBits.push((cw >>> i) & 1);
  }

  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col -= 1;
    for (let i = 0; i < size; i += 1) {
      const row = upward ? size - 1 - i : i;
      for (const dc of [0, -1]) {
        const c = col + dc;
        if (!isFunc[row][c]) {
          grid[row][c] = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
        }
      }
    }
    upward = !upward;
  }

  return { grid, isFunc, size };
}

function applyMaskAndFormat(baseGrid, isFunc, size, maskId) {
  const masked = baseGrid.map((row) => Int8Array.from(row));
  const maskFns = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (_, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];
  const fn = maskFns[maskId];

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (!isFunc[r][c] && fn(r, c)) masked[r][c] ^= 1;
    }
  }

  // Format info for EC Level M (00) + 3-bit maskId -> 15-bit BCH + XOR 0x5412
  const data = (0b00 << 3) | maskId;
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  const fmtBits = ((data << 10) | rem) ^ 0x5412;

  // ISO 18004: bit 14 at (8,0) & (size-1,8); bit 0 at (0,8) & (8,size-1)
  for (let i = 0; i <= 5; i += 1) masked[8][i] = (fmtBits >>> (14 - i)) & 1;
  masked[8][7] = (fmtBits >>> 8) & 1;
  masked[8][8] = (fmtBits >>> 7) & 1;
  masked[7][8] = (fmtBits >>> 6) & 1;
  for (let i = 9; i < 15; i += 1) masked[14 - i][8] = (fmtBits >>> (14 - i)) & 1;

  for (let i = 0; i < 7; i += 1) masked[size - 1 - i][8] = (fmtBits >>> (14 - i)) & 1;
  for (let i = 7; i < 15; i += 1) masked[8][size - 15 + i] = (fmtBits >>> (14 - i)) & 1;
  masked[size - 8][8] = 1;

  return masked;
}

function penaltyScore(grid, size) {
  let score = 0;
  // Rule 1: runs of 5+ same color
  for (let r = 0; r < size; r += 1) {
    let run = 1;
    for (let c = 1; c < size; c += 1) {
      if (grid[r][c] === grid[r][c - 1]) run += 1;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    if (run >= 5) score += run - 2;
  }
  for (let c = 0; c < size; c += 1) {
    let run = 1;
    for (let r = 1; r < size; r += 1) {
      if (grid[r][c] === grid[r - 1][c]) run += 1;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    if (run >= 5) score += run - 2;
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) score += 3;
    }
  }
  return score;
}

export function generateQrSvg(text, { sizePx = 196, margin = 3 } = {}) {
  const bytes = new TextEncoder().encode(String(text));

  let version = 1;
  while (version <= 10) {
    const info = EC_LEVEL_M_TABLE[version];
    const dataCap = info[2] * info[3] + (info[4] || 0) * (info[5] || 0);
    const headerBits = 4 + (version <= 9 ? 8 : 16);
    if (Math.ceil((headerBits + bytes.length * 8) / 8) <= dataCap) break;
    version += 1;
  }
  if (version > 10) throw new Error('QR payload too long');

  const codewords = encodeDataCodewords(bytes, version);
  const { grid, isFunc, size } = buildMatrix(version, codewords);

  let bestGrid = null;
  let bestScore = Infinity;
  for (let maskId = 0; maskId < 8; maskId += 1) {
    const candidate = applyMaskAndFormat(grid, isFunc, size, maskId);
    const s = penaltyScore(candidate, size);
    if (s < bestScore) {
      bestScore = s;
      bestGrid = candidate;
    }
  }

  const total = size + margin * 2;
  let pathD = '';
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (bestGrid[r][c] === 1) {
        pathD += `M${c + margin},${r + margin}h1v1h-1z`;
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges" role="img" aria-label="UPI Payment QR Code"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${pathD}" fill="#110e0c"/></svg>`;
}

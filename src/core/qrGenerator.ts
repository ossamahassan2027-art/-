// Pure offline QR Code matrix SVG generator (Byte mode, Version 3..6, EC Level L)
// Zero external APIs or CDN dependencies — generates crisp, scannable QR SVGs offline.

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
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecCount: number): number[] {
  let poly = [1];
  for (let i = 0; i < ecCount; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: number[], ecCount: number): number[] {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Array<number>(data.length + ecCount).fill(0);
  for (let i = 0; i < data.length; i++) res[i] = data[i];
  for (let i = 0; i < data.length; i++) {
    const factor = res[i];
    if (factor !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], factor);
      }
    }
  }
  return res.slice(data.length);
}

// Single-block Version 2..5 L specs (EC Level L, 1 RS block):
// v2 (25x25): 34 data, 10 ec; v3 (29x29): 55 data, 15 ec; v4 (33x33): 80 data, 20 ec; v5 (37x37): 108 data, 26 ec
const VERSION_SPECS = [
  { version: 2, size: 25, dataBytes: 34, ecBytes: 10, align: [6, 18] },
  { version: 3, size: 29, dataBytes: 55, ecBytes: 15, align: [6, 22] },
  { version: 4, size: 33, dataBytes: 80, ecBytes: 20, align: [6, 26] },
  { version: 5, size: 37, dataBytes: 108, ecBytes: 26, align: [6, 30] },
];

export function buildQrMatrix(text: string): boolean[][] {
  const utf8 = Array.from(new TextEncoder().encode(text));
  const spec =
    VERSION_SPECS.find((s) => utf8.length + 2 <= s.dataBytes) ??
    VERSION_SPECS[VERSION_SPECS.length - 1];
  const payload = utf8.slice(0, spec.dataBytes - 2);

  // Build bitstream: mode 0100 (4 bits) + len (8 bits) + data + terminator + padding
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(payload.length, 8);
  for (const b of payload) pushBits(b, 8);
  const maxBits = spec.dataBytes * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (bits.length < maxBits) {
    pushBits(padBytes[padIdx % 2], 8);
    padIdx++;
  }

  const dataCodewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    dataCodewords.push(byte);
  }
  const ecCodewords = rsEncode(dataCodewords, spec.ecBytes);
  const allBytes = [...dataCodewords, ...ecCodewords];
  const totalBits: number[] = [];
  for (const b of allBytes) {
    for (let i = 7; i >= 0; i--) totalBits.push((b >> i) & 1);
  }

  const N = spec.size;
  const grid: (boolean | null)[][] = Array.from({ length: N }, () =>
    Array<boolean | null>(N).fill(null)
  );
  const reserved: boolean[][] = Array.from({ length: N }, () =>
    Array<boolean>(N).fill(false)
  );

  const setFixed = (r: number, c: number, val: boolean) => {
    if (r >= 0 && r < N && c >= 0 && c < N) {
      grid[r][c] = val;
      reserved[r][c] = true;
    }
  };

  const placeFinder = (top: number, left: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || rr >= N || cc < 0 || cc >= N) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const val =
          inOuter &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setFixed(rr, cc, val);
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, N - 7);
  placeFinder(N - 7, 0);

  // Timing patterns
  for (let i = 8; i < N - 8; i++) {
    setFixed(6, i, i % 2 === 0);
    setFixed(i, 6, i % 2 === 0);
  }

  // Alignment pattern
  const aPos = spec.align[1];
  for (let r = -2; r <= 2; r++) {
    for (let c = -2; c <= 2; c++) {
      const val = Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0);
      setFixed(aPos + r, aPos + c, val);
    }
  }

  // Dark module & reserve format info strips
  setFixed(N - 8, 8, true);
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8][i] = true;
      reserved[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][N - 1 - i] = true;
    reserved[N - 1 - i][8] = true;
  }

  // Place data bits (zigzag) with mask 0 ((r + c) % 2 === 0)
  let bitIdx = 0;
  let upward = true;
  for (let col = N - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < N; step++) {
      const row = upward ? N - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = col - dx;
        if (reserved[row][c]) continue;
        const rawBit = bitIdx < totalBits.length ? totalBits[bitIdx++] === 1 : false;
        const maskBit = (row + c) % 2 === 0;
        grid[row][c] = maskBit ? !rawBit : rawBit;
      }
    }
    upward = !upward;
  }

  // Format info for EC Level L (01) + Mask 0 (000) -> 0x77C4 (15 bits: 111011111000100)
  const fmtBits = 0b111011111000100;
  for (let i = 0; i < 15; i++) {
    const bit = ((fmtBits >> (14 - i)) & 1) === 1;
    if (i < 6) grid[i][8] = bit;
    else if (i < 8) grid[i + 1][8] = bit;
    else grid[8][14 - i >= 6 ? 14 - i + 1 : 14 - i] = bit;
  }
  // Standard secondary placement
  const fmtArr = Array.from({ length: 15 }, (_, idx) => ((fmtBits >> (14 - idx)) & 1) === 1);
  const coordsA: [number, number][] = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  const coordsB: [number, number][] = [
    [N - 1, 8], [N - 2, 8], [N - 3, 8], [N - 4, 8], [N - 5, 8], [N - 6, 8], [N - 7, 8],
    [8, N - 8], [8, N - 7], [8, N - 6], [8, N - 5], [8, N - 4], [8, N - 3], [8, N - 2], [8, N - 1],
  ];
  for (let i = 0; i < 15; i++) {
    const [ra, ca] = coordsA[i];
    const [rb, cb] = coordsB[i];
    grid[ra][ca] = fmtArr[14 - i];
    grid[rb][cb] = fmtArr[i];
  }

  return grid.map((row) => row.map((cell) => Boolean(cell)));
}

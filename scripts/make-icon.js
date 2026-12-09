'use strict';

/* ============================================================
 * GAME HUB - app icon generator (no dependencies, Node core only)
 *
 * Generates build/icon.png (512x512, neon "GH" logo).
 * electron-builder picks it up automatically from build/ and
 * converts it to .ico for the Windows exe/installer.
 *
 * Run manually:  npm run icon
 * Also runs as the first step of `npm run dist`.
 * ============================================================ */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZE = 512;
const OUT_DIR = path.join(__dirname, '..', 'build');
const OUT_FILE = path.join(OUT_DIR, 'icon.png');

/* ---------------- tiny PNG encoder ---------------- */

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------------- design helpers ---------------- */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Signed distance to a rounded rectangle centered at (cx, cy). */
function sdRoundRect(px, py, cx, cy, half, radius) {
  const qx = Math.abs(px - cx) - (half - radius);
  const qy = Math.abs(py - cy) - (half - radius);
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - radius;
}

const smooth = (edge0, edge1, x) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** 5x7 pixel-font bitmaps */
const FONT = {
  G: ['01110', '10001', '10000', '10011', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
};

/* ---------------- ICO writer (standard multi-size BMP, 32bpp) ---------------- */

/** Box-average downscale of the 512px RGBA buffer to size S. */
function downscale(src, srcSize, size) {
  const out = Buffer.alloc(size * size * 4);
  const factor = srcSize / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sx0 = Math.floor(x * factor);
      const sy0 = Math.floor(y * factor);
      const sx1 = Math.min(srcSize, Math.floor((x + 1) * factor));
      const sy1 = Math.min(srcSize, Math.floor((y + 1) * factor));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const j = (sy * srcSize + sx) * 4;
          const av = src[j + 3] / 255; // weight by alpha (transparent bg)
          r += src[j] * av; g += src[j + 1] * av; b += src[j + 2] * av;
          a += src[j + 3];
          n++;
        }
      }
      const o = (y * size + x) * 4;
      if (n === 0 || a === 0) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0; continue; }
      const aw = a / (255 * n); // average alpha 0..1
      const cover = aw > 0 ? 1 / aw : 0; // compensate premultiplied-by-alpha color
      out[o] = clamp(Math.round((r / n) * cover), 0, 255);
      out[o + 1] = clamp(Math.round((g / n) * cover), 0, 255);
      out[o + 2] = clamp(Math.round((b / n) * cover), 0, 255);
      out[o + 3] = clamp(Math.round(a / n), 0, 255);
    }
  }
  return out;
}

/** One ICO image entry: BITMAPINFOHEADER + BGRA rows bottom-up + AND mask. */
function icoEntry(pixels, size) {
  const maskRow = Math.ceil(size / 32) * 4; // AND-mask row size (bytes), 4-aligned
  const buf = Buffer.alloc(40 + size * size * 4 + maskRow * size);
  let off = 0;

  buf.writeUInt32LE(40, off); // biSize
  buf.writeInt32LE(size, off + 4); // biWidth
  buf.writeInt32LE(size * 2, off + 8); // biHeight: XOR + AND
  buf.writeUInt16LE(1, off + 12); // biPlanes
  buf.writeUInt16LE(32, off + 14); // biBitCount
  off += 40;

  for (let y = size - 1; y >= 0; y--) {
    for (let x = 0; x < size; x++) {
      const j = (y * size + x) * 4;
      buf[off++] = pixels[j + 2]; // B
      buf[off++] = pixels[j + 1]; // G
      buf[off++] = pixels[j]; // R
      buf[off++] = pixels[j + 3]; // A
    }
  }
  // AND mask: all zero -> transparency fully driven by the alpha byte
  return buf;
}

function writeIco(rgba, srcSize, file) {
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const entries = sizes.map((s) => ({ size: s, data: icoEntry(downscale(rgba, srcSize, s), s) }));

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(entries.length, 4);

  const dir = Buffer.alloc(16 * entries.length);
  let offset = header.length + dir.length;
  entries.forEach((e, i) => {
    const d = i * 16;
    dir[d] = e.size >= 256 ? 0 : e.size; // width
    dir[d + 1] = e.size >= 256 ? 0 : e.size; // height
    dir[d + 2] = 0; // color count
    dir[d + 3] = 0; // reserved
    dir.writeUInt16LE(1, d + 4); // planes
    dir.writeUInt16LE(32, d + 6); // bit count
    dir.writeUInt32LE(e.data.length, d + 8);
    dir.writeUInt32LE(offset, d + 12);
    offset += e.data.length;
  });

  fs.writeFileSync(file, Buffer.concat([header, dir, ...entries.map((e) => e.data)]));
  console.log('Icon written: ' + file + ' (' + sizes.join(',') + ')');
}

/* ---------------- render ---------------- */

function main() {
  const C = SIZE / 2;
  const px = Buffer.alloc(SIZE * SIZE * 4);
  const put = (i, r, g, b, a) => {
    const j = i * 4;
    const sa = a / 255;
    px[j] = Math.round(px[j] * (1 - sa) + r * sa);
    px[j + 1] = Math.round(px[j + 1] * (1 - sa) + g * sa);
    px[j + 2] = Math.round(px[j + 2] * (1 - sa) + b * sa);
    px[j + 3] = Math.max(px[j + 3], Math.round(a));
  };

  // Neon gradient color at t in [0,1] : purple -> pink
  const grad = (t) => ({
    r: Math.round(168 + (236 - 168) * t),
    g: Math.round(85 + (72 - 85) * t),
    b: Math.round(247 + (153 - 247) * t),
  });

  // "GH" letter cell rectangles (each cell ~30px)
  const CELL = 30;
  const GAP = 1; // gap column between letters
  const cells = [];
  ['G', 'H'].forEach((ch, li) => {
    const bm = FONT[ch];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (bm[row][col] === '1') {
          cells.push({ x: col + li * (5 + GAP), y: row });
        }
      }
    }
  });
  const cols = 5 + GAP + 5;
  const lettersX0 = C - (cols * CELL) / 2;
  const lettersY0 = C - (7 * CELL) / 2;
  const letterRects = cells.map((c) => ({
    x0: lettersX0 + c.x * CELL,
    y0: lettersY0 + c.y * CELL,
    x1: lettersX0 + (c.x + 1) * CELL,
    y1: lettersY0 + (c.y + 1) * CELL,
  }));
  const lettersX1 = lettersX0 + cols * CELL;

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;

      // 1) rounded-square dark background, transparent corners
      const sdBg = sdRoundRect(x, y, C, C, 246, 92);
      if (sdBg <= 0) {
        const t = y / SIZE; // subtle vertical tint
        const r = Math.round(20 + 4 * (1 - t));
        const g = Math.round(20 + 3 * (1 - t));
        const b = Math.round(38 + 8 * (1 - t));
        const a = 255 * smooth(-1.5, 0.5, sdBg + 1); // AA edge
        put(i, r, g, b, a);
      }

      // 2) neon gradient ring with soft glow
      const sdRing = sdRoundRect(x, y, C, C, 224, 72);
      const ringT = clamp((x - 40) / (SIZE - 80), 0, 1);
      const rc = grad(ringT);
      const band = 1 - smooth(4.5, 7.5, Math.abs(sdRing)); // crisp band ~5px
      if (band > 0) put(i, rc.r, rc.g, rc.b, 255 * band * 0.95);
      if (sdRing > 5) {
        const d = sdRing - 5;
        const glow = Math.exp(-(d * d) / (2 * 13 * 13)) * 130 * smooth(0, 26, d + 26);
        if (glow > 2) put(i, rc.r, rc.g, rc.b, glow);
      }

      // 3) "GH" letters + glow halo
      const lt = clamp((x - lettersX0) / (lettersX1 - lettersX0), 0, 1);
      const lc = grad(lt);
      let inLetter = false;
      let minDist = 1e9;
      for (const rct of letterRects) {
        if (x >= rct.x0 && x < rct.x1 && y >= rct.y0 && y < rct.y1) {
          inLetter = true;
          break;
        }
        const dx = Math.max(rct.x0 - x, 0, x - (rct.x1 - 1));
        const dy = Math.max(rct.y0 - y, 0, y - (rct.y1 - 1));
        const d = Math.hypot(dx, dy);
        if (d < minDist) minDist = d;
      }
      if (inLetter) {
        put(i, lc.r, lc.g, lc.b, 255);
      } else if (minDist < 42) {
        const glow = Math.exp(-(minDist * minDist) / (2 * 12 * 12)) * 200;
        if (glow > 2) put(i, lc.r, lc.g, lc.b, glow);
      }
    }
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUT_FILE, encodePng(SIZE, SIZE, px));
  console.log('Icon written: ' + OUT_FILE + ' (' + SIZE + 'x' + SIZE + ')');
  writeIco(px, SIZE, path.join(OUT_DIR, 'icon.ico'));
}

main();

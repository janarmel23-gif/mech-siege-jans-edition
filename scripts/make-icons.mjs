// Draws the Mech Siege: Jans Edition app icon (a robot head on a gold-rimmed badge) and writes the PNG
// sizes that phones, tablets and desktops need for installing the game.
//   node scripts/make-icons.mjs
// No dependencies: a tiny anti-aliased rasterizer plus a PNG encoder on top of zlib.
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';

const OUT = path.resolve('client/public/icons');
fs.mkdirSync(OUT, { recursive: true });

const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function png(w, h, rgba) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// shapes in a 0..1 unit square; each returns signed distance (negative = inside)
const circle = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) - r;
const rrect = (cx, cy, hw, hh, r) => (x, y) => { const qx = Math.abs(x - cx) - hw + r, qy = Math.abs(y - cy) - hh + r; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r; };
const hex = c => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function draw(size, { maskable = false } = {}) {
  const buf = Buffer.alloc(size * size * 4);
  const s = maskable ? 0.8 : 1; // maskable icons keep everything inside the safe 80% circle
  const layers = [
    // [shape, colour(x,y) ] painted in order
    [maskable ? (x, y) => -1 : rrect(0.5, 0.5, 0.48, 0.48, 0.2), (x, y) => mix(hex(0x2a3550), hex(0x141a28), y)],
    [circle(0.5, 0.5, 0.42 * s), () => hex(0xf0a020)],
    [circle(0.5, 0.5, 0.385 * s), (x, y) => mix(hex(0x4fb6ff), hex(0x1f5fa8), y)],
    // robot head
    [rrect(0.5, 0.53, 0.2 * s, 0.17 * s, 0.05 * s), (x, y) => mix(hex(0xdfe6ee), hex(0x9aa3ad), y)],
    [rrect(0.5, 0.52, 0.15 * s, 0.065 * s, 0.03 * s), () => hex(0x15171b)],
    [circle(0.5 - 0.075 * s, 0.52, 0.035 * s), () => hex(0x7ff6ff)],
    [circle(0.5 + 0.075 * s, 0.52, 0.035 * s), () => hex(0x7ff6ff)],
    [rrect(0.5, 0.64, 0.09 * s, 0.018 * s, 0.01 * s), () => hex(0x5d636b)],
    [rrect(0.5, 0.33, 0.012 * s, 0.05 * s, 0.006 * s), () => hex(0x5d636b)],
    [circle(0.5, 0.275, 0.03 * s), () => hex(0xff4a3a)],
    [rrect(0.5 - 0.215 * s, 0.53, 0.025 * s, 0.06 * s, 0.012 * s), () => hex(0x5d636b)],
    [rrect(0.5 + 0.215 * s, 0.53, 0.025 * s, 0.06 * s, 0.012 * s), () => hex(0x5d636b)],
  ];
  const aa = 1.2 / size;
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const x = (px + 0.5) / size, y = (py + 0.5) / size;
    let col = [0, 0, 0], a = 0;
    for (const [shape, paint] of layers) {
      const d = shape(x, y);
      const cov = Math.min(1, Math.max(0, 0.5 - d / aa));
      if (cov <= 0) continue;
      col = mix(col, paint(x, y), cov); a = a + (1 - a) * cov;
    }
    const i = (py * size + px) * 4;
    buf[i] = col[0]; buf[i + 1] = col[1]; buf[i + 2] = col[2]; buf[i + 3] = Math.round(a * 255);
  }
  return png(size, size, buf);
}

for (const [name, size, opts] of [['icon-192.png', 192], ['icon-512.png', 512], ['maskable-512.png', 512, { maskable: true }], ['apple-touch-icon.png', 180, { maskable: true }], ['favicon-32.png', 32]]) {
  fs.writeFileSync(path.join(OUT, name), draw(size, opts));
  console.log('wrote', name);
}

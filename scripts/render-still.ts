// Renders the still images shown before the live simulation starts, and to
// visitors without JavaScript. Runs the solver to a developed vortex street,
// colours the vorticity and writes RGBA PNGs at lattice resolution (the page
// scales them up, like the live canvas).
//
//   node scripts/render-still.ts                 writes public/flow-still-{wide,narrow}.png
//   node scripts/render-still.ts <preview-dir>   also writes 4x previews on the dark background

import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Lbm } from '../src/lib/lbm.ts';
import { vorticityToRgba } from '../src/lib/flow-engine.ts';
import { LAYOUTS, RE, THEMES, cylinderRadius, type LayoutName } from '../src/lib/hero-config.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const previewDir = process.argv[2];

const SIZES: Record<LayoutName, [number, number]> = {
  wide: [290, 166], // typical desktop header, about 1.75 : 1
  narrow: [128, 122], // the band above the text on phones
};

function main(): void {
  for (const name of Object.keys(SIZES) as LayoutName[]) {
    const [nx, ny] = SIZES[name];
    const layout = LAYOUTS[name];
    const radius = cylinderRadius(nx, ny);
    const sim = new Lbm({
      nx,
      ny,
      cx: Math.round(layout.cylinderX * nx),
      cy: Math.round(layout.cylinderY * ny),
      radius,
      re: RE,
    });
    sim.seedVortexStreet();
    for (let i = 0; i < 4000; i++) sim.step();
    if (sim.unstable()) throw new Error(`${name}: simulation blew up`);

    const rgba = new Uint8ClampedArray(nx * ny * 4);
    vorticityToRgba(sim, new Float32Array(nx * ny), rgba, THEMES.dark);
    drawDisc(rgba, nx, ny, sim.cx, sim.cy, radius, [128, 136, 150], 0.45);

    const out = join(root, 'public', `flow-still-${name}.png`);
    writeFileSync(out, encodePng(rgba, nx, ny));
    console.log(`${out}  ${nx}x${ny}, radius ${radius.toFixed(1)}, ${sim.steps} steps`);

    if (previewDir) {
      mkdirSync(previewDir, { recursive: true });
      const scale = 4;
      const big = upscaleOver(rgba, nx, ny, scale, [11, 15, 22]);
      writeFileSync(join(previewDir, `preview-${name}.png`), encodePng(big, nx * scale, ny * scale));
    }
  }
}

/** Antialiased translucent disc, blended over the image (the cylinder). */
function drawDisc(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  r: number,
  rgb: [number, number, number],
  alpha: number,
): void {
  const ss = 4;
  for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++) {
    for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      let hit = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const px = x - 0.5 + (sx + 0.5) / ss;
          const py = y - 0.5 + (sy + 0.5) / ss;
          if ((px - cx) ** 2 + (py - cy) ** 2 <= r * r) hit++;
        }
      }
      if (!hit) continue;
      const a = (alpha * hit) / (ss * ss);
      const j = (y * w + x) * 4;
      const da = data[j + 3] / 255;
      const oa = a + da * (1 - a);
      for (let c = 0; c < 3; c++) data[j + c] = (rgb[c] * a + data[j + c] * da * (1 - a)) / oa;
      data[j + 3] = oa * 255;
    }
  }
}

/** Bilinear upscale composited over a solid background, for previews. */
function upscaleOver(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  s: number,
  bg: [number, number, number],
): Uint8ClampedArray {
  const W = w * s;
  const H = h * s;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let Y = 0; Y < H; Y++) {
    const fy = Math.min(h - 1, Math.max(0, (Y + 0.5) / s - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(h - 1, y0 + 1);
    const ty = fy - y0;
    for (let X = 0; X < W; X++) {
      const fx = Math.min(w - 1, Math.max(0, (X + 0.5) / s - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(w - 1, x0 + 1);
      const tx = fx - x0;
      const J = (Y * W + X) * 4;
      const px = [0, 0, 0, 0];
      const taps: Array<[number, number]> = [
        [(y0 * w + x0) * 4, (1 - tx) * (1 - ty)],
        [(y0 * w + x1) * 4, tx * (1 - ty)],
        [(y1 * w + x0) * 4, (1 - tx) * ty],
        [(y1 * w + x1) * 4, tx * ty],
      ];
      for (const [j, wt] of taps) {
        const a = src[j + 3] / 255;
        for (let c = 0; c < 3; c++) px[c] += src[j + c] * a * wt; // premultiplied
        px[3] += a * wt;
      }
      for (let c = 0; c < 3; c++) out[J + c] = px[c] + bg[c] * (1 - px[3]);
      out[J + 3] = 255;
    }
  }
  return out;
}

function encodePng(rgba: Uint8ClampedArray, w: number, h: number): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0; // no filter
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

main();

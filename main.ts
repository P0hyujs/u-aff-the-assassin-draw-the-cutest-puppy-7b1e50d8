// Draw the Cutest Puppy
// A golden-retriever puppy portrait drawn entirely with code: a pure-stdlib
// Node rasterizer + hand-rolled PNG encoder. No camera, no photo, no PIL —
// the puppy is painted pixel by pixel: big glossy eyes, floppy ears, pink
// tongue out, red bandana, soft warm light.
//
// Output: $MAKEFUN_OUTPUT_DIR/entry.png — 1024x1024, <= 1 MiB.
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";

const W = 1024;
const H = 1024;
type C = [number, number, number];

// ---------- float RGB canvas ----------
const px = new Float32Array(W * H * 3);
function setPx(x: number, y: number, r: number, g: number, b: number, a: number): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  px[i] = px[i] * (1 - a) + r * a;
  px[i + 1] = px[i + 1] * (1 - a) + g * a;
  px[i + 2] = px[i + 2] * (1 - a) + b * a;
}
// soft-edged filled ellipse
function ellipse(cx: number, cy: number, rx: number, ry: number, c: C, alpha: number, feather = 2): void {
  const x0 = Math.max(0, Math.floor(cx - rx - feather));
  const x1 = Math.min(W - 1, Math.ceil(cx + rx + feather));
  const y0 = Math.max(0, Math.floor(cy - ry - feather));
  const y1 = Math.min(H - 1, Math.ceil(cy + ry + feather));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rx, dy = (y - cy) / ry;
      const d = dx * dx + dy * dy;
      if (d >= 1.04) continue;
      let a = alpha;
      if (d > 0.94) a = alpha * Math.max(0, (1.04 - d) / 0.1);
      setPx(x, y, c[0], c[1], c[2], a);
    }
  }
}
// rotated soft-edged filled ellipse
function rellipse(cx: number, cy: number, rx: number, ry: number, rot: number, c: C, alpha: number, feather = 2): void {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const R = Math.max(rx, ry) + feather;
  const x0 = Math.max(0, Math.floor(cx - R));
  const x1 = Math.min(W - 1, Math.ceil(cx + R));
  const y0 = Math.max(0, Math.floor(cy - R));
  const y1 = Math.min(H - 1, Math.ceil(cy + R));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const lx = (x - cx) * cos + (y - cy) * sin;
      const ly = -(x - cx) * sin + (y - cy) * cos;
      const d = (lx / rx) * (lx / rx) + (ly / ry) * (ly / ry);
      if (d >= 1.04) continue;
      let a = alpha;
      if (d > 0.94) a = alpha * Math.max(0, (1.04 - d) / 0.1);
      setPx(x, y, c[0], c[1], c[2], a);
    }
  }
}
// radial gradient disc: c0 at centre -> c1 at edge
function radialDisc(cx: number, cy: number, r: number, c0: C, c1: C, alpha = 1, squashY = 1): void {
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(W - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r * squashY));
  const y1 = Math.min(H - 1, Math.ceil(cy + r * squashY));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / r, dy = (y - cy) / (r * squashY);
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 1) continue;
      const t = d;
      const a = alpha * (d > 0.97 ? Math.max(0, (1 - d) / 0.03) : 1);
      setPx(x, y, c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t, a);
    }
  }
}
// organic wobbly blob, filled with a vertical shade
function blob(cx: number, cy: number, rBase: number, wob: number, f1: number, f2: number, ph: number,
  cTop: C, cBot: C, alpha = 1, squashY = 1): void {
  const x0 = Math.max(0, Math.floor(cx - rBase * 1.3));
  const x1 = Math.min(W - 1, Math.ceil(cx + rBase * 1.3));
  const y0 = Math.max(0, Math.floor(cy - rBase * 1.3 * squashY));
  const y1 = Math.min(H - 1, Math.ceil(cy + rBase * 1.3 * squashY));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rBase, dy = (y - cy) / (rBase * squashY);
      const ang = Math.atan2(dy, dx);
      const rr = 1 + wob * Math.sin(ang * f1 + ph) + wob * 0.6 * Math.sin(ang * f2 + ph * 2.3);
      const d = Math.sqrt(dx * dx + dy * dy) / rr;
      if (d > 1) continue;
      const t = Math.max(0, Math.min(1, (y - (cy - rBase * squashY)) / (2 * rBase * squashY)));
      const a = alpha * (d > 0.97 ? Math.max(0, (1 - d) / 0.03) : 1);
      setPx(x, y, cTop[0] + (cBot[0] - cTop[0]) * t, cTop[1] + (cBot[1] - cTop[1]) * t, cTop[2] + (cBot[2] - cTop[2]) * t, a);
    }
  }
}
// thick soft line (segment distance)
function stroke(x0: number, y0: number, x1: number, y1: number, w: number, c: C, alpha: number): void {
  const dx = x1 - x0, dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1;
  const bx0 = Math.max(0, Math.floor(Math.min(x0, x1) - w));
  const bx1 = Math.min(W - 1, Math.ceil(Math.max(x0, x1) + w));
  const by0 = Math.max(0, Math.floor(Math.min(y0, y1) - w));
  const by1 = Math.min(H - 1, Math.ceil(Math.max(y0, y1) + w));
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      let t = ((x - x0) * dx + (y - y0) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      const px2 = x0 + t * dx, py2 = y0 + t * dy;
      const d = Math.hypot(x - px2, y - py2);
      if (d > w) continue;
      const a = alpha * (d > w - 1.5 ? Math.max(0, (w - d) / 1.5) : 1);
      setPx(x, y, c[0], c[1], c[2], a);
    }
  }
}
// arc segment drawn as a thick curve (angles in radians)
function arc(cx: number, cy: number, r: number, a0: number, a1: number, w: number, c: C, alpha: number): void {
  const steps = Math.max(8, Math.floor(Math.abs(a1 - a0) * r / 3));
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (a1 - a0) * (i / steps);
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    ellipse(x, y, w, w, c, alpha, 1);
  }
}
// scanline-filled polygon (even-odd), with a soft outline pass
function poly(points: [number, number][], c: C, alpha: number): void {
  let minY = Infinity, maxY = -Infinity;
  for (const [, y] of points) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(H - 1, Math.ceil(maxY)); y++) {
    const xs: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const [x0, y0] = points[i];
      const [x1, y1] = points[(i + 1) % points.length];
      if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
        xs.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.max(0, Math.ceil(xs[k])); x <= Math.min(W - 1, xs[k + 1]); x++) {
        setPx(x, y, c[0], c[1], c[2], alpha);
      }
    }
  }
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    stroke(x0, y0, x1, y1, 1.5, c, alpha * 0.6);
  }
}
// rotated rounded-rect via SDF
function rrect(cx: number, cy: number, hw: number, hh: number, rot: number, rad: number,
  c: C, alpha: number): void {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const R = Math.hypot(hw, hh) + 4;
  const x0 = Math.max(0, Math.floor(cx - R));
  const x1 = Math.min(W - 1, Math.ceil(cx + R));
  const y0 = Math.max(0, Math.floor(cy - R));
  const y1 = Math.min(H - 1, Math.ceil(cy + R));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const lx = (x - cx) * cos + (y - cy) * sin;
      const ly = -(x - cx) * sin + (y - cy) * cos;
      const qx = Math.abs(lx) - (hw - rad), qy = Math.abs(ly) - (hh - rad);
      const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad;
      if (d > 1.5) continue;
      const a = alpha * (d > 0 ? Math.max(0, (1.5 - d) / 1.5) : 1);
      setPx(x, y, c[0], c[1], c[2], a);
    }
  }
}

// ---------- palette ----------
const FUR: C = [233, 184, 114];
const FUR_DARK: C = [206, 142, 64];
const FUR_DEEP: C = [186, 122, 52];
const CREAM: C = [251, 228, 186];
const MUZZLE: C = [250, 231, 198];
const NOSE: C = [48, 32, 26];
const TONGUE: C = [244, 130, 145];
const TONGUE_DARK: C = [214, 90, 105];
const BANDANA: C = [214, 69, 65];
const BANDANA_DARK: C = [178, 48, 48];
const EYE: C = [52, 34, 24];
const IRIS: C = [122, 74, 40];
const BLUSH: C = [244, 160, 150];
const BG_C: C = [255, 246, 227];
const BG_E: C = [246, 222, 172];

// ---------- 1. background: warm cream glow + soft dots ----------
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const dx = (x - 512) / 512, dy = (y - 512) / 512;
    const d = Math.min(1, Math.sqrt(dx * dx + dy * dy));
    const i = (y * W + x) * 3;
    px[i] = BG_C[0] + (BG_E[0] - BG_C[0]) * d;
    px[i + 1] = BG_C[1] + (BG_E[1] - BG_C[1]) * d;
    px[i + 2] = BG_C[2] + (BG_E[2] - BG_C[2]) * d;
  }
}
radialDisc(330, 230, 420, [255, 252, 238], [255, 252, 238], 0.35);
// faint pastel paw prints in the corners (decoration only)
function pawPrint(cx: number, cy: number, s: number, alpha: number): void {
  ellipse(cx, cy, 16 * s, 13 * s, [226, 178, 120], alpha);
  ellipse(cx - 20 * s, cy - 16 * s, 7 * s, 9 * s, [226, 178, 120], alpha);
  ellipse(cx - 7 * s, cy - 22 * s, 7 * s, 9 * s, [226, 178, 120], alpha);
  ellipse(cx + 7 * s, cy - 22 * s, 7 * s, 9 * s, [226, 178, 120], alpha);
  ellipse(cx + 20 * s, cy - 16 * s, 7 * s, 9 * s, [226, 178, 120], alpha);
}
pawPrint(120, 130, 1.0, 0.16);
pawPrint(910, 150, 0.9, 0.14);
pawPrint(95, 880, 0.85, 0.13);
pawPrint(920, 890, 1.0, 0.15);

// ground shadow
ellipse(512, 960, 330, 52, [120, 80, 40], 0.16);

// ---------- 2. body: sitting puppy, chest + front paws ----------
blob(512, 880, 300, 0.05, 3, 5, 0.7, FUR, FUR_DARK, 1, 0.85);
// chest patch
ellipse(512, 850, 185, 165, CREAM, 1);
// front paws at the bottom edge
ellipse(398, 962, 92, 62, CREAM, 1);
ellipse(626, 962, 92, 62, CREAM, 1);
ellipse(398, 952, 92, 52, FUR, 0.25);
ellipse(626, 952, 92, 52, FUR, 0.25);
// toe lines on the paws
stroke(372, 930, 372, 968, 2.5, FUR_DARK, 0.55);
stroke(398, 928, 398, 972, 2.5, FUR_DARK, 0.55);
stroke(424, 930, 424, 968, 2.5, FUR_DARK, 0.55);
stroke(600, 930, 600, 968, 2.5, FUR_DARK, 0.55);
stroke(626, 928, 626, 972, 2.5, FUR_DARK, 0.55);
stroke(652, 930, 652, 968, 2.5, FUR_DARK, 0.55);

// ---------- 3. bandana: red, tied at the side ----------
// band across the neck
poly([[330, 690], [694, 690], [640, 790], [512, 830], [384, 790]], BANDANA, 1);
// knot + flaps on the right side
ellipse(668, 742, 26, 20, BANDANA_DARK, 1);
poly([[672, 756], [716, 812], [690, 826], [656, 772]], BANDANA_DARK, 1);
poly([[684, 730], [742, 742], [726, 772], [676, 756]], BANDANA, 1);
// white polka dots on the bandana
const dots: [number, number][] = [[400, 716], [470, 736], [540, 748], [606, 728], [360, 742], [640, 762], [512, 788], [450, 776], [580, 782]];
for (const [dx, dy] of dots) ellipse(dx, dy, 9, 9, [255, 245, 235], 0.9);

// ---------- 4. head: big round golden head ----------
// floppy ears first (behind the head)
rellipse(296, 470, 92, 185, 0.38, FUR_DEEP, 1);
rellipse(728, 470, 92, 185, -0.38, FUR_DEEP, 1);
rellipse(300, 500, 58, 130, 0.38, [214, 150, 105], 1);
rellipse(724, 500, 58, 130, -0.38, [214, 150, 105], 1);
// head blob with soft vertical shade
blob(512, 470, 262, 0.04, 3, 5, 1.2, FUR, FUR_DARK, 1, 0.94);
// forehead tuft: three little swirls
ellipse(470, 238, 42, 26, FUR, 1);
ellipse(512, 224, 46, 28, FUR, 1);
ellipse(554, 238, 42, 26, FUR, 1);
ellipse(512, 252, 40, 20, FUR_DARK, 0.35);

// ---------- 5. muzzle, nose, mouth, tongue ----------
// cream muzzle
ellipse(512, 566, 152, 96, MUZZLE, 1);
// nose: big shiny black nose
blob(512, 516, 62, 0.08, 2, 3, 0.4, [58, 40, 32], NOSE, 1, 0.72);
ellipse(488, 496, 20, 12, [255, 255, 255], 0.9);
ellipse(530, 506, 9, 6, [255, 255, 255], 0.55);
// philtrum + smile
stroke(512, 556, 512, 592, 3, NOSE, 0.85);
arc(470, 556, 46, 0.15, Math.PI - 0.9, 4, NOSE, 0.85);
arc(554, 556, 46, 0.9, Math.PI - 0.15, 4, NOSE, 0.85);
// tongue sticking out, tucked up under the smile so it reads as coming
// out of the mouth, tilted to the puppy's left
rellipse(560, 636, 44, 58, -0.22, TONGUE, 1);
stroke(548, 600, 576, 678, 3, TONGUE_DARK, 0.7);
// freckles on the muzzle
const freckles: [number, number][] = [[428, 560], [452, 588], [596, 560], [572, 588], [440, 600], [584, 600]];
for (const [fx, fy] of freckles) ellipse(fx, fy, 3.5, 3.5, FUR_DARK, 0.5);
// whiskers
stroke(400, 556, 330, 536, 1.8, [255, 250, 240], 0.7);
stroke(400, 576, 326, 580, 1.8, [255, 250, 240], 0.7);
stroke(400, 594, 332, 620, 1.8, [255, 250, 240], 0.7);
stroke(624, 556, 694, 536, 1.8, [255, 250, 240], 0.7);
stroke(624, 576, 698, 580, 1.8, [255, 250, 240], 0.7);
stroke(624, 594, 692, 620, 1.8, [255, 250, 240], 0.7);

// ---------- 6. eyes: HUGE glossy eyes ----------
// eyebrows (raised, hopeful)
arc(398, 372, 62, Math.PI * 1.15, Math.PI * 1.85, 7, FUR_DARK, 0.9);
arc(626, 372, 62, Math.PI * 1.15, Math.PI * 1.85, 7, FUR_DARK, 0.9);
function eye(cx: number, cy: number): void {
  ellipse(cx, cy, 64, 70, [255, 250, 240], 1); // bright sclera sliver
  ellipse(cx, cy, 58, 64, IRIS, 1); // iris
  ellipse(cx, cy, 36, 40, EYE, 1); // pupil
  ellipse(cx - 20, cy - 22, 19, 22, [255, 255, 255], 0.95); // big catchlight
  ellipse(cx + 16, cy + 18, 9, 10, [255, 255, 255], 0.8); // small catchlight
  // gentle upper lid: only a thin fur sliver over the very top of the eye,
  // so the eyes stay big and round (not sleepy)
  ellipse(cx, cy - 66, 60, 20, FUR, 1);
  ellipse(cx, cy - 70, 60, 18, FUR_DARK, 0.2);
}
eye(398, 442);
eye(626, 442);
// eyelashes fanning from the outer corners
stroke(340, 396, 312, 372, 3, NOSE, 0.85);
stroke(344, 414, 312, 404, 3, NOSE, 0.85);
stroke(684, 396, 712, 372, 3, NOSE, 0.85);
stroke(680, 414, 712, 404, 3, NOSE, 0.85);

// ---------- 7. blush + a little butterfly ----------
// rosy cheeks
ellipse(330, 556, 44, 26, BLUSH, 0.5);
ellipse(694, 556, 44, 26, BLUSH, 0.5);
// tiny yellow butterfly above the left ear: two big upper wings,
// two small lower wings, dark body, curled antennae
rellipse(228, 198, 30, 18, -0.45, [250, 205, 80], 0.95);
rellipse(272, 198, 30, 18, 0.45, [250, 205, 80], 0.95);
rellipse(232, 228, 16, 12, -0.7, [244, 180, 60], 0.95);
rellipse(268, 228, 16, 12, 0.7, [244, 180, 60], 0.95);
ellipse(250, 212, 5, 14, [70, 50, 30], 0.95);
stroke(246, 200, 236, 184, 1.5, [70, 50, 30], 0.9);
stroke(254, 200, 264, 184, 1.5, [70, 50, 30], 0.9);

// ---------- 8. warm light + vignette + grain ----------
// grain is 2x2-block value noise at low amplitude: per-pixel noise would
// blow the PNG past the 1 MiB gate.
function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (((h ^ (h >>> 16)) >>> 0) / 4294967296) * 2 - 1;
}
radialDisc(330, 200, 950, [255, 220, 160], [255, 220, 160], 0.07);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const dx = (x - 512) / 512, dy = (y - 512) / 512;
    const d = Math.sqrt(dx * dx + dy * dy);
    const vig = d > 0.55 ? 1 - (d - 0.55) * 0.42 : 1;
    const n = hash2(x >> 1, y >> 1) * 4;
    const i = (y * W + x) * 3;
    px[i] = Math.max(0, Math.min(255, px[i] * vig + n));
    px[i + 1] = Math.max(0, Math.min(255, px[i + 1] * vig + n));
    px[i + 2] = Math.max(0, Math.min(255, px[i + 2] * vig + n));
  }
}

// ---------- PNG encoder (per-row filter choice, zlib) ----------
function crc32(buf: Buffer): number {
  let c: number;
  const table: number[] = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}
function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}
function encodePNG(): Buffer {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  const prev = new Uint8Array(W * 3);
  const cur = new Uint8Array(W * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W * 3; x++) cur[x] = Math.max(0, Math.min(255, Math.round(px[(y * W + Math.floor(x / 3)) * 3 + (x % 3)])));
    let bestF = 0, bestScore = Infinity, bestRow: Buffer | null = null;
    for (const f of [0, 1, 2, 4]) {
      const row = Buffer.alloc(W * 3);
      let score = 0;
      for (let x = 0; x < W * 3; x++) {
        let v = cur[x];
        const a = x >= 3 ? cur[x - 3] : 0;
        const b = prev[x];
        const c = x >= 3 ? prev[x - 3] : 0;
        if (f === 1) v = (v - a) & 0xff;
        else if (f === 2) v = (v - b) & 0xff;
        else if (f === 4) v = (v - paeth(a, b, c)) & 0xff;
        row[x] = v;
        const s = v > 127 ? 256 - v : v;
        score += s;
      }
      if (score < bestScore) { bestScore = score; bestF = f; bestRow = row; }
    }
    raw[y * (W * 3 + 1)] = bestF;
    (bestRow as Buffer).copy(raw, y * (W * 3 + 1) + 1);
    prev.set(cur);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

// ---------- write + gate self-check ----------
const outDir = process.env.MAKEFUN_OUTPUT_DIR;
if (!outDir) throw new Error("MAKEFUN_OUTPUT_DIR is not set");
fs.mkdirSync(outDir, { recursive: true });
const png = encodePNG();
const outPath = path.join(outDir, "entry.png");
fs.writeFileSync(outPath, png);
const st = fs.statSync(outPath);
if (st.size > 1048576) throw new Error(`entry.png ${st.size} bytes exceeds 1 MiB`);
if (png.readUInt32BE(16) !== 1024 || png.readUInt32BE(20) !== 1024) throw new Error("entry.png is not 1024x1024");
console.log(`wrote ${outPath} (${st.size} bytes, 1024x1024)`);

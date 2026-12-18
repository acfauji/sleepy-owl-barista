// Brewed to Perfection - a sleepy owl barista pours its first latte heart.
//
// This program paints one 1024x1024 picture with nothing but plain arithmetic:
// a tiny software rasteriser draws flat colour shapes onto a 2x supersampled
// canvas, the canvas is averaged down for smooth edges, and the result is
// encoded as a PNG by hand (zlib for the pixel stream, a small CRC32 for the
// chunks). No image library, no fonts, no external files: everything is
// drawn here, procedurally, from circles, ellipses, polygons and capsules.

import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

// ---------------------------------------------------------------- canvas ----

const W = 1024;            // the picture the judge sees
const H = 1024;
const S = 2;               // supersampling factor (edges are averaged down)
const RW = W * S;          // working canvas
const RH = H * S;
const TAU = Math.PI * 2;
const buf = new Uint8ClampedArray(RW * RH * 4);

type Col = readonly [number, number, number] | readonly [number, number, number, number];

function alphaOf(c: Col, alpha: number): Col {
  const own = c.length > 3 ? (c[3] as number) : 255;
  const a = (own * alpha) / 255;
  return [c[0], c[1], c[2], a];
}

function paintSpan(y: number, xa: number, xb: number, c: Col): void {
  const a = Math.max(0, Math.ceil(xa - 0.5));
  const b = Math.min(RW - 1, Math.ceil(xb - 0.5) - 1);
  if (b < a) return;
  const base = y * RW;
  const alpha = c.length > 3 ? (c[3] as number) : 255;
  if (alpha >= 255) {
    const r = c[0], g = c[1], bl = c[2];
    for (let x = a; x <= b; x++) {
      const i = (base + x) * 4;
      buf[i] = r; buf[i + 1] = g; buf[i + 2] = bl; buf[i + 3] = 255;
    }
    return;
  }
  const t = alpha / 255, u = 1 - t;
  const r = c[0] * t, g = c[1] * t, bl = c[2] * t;
  for (let x = a; x <= b; x++) {
    const i = (base + x) * 4;
    buf[i] = buf[i] * u + r;
    buf[i + 1] = buf[i + 1] * u + g;
    buf[i + 2] = buf[i + 2] * u + bl;
    buf[i + 3] = 255;
  }
}

// A filled axis-aligned ellipse, painted row by row in closed form. With a
// rotation or an angle window it falls back to a per-pixel inside test.
function ellipse(
  cx: number, cy: number, rx: number, ry: number, c: Col,
  rot = 0, t0 = 0, t1 = TAU, alpha = 255,
): void {
  const X = cx * S, Y = cy * S, RX = rx * S, RY = ry * S;
  const col = alphaOf(c, alpha);
  const span = Math.max(RX, RY);
  const x0 = Math.max(0, Math.floor(X - span)), x1 = Math.min(RW - 1, Math.ceil(X + span));
  const y0 = Math.max(0, Math.floor(Y - span)), y1 = Math.min(RH - 1, Math.ceil(Y + span));
  if (rot === 0 && t0 <= 0 && t1 >= TAU) {
    const rx2 = RX * RX, ry2 = RY * RY;
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - Y;
      const q = 1 - (dy * dy) / ry2;
      if (q < 0) continue;
      const half = RX * Math.sqrt(q);
      paintSpan(y, X - half, X + half, col);
    }
    return;
  }
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const rx2 = RX * RX, ry2 = RY * RY;
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - Y;
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - X;
      const lx = dx * cs + dy * sn, ly = -dx * sn + dy * cs;
      if ((lx * lx) / rx2 + (ly * ly) / ry2 > 1) continue;
      if (t0 > 0 || t1 < TAU) {
        let a = Math.atan2(ly / RY, lx / RX);
        if (a < 0) a += TAU;
        if (a < t0 || a > t1) continue;
      }
      paintSpan(y, x, x + 1, col);
    }
  }
}

// An ellipse outline of a given width, optionally an arc.
function ring(
  cx: number, cy: number, rx: number, ry: number, w: number, c: Col,
  rot = 0, t0 = 0, t1 = TAU, alpha = 255,
): void {
  const X = cx * S, Y = cy * S, RX = rx * S, RY = ry * S;
  const half = (w * S) / 2;
  const col = alphaOf(c, alpha);
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const ox = RX + half, oy = RY + half;
  const ix = Math.max(0.01, RX - half), iy = Math.max(0.01, RY - half);
  const span = Math.max(ox, oy);
  const x0 = Math.max(0, Math.floor(X - span)), x1 = Math.min(RW - 1, Math.ceil(X + span));
  const y0 = Math.max(0, Math.floor(Y - span)), y1 = Math.min(RH - 1, Math.ceil(Y + span));
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - Y;
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - X;
      const lx = dx * cs + dy * sn, ly = -dx * sn + dy * cs;
      const out = (lx * lx) / (ox * ox) + (ly * ly) / (oy * oy);
      if (out > 1) continue;
      const inn = (lx * lx) / (ix * ix) + (ly * ly) / (iy * iy);
      if (inn < 1) continue;
      if (t0 > 0 || t1 < TAU) {
        let a = Math.atan2(ly, lx);
        if (a < 0) a += TAU;
        if (a < t0 || a > t1) continue;
      }
      paintSpan(y, x, x + 1, col);
    }
  }
}

// A filled polygon (even-odd), scanned row by row.
function poly(pts: readonly (readonly number[])[], c: Col, alpha = 255): void {
  const n = pts.length;
  if (n < 3) return;
  const col = alphaOf(c, alpha);
  let ymin = Infinity, ymax = -Infinity;
  for (const p of pts) {
    if (p[1] < ymin) ymin = p[1];
    if (p[1] > ymax) ymax = p[1];
  }
  const y0 = Math.max(0, Math.floor(ymin * S)), y1 = Math.min(RH - 1, Math.ceil(ymax * S));
  const xs: number[] = [];
  for (let y = y0; y <= y1; y++) {
    const yc = y + 0.5;
    xs.length = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const ay = a[1] * S, by = b[1] * S;
      if ((ay <= yc && by > yc) || (by <= yc && ay > yc)) {
        xs.push(a[0] * S + ((yc - ay) * (b[0] - a[0] * 1) * S) / (by - ay));
      }
    }
    xs.sort((u, v) => u - v);
    for (let k = 0; k + 1 < xs.length; k += 2) paintSpan(y, xs[k], xs[k + 1], col);
  }
}

// A thick round-capped segment.
function capsule(x0: number, y0: number, x1: number, y1: number, r: number, c: Col, alpha = 255): void {
  const A = x0 * S, B = y0 * S, C = x1 * S, D = y1 * S, R = r * S;
  const col = alphaOf(c, alpha);
  const vx = C - A, vy = D - B;
  const len2 = vx * vx + vy * vy || 1;
  const bx0 = Math.max(0, Math.floor(Math.min(A, C) - R)), bx1 = Math.min(RW - 1, Math.ceil(Math.max(A, C) + R));
  const by0 = Math.max(0, Math.floor(Math.min(B, D) - R)), by1 = Math.min(RH - 1, Math.ceil(Math.max(B, D) + R));
  for (let y = by0; y <= by1; y++) {
    const py = y + 0.5;
    for (let x = bx0; x <= bx1; x++) {
      const px = x + 0.5;
      let t = ((px - A) * vx + (py - B) * vy) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = px - (A + vx * t), dy = py - (B + vy * t);
      if (dx * dx + dy * dy <= R * R) paintSpan(y, x, x + 1, col);
    }
  }
}

// A chain of capsules through a polyline.
function stroke(pts: readonly (readonly number[])[], w: number, c: Col, alpha = 255): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    capsule(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w / 2, c, alpha);
  }
}

// A rounded rectangle.
function roundRect(x: number, y: number, w: number, h: number, r: number, c: Col, alpha = 255): void {
  const rr = Math.min(r, w / 2, h / 2);
  poly([
    [x + rr, y], [x + w - rr, y], [x + w, y + rr], [x + w, y + h - rr],
    [x + w - rr, y + h], [x + rr, y + h], [x, y + h - rr], [x, y + rr],
  ], c, alpha);
  ellipse(x + rr, y + rr, rr, rr, c, 0, 0, TAU, alpha);
  ellipse(x + w - rr, y + rr, rr, rr, c, 0, 0, TAU, alpha);
  ellipse(x + rr, y + h - rr, rr, rr, c, 0, 0, TAU, alpha);
  ellipse(x + w - rr, y + h - rr, rr, rr, c, 0, 0, TAU, alpha);
}

// A vertical gradient inside a band: x0..x1 across, y0..y1 down.
function grad(
  y0: number, y1: number, c0: readonly number[], c1: readonly number[],
  x0 = 0, x1 = W,
): void {
  for (let y = Math.max(0, y0 * S); y < Math.min(RH, y1 * S); y++) {
    const t = (y - y0 * S) / ((y1 - y0) * S);
    const r = c0[0] + (c1[0] - c0[0]) * t;
    const g = c0[1] + (c1[1] - c0[1]) * t;
    const b = c0[2] + (c1[2] - c0[2]) * t;
    paintSpan(y, x0 * S, x1 * S, [r, g, b]);
  }
}

// --------------------------------------------------------------- encoding ---

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function encodePng(pixels: Uint8Array, width: number, height: number): Uint8Array {
  const stride = width * 3;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    raw.set(pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 2;   // truecolour
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', new Uint8Array(deflateSync(raw, { level: 9 }))),
    chunk('IEND', new Uint8Array(0)),
  ];
  let total = 0;
  for (const p of parts) total += p.length;
  const png = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { png.set(p, at); at += p.length; }
  return png;
}

// ------------------------------------------------------------------ scene ---

const INK = [74, 46, 34] as const;         // the one outline colour
const CREAM = [251, 240, 220] as const;
const OWL = [138, 100, 70] as const;       // warm brown feathers
const OWL_DARK = [112, 78, 53] as const;
const OWL_LIGHT = [232, 208, 174] as const; // belly and face
const APRON = [240, 183, 160] as const;
const APRON_TRIM = [252, 232, 216] as const;
const WOOD = [176, 121, 80] as const;
const WOOD_TOP = [214, 160, 116] as const;
const MUG = [246, 238, 226] as const;
const MUG_SHADE = [214, 197, 174] as const;
const COFFEE = [107, 66, 38] as const;
const FOAM = [252, 245, 231] as const;
const CARAMEL = [186, 126, 74] as const;
const MILK = [255, 252, 244] as const;

function background(): void {
  grad(0, 1024, [252, 238, 217], [238, 213, 182]);
  // a warm glow behind the owl so it reads against the wall
  ellipse(430, 470, 300, 320, [255, 236, 205], 0, 0, TAU, 45);
  // a soft warm window with a dawn sky
  roundRect(64, 72, 372, 360, 28, [226, 196, 156]);
  roundRect(80, 88, 340, 328, 18, [206, 228, 240]);
  grad(88, 416, [225, 238, 246], [252, 233, 199], 80, 420);
  ellipse(160, 200, 70, 26, [255, 255, 255], 0, 0, TAU, 140);
  ellipse(230, 180, 52, 22, [255, 255, 255], 0, 0, TAU, 120);
  ellipse(300, 150, 44, 44, [255, 226, 150], 0, 0, TAU, 235);
  // window bars
  roundRect(243, 88, 14, 328, 5, [243, 231, 210]);
  roundRect(80, 243, 340, 14, 5, [243, 231, 210]);
  // sunrise rays spilling toward the counter
  poly([[100, 430], [330, 430], [660, 1024], [400, 1024]], [255, 244, 208], 34);
  poly([[300, 430], [420, 430], [820, 1024], [640, 1024]], [255, 246, 214], 22);
  // a shelf with the morning's jars
  roundRect(636, 258, 344, 16, 6, [206, 154, 102]);
  roundRect(636, 258, 344, 5, 3, [226, 180, 132]);
  poly([[660, 274], [684, 274], [678, 300], [666, 300]], [188, 138, 90]);
  poly([[950, 274], [974, 274], [968, 300], [956, 300]], [188, 138, 90]);
  roundRect(682, 196, 62, 62, 8, [210, 226, 206]);       // a jar of tea
  roundRect(676, 188, 74, 14, 5, [168, 132, 96]);
  roundRect(700, 210, 8, 34, 3, [168, 190, 168]);
  roundRect(770, 210, 58, 48, 6, [236, 214, 190]);       // a stacked cup
  ring(828, 234, 16, 14, 8, [236, 214, 190], 0, -Math.PI / 2, Math.PI / 2);
  roundRect(864, 206, 66, 52, 8, [222, 196, 170]);       // a little plant pot
  ellipse(897, 196, 26, 30, [150, 176, 122]);
  ellipse(882, 182, 16, 22, [164, 190, 134]);
  ellipse(912, 180, 14, 20, [142, 168, 114]);
}

function counter(): void {
  poly([[0, 768], [1024, 768], [1024, 1024], [0, 1024]], WOOD);
  poly([[0, 742], [1024, 742], [1024, 782], [0, 782]], WOOD_TOP);
  poly([[0, 776], [1024, 776], [1024, 786], [0, 786]], [150, 100, 66]);
  for (let x = 120; x < 1024; x += 240) {
    poly([[x, 786], [x + 6, 786], [x + 6, 1024], [x, 1024]], [158, 106, 70], 120);
  }
  // a plate with a croissant, and a scatter of beans
  ellipse(168, 812, 116, 30, [232, 214, 190], 0, 0, TAU, 200);
  ellipse(168, 808, 100, 22, [244, 231, 212], 0, 0, TAU, 220);
  ellipse(150, 796, 48, 22, [214, 150, 84], -0.2);
  ellipse(186, 792, 46, 22, [224, 163, 96], 0.15);
  ellipse(168, 800, 30, 16, [236, 180, 116], 0);
  for (let i = 0; i < 5; i++) {
    const bx = 840 + (i % 3) * 34, by = 830 + Math.floor(i / 3) * 26;
    ellipse(bx + 3, by + 5, 12, 5, [120, 78, 52], 0.4 + i * 0.3, 0, TAU, 60);
    ellipse(bx, by, 12, 8, [96, 58, 38], 0.4 + i * 0.3);
    stroke([[bx - 4, by - 5], [bx + 4, by + 5]], 1.6, [60, 34, 24], 200);
  }
}

// The owl: a round sleepy body, one eye open, one squeezed shut.
function owl(): void {
  const cx = 402, cy = 470;
  // body, reaching down behind the counter
  ellipse(cx, cy + 20, 208, 236, OWL);
  ellipse(cx, 700, 186, 96, OWL);
  // outline: a soft rim so the silhouette reads (under everything drawn later)
  ring(cx, cy + 20, 208, 236, 6, INK, 0, 0, TAU, 140);
  // ear tufts: horned-owl style, angled outward and blended into the skull
  poly([[262, 330], [286, 226], [344, 316]], OWL);
  poly([[542, 330], [518, 224], [460, 316]], OWL);
  ellipse(318, 318, 34, 24, OWL, -0.6);
  ellipse(486, 318, 34, 24, OWL, 0.6);
  stroke([[276, 300], [286, 250], [312, 306]], 3, OWL_DARK, 80);
  stroke([[528, 300], [518, 248], [492, 306]], 3, OWL_DARK, 80);
  // belly
  ellipse(cx, cy + 96, 146, 150, OWL_LIGHT);
  // the facial disc: two overlapping pale circles make the owl's heart face
  ellipse(352, 384, 104, 108, OWL_LIGHT, 0, 0, TAU, 240);
  ellipse(470, 388, 100, 104, OWL_LIGHT, 0, 0, TAU, 240);
  ring(352, 384, 104, 108, 6, OWL_DARK, 0, Math.PI * 0.55, Math.PI * 1.45, 70);
  ring(470, 388, 100, 104, 6, OWL_DARK, 0, Math.PI * 1.55, Math.PI * 2.45, 70);
  // a few ruffled feathers sticking out of the silhouette
  const ruffles: readonly (readonly number[])[][] = [
    [[236, 330], [214, 300], [246, 306]],
    [[570, 320], [596, 292], [572, 342]],
    [[226, 620], [204, 646], [240, 642]],
  ];
  for (const t of ruffles) { poly(t, OWL); stroke([t[0], t[1]], 2, OWL_DARK, 120); }
  // forehead feather mark, one soft chevron between the eyes
  stroke([[392, 322], [412, 344], [432, 322]], 3, OWL_DARK, 95);
  // open eye (left): a big round eye with a highlight
  ellipse(352, 386, 58, 62, [253, 248, 238]);
  ellipse(360, 394, 32, 34, [64, 42, 32]);
  ellipse(348, 376, 12, 12, [255, 255, 255]);
  ellipse(370, 406, 6, 6, [255, 255, 255], 0, 0, TAU, 200);
  ring(352, 386, 58, 62, 5, INK, 0, 0, TAU, 200);
  // sleepy eye (right): half shut under a heavy lid
  ellipse(470, 396, 48, 36, [253, 248, 238]);
  ellipse(474, 414, 19, 13, [64, 42, 32]);
  ellipse(466, 412, 6, 6, [255, 255, 255]);
  ellipse(470, 376, 54, 30, OWL_LIGHT);
  stroke([[422, 390], [470, 380], [518, 388]], 8, INK);
  ring(470, 396, 48, 36, 4, INK, 0, 0, Math.PI, 150);
  // a tiny lash at the outer corner
  stroke([[514, 396], [528, 404]], 3, INK, 180);
  // blush
  ellipse(304, 458, 30, 17, [232, 146, 134], 0, 0, TAU, 150);
  ellipse(532, 460, 28, 16, [232, 146, 134], 0, 0, TAU, 150);
  // beak: a small hooked triangle
  poly([[406, 424], [446, 424], [426, 446], [420, 462], [432, 462], [429, 438]], [235, 166, 92]);
  poly([[426, 446], [420, 462], [432, 462], [429, 438]], [206, 132, 68], 170);
  // a small, pleased smile just under the beak
  stroke([[410, 470], [426, 476], [442, 468]], 3, [150, 96, 66], 200);
  // apron: bib, skirt, pocket, waist tie with a bow
  poly([[352, 474], [452, 474], [444, 560], [360, 560]], APRON_TRIM);
  poly([[330, 556], [474, 556], [500, 766], [304, 766]], APRON);
  poly([[330, 586], [474, 586], [478, 602], [326, 602]], APRON_TRIM, 220);
  roundRect(366, 620, 104, 66, 10, APRON_TRIM, 230);
  ring(418, 652, 16, 12, 4, [222, 150, 128], 0, 0, TAU, 220);
  // bow at the left hip
  poly([[326, 592], [298, 578], [302, 598], [296, 616], [326, 602]], APRON_TRIM);
  ellipse(328, 597, 7, 7, [246, 214, 194]);
  // shoulder straps tucked behind the bib, never ending in mid-air
  stroke([[356, 480], [344, 470], [336, 462]], 10, APRON_TRIM);
  stroke([[448, 480], [460, 470], [468, 462]], 10, APRON_TRIM);
  // left wing, folded against the body
  poly([[306, 468], [266, 516], [250, 586], [284, 644], [318, 604], [330, 520]], OWL);
  stroke([[288, 536], [274, 598], [296, 628]], 4, OWL_DARK, 150);
  stroke([[304, 526], [294, 588], [310, 614]], 4, OWL_DARK, 120);
  // right wing: a shoulder at the body's edge (the hand is drawn with the jug)
  ellipse(560, 522, 58, 42, OWL, 0.5);
}

// The mug and the milk jug: the little disaster at the heart of the picture.
function mug(): void {
  const mx = 650, my = 690;
  // contact shadow on the counter
  ellipse(mx + 6, my + 104, 130, 22, [120, 78, 52], 0, 0, TAU, 70);
  // handle, a solid C with a visible hole against the wall
  const hx = mx + 30, hy = my - 14;
  const outer: number[][] = [];
  const inner: number[][] = [];
  for (let i = 0; i <= 20; i++) {
    const a = -1.05 + (2.1 * i) / 20;
    outer.push([hx + 118 * Math.cos(a), hy + 62 * Math.sin(a)]);
    inner.push([hx + 96 * Math.cos(a), hy + 34 * Math.sin(a)]);
  }
  poly([...outer, ...inner.reverse()], MUG);
  stroke(outer, 2.5, MUG_SHADE, 160);
  stroke(inner, 2.5, MUG_SHADE, 160);
  // body: a rounded taper from the rim down to a soft base
  const right: number[][] = [];
  const left: number[][] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const y = my - 36 + 132 * t;
    const dx = 104 - 40 * t * t;
    right.push([mx + dx, y]);
    left.push([mx - dx, y]);
  }
  const bottom: number[][] = [];
  for (let i = 1; i < 12; i++) {
    const a = Math.PI * (i / 12);
    bottom.push([mx + 64 * Math.cos(a), my + 96 + 8 * Math.sin(a)]);
  }
  poly([...right, ...bottom, ...left.reverse()], MUG);
  // soft shading on the right flank and a warm glint on the left
  capsule(mx + 78, my - 18, mx + 48, my + 78, 16, MUG_SHADE, 90);
  ellipse(mx, my + 84, 58, 14, MUG_SHADE, 0, 0, TAU, 90);
  capsule(mx - 66, my - 12, mx - 57, my + 44, 9, [255, 255, 255], 85);
  // the coffee surface, tilted a little toward us
  ellipse(mx, my - 36, 102, 40, MUG);
  ellipse(mx, my - 34, 92, 34, COFFEE);
  ellipse(mx, my - 36, 84, 29, FOAM);
  // the heart: wilting, lopsided, one lobe too big, tilted
  const pts: number[][] = [];
  for (let i = 0; i < 72; i++) {
    const t = (i / 72) * TAU;
    const hx = 16 * Math.pow(Math.sin(t), 3);
    const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    const lobe = 1 + 0.22 * Math.max(0, hy) / 17;   // the upper lobe droops wide
    const squash = 1 - 0.09 * Math.max(0, hx) / 16; // and the right side thins
    pts.push([hx * lobe * squash, hy * lobe]);
  }
  const cs = Math.cos(-0.3), sn = Math.sin(-0.3);
  const hx0 = mx - 16, hy0 = my - 44;
  const scaled = pts.map(([x, y]) => [hx0 + (x * cs - y * sn) * 1.75, hy0 + (x * sn + y * cs) * 1.75]);
  poly(scaled, CARAMEL);
  // a tiny foam tail where the stream has just landed beside it
  ellipse(mx + 52, my - 40, 16, 9, FOAM, 0.3, 0, TAU, 220);
  // a spill down the side
  poly([[mx + 62, my - 30], [mx + 72, my - 26], [mx + 76, my + 18], [mx + 64, my + 16]], FOAM, 200);
}

function pitcher(): void {
  const px = 548, py = 476, ang = 0.55;
  const cs = Math.cos(ang), sn = Math.sin(ang);
  const P = (a: number, b: number): number[] => [px + a * cs - b * sn, py + a * sn + b * cs];
  // the jug, tipped over the mug: its spout at the lower right
  poly([P(-52, -30), P(10, -42), P(34, -6), P(30, 22), P(-4, 44), P(-46, 30)], [248, 242, 230]);
  // shaded flank
  poly([P(6, -38), P(30, -8), P(26, 18), P(-2, 38)], [222, 210, 192], 120);
  // the spout lip
  poly([P(24, -10), P(58, -18), P(44, 12), P(26, 14)], [246, 238, 224]);
  // handle on the upper side
  stroke([P(-40, -26), P(-62, -8), P(-40, 10)], 12, [240, 230, 214]);
  // milk in the lip
  const lip = P(46, -2);
  ellipse(lip[0], lip[1], 6, 4, MILK);
  // a soft shadow under the jug, then the wing wrapping it from below
  ellipse(px - 6, py + 52, 52, 18, [120, 78, 52], 0, 0, TAU, 50);
  poly([P(-30, 40), P(10, 52), P(34, 30), P(20, 2), P(-20, 10)], OWL);
  stroke([P(-10, 40), P(16, 26)], 3, OWL_DARK, 150);
  stroke([P(-22, 22), P(4, 12)], 3, OWL_DARK, 130);
}

function milk(): void {
  // the stream: a wavering ribbon from the spout onto the heart's shoulder
  const pts: number[][] = [
    [590, 498], [598, 520], [608, 545], [620, 570], [634, 595], [648, 616], [660, 632],
  ];
  // a soft shadow under the ribbon so it reads against the pale wall
  stroke(pts.map(([x, y]) => [x + 7, y + 3]), 15, [196, 166, 138], 55);
  stroke(pts, 13, MILK);
  stroke(pts, 7, [255, 255, 255], 220);
  ellipse(590, 500, 9, 7, MILK);
  ellipse(660, 638, 15, 8, MILK);
  ellipse(652, 650, 11, 6, MILK, 0, 0, TAU, 200);
  // a stray droplet
  ellipse(700, 560, 5, 7, MILK, 0.2, 0, TAU, 230);
}

function steam(): void {
  const wisps: readonly number[][] = [
    [706, 628, 720, 606, 704, 584, 718, 562, 706, 540],
    [744, 636, 756, 614, 742, 592, 756, 570, 744, 550],
  ];
  for (const w of wisps) {
    const pts: number[][] = [];
    for (let i = 0; i + 1 < w.length; i += 2) pts.push([w[i], w[i + 1]]);
    stroke(pts, 6, [255, 255, 255], 45);
  }
}

function floatingFeathers(): void {
  // one loose feather drifting off the ruffled wing
  const x = 172, y = 356, rot = 0.9;
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const pt = (a: number, b: number): number[] => [x + a * cs - b * sn, y + a * sn + b * cs];
  poly([pt(0, -24), pt(9, -10), pt(9, 10), pt(0, 22), pt(-9, 10), pt(-9, -10)], OWL_LIGHT);
  stroke([pt(0, 26), pt(0, -26)], 1.6, OWL_DARK, 140);
  for (let i = -2; i <= 2; i++) {
    stroke([pt(0, i * 7), pt(6, i * 7 + 4)], 1.2, OWL_DARK, 90);
    stroke([pt(0, i * 7), pt(-6, i * 7 + 4)], 1.2, OWL_DARK, 90);
  }
}

function scene(): void {
  background();
  owl();
  counter();
  mug();
  pitcher();
  milk();
  steam();
  floatingFeathers();
}

function downsample(): Uint8Array {
  const out = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = ((y * S) * RW + x * S) * 4;
      const j = i + 4;
      const k = i + RW * 4;
      const l = k + 4;
      const o = (y * W + x) * 3;
      out[o] = (buf[i] + buf[j] + buf[k] + buf[l]) >> 2;
      out[o + 1] = (buf[i + 1] + buf[j + 1] + buf[k + 1] + buf[l + 1]) >> 2;
      out[o + 2] = (buf[i + 2] + buf[j + 2] + buf[k + 2] + buf[l + 2]) >> 2;
    }
  }
  return out;
}

function main(): void {
  scene();
  const png = encodePng(downsample(), W, H);
  mkdirSync('/output', { recursive: true });
  writeFileSync('/output/entry.png', png);
}

main();

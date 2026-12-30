import type { Analysis, Pt, Mask } from './analyze';
import type { Settings } from '../settings';

// MediaPipe face mesh landmark groups
const OVAL = [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109];
const EYE_A = [33,7,163,144,145,153,154,155,133,173,157,158,159,160,161,246];
const EYE_B = [263,249,390,373,374,380,381,382,362,398,384,385,386,387,388,466];
const LID_A = [33,7,163,144,145,153,154,155,133];
const LID_B = [263,249,390,373,374,380,381,382,362];
const BROW_A = [70,63,105,66,107,55,65,52,53,46];
const BROW_B = [300,293,334,296,336,285,295,282,283,276];
const LIPS_OUT = [61,146,91,181,84,17,314,405,321,375,291,409,270,269,267,0,37,39,40,185];
const NOSE_BASE = [98,97,2,326,327];
const FOREHEAD = [162,21,54,103,67,109,10,338,297,332,284,251,389,300,293,334,296,336,8,107,66,105,63,70];
const SMILE_A = [129,203,206,216,212], SMILE_B = [358,423,426,436,432];
const LIPS_IN = [78,95,88,178,87,14,317,402,318,324,308,415,310,311,312,13,82,81,80,191];

type Ctx = CanvasRenderingContext2D;
function layer(w: number, h: number): Ctx {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  return ctx;
}
function poly(ctx: Ctx, pts: Pt[], color: string, grow = 0) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  ctx.beginPath();
  pts.forEach((p, i) => i ? ctx.lineTo(p.x * w, p.y * h) : ctx.moveTo(p.x * w, p.y * h));
  ctx.closePath(); ctx.fillStyle = color; ctx.fill();
  if (grow > 0) { ctx.lineJoin = 'round'; ctx.lineWidth = grow * 2; ctx.strokeStyle = color; ctx.stroke(); }
}
function line(ctx: Ctx, pts: Pt[], color: string, width: number) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  ctx.beginPath();
  pts.forEach((p, i) => i ? ctx.lineTo(p.x * w, p.y * h) : ctx.moveTo(p.x * w, p.y * h));
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = width; ctx.strokeStyle = color; ctx.stroke();
}
const pick = (f: Pt[], idx: number[]) => idx.map(i => f[i]);
const dist = (a: Pt, b: Pt, w: number, h: number) => Math.hypot((a.x - b.x) * w, (a.y - b.y) * h);

function drawMask(ctx: Ctx, m: Mask) {
  const t = document.createElement('canvas'); t.width = m.w; t.height = m.h;
  const tc = t.getContext('2d')!; const id = tc.createImageData(m.w, m.h);
  for (let i = 0; i < m.data.length; i++) { const v = Math.max(0, Math.min(255, m.data[i] * 255)); id.data[i*4] = id.data[i*4+1] = id.data[i*4+2] = v; id.data[i*4+3] = 255; }
  tc.putImageData(id, 0, 0);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(t, 0, 0, ctx.canvas.width, ctx.canvas.height);
}

/**
 * Region masks. `data`, RGBA: R skin, G inside of mouth (teeth), B eyes, A under-eye area.
 * `data2`, RGBA: R lips, G forehead, B eye wrinkles (crow's feet), A smile lines.
 * `data3`, RGBA: R eleven lines (between the brows), G nasal wrinkles, B cheeks, A marionette lines.
 * `data4`, RGBA: R around the mouth, G nostrils, B where spectacle lenses sit, A the neck under the chin.
 * Edges are hard here; the renderer feathers them.
 */
export function buildRegionMask(a: Analysis, aspect: number): { data: Uint8Array; data2: Uint8Array; data3: Uint8Array; data4: Uint8Array; w: number; h: number } {
  const long = 1024;
  const w = aspect >= 1 ? long : Math.max(16, Math.round(long * aspect));
  const h = aspect >= 1 ? Math.max(16, Math.round(long / aspect)) : long;
  const skin = layer(w, h), teeth = layer(w, h), eyes = layer(w, h), under = layer(w, h);
  const lips = layer(w, h), brow = layer(w, h), crow = layer(w, h), smile = layer(w, h);
  const eleven = layer(w, h), nasal = layer(w, h), cheek = layer(w, h), mario = layer(w, h), peri = layer(w, h), nost = layer(w, h), lens = layer(w, h), neck = layer(w, h), none = layer(w, h);

  if (a.skin) drawMask(skin, a.skin);
  else for (const f of a.faces) poly(skin, pick(f, OVAL), '#fff');

  for (const f of a.faces) {
    const ew = dist(f[33], f[133], w, h);
    for (const e of [EYE_A, EYE_B]) { poly(skin, pick(f, e), '#000', ew * 0.22); poly(eyes, pick(f, e), '#fff'); }
    for (const b of [BROW_A, BROW_B]) poly(skin, pick(f, b), '#000', ew * 0.16);
    poly(skin, pick(f, LIPS_OUT), '#000', ew * 0.1);
    line(skin, pick(f, NOSE_BASE), '#000', ew * 0.34); // nostrils are not blemishes
    poly(teeth, pick(f, LIPS_IN), '#fff');
    // under-eye band: lower lid shifted down the face
    const dx = f[152].x - f[10].x, dy = f[152].y - f[10].y;
    const len = Math.hypot(dx * w, dy * h) || 1;
    const ux = dx * w / len / w, uy = dy * h / len / h; // one pixel "down the face" in normalised units
    for (const lid of [LID_A, LID_B]) {
      const top = pick(f, lid).map(p => ({ x: p.x + ux * ew * 0.16, y: p.y + uy * ew * 0.16 }));
      const bot = pick(f, lid).map(p => ({ x: p.x + ux * ew * 0.62, y: p.y + uy * ew * 0.62 })).reverse();
      poly(under, [...top, ...bot], '#fff', ew * 0.05);
    }
    // lips without the mouth opening
    poly(lips, pick(f, LIPS_OUT), '#fff'); poly(lips, pick(f, LIPS_IN), '#000');
    // forehead down to between the brows
    poly(brow, pick(f, FOREHEAD), '#fff');
    // crow's feet: beside each outer eye corner
    for (const [outer, inner] of [[33, 133], [263, 362]]) {
      const cx = f[outer].x + (f[outer].x - f[inner].x) * 0.55, cy = f[outer].y + (f[outer].y - f[inner].y) * 0.55;
      crow.fillStyle = '#fff'; crow.beginPath(); crow.ellipse(cx * w, cy * h, ew * 0.62, ew * 0.72, 0, 0, Math.PI * 2); crow.fill();
    }
    // smile lines: from the side of the nose down past the corner of the mouth
    for (const fold of [SMILE_A, SMILE_B]) line(smile, pick(f, fold), '#fff', ew * 0.5);
    const mix = (p: Pt, q: Pt, t: number): Pt => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    const blob = (c: Ctx, p: Pt, rx: number, ry: number) => { c.fillStyle = '#fff'; c.beginPath(); c.ellipse(p.x * w, p.y * h, rx, ry, 0, 0, Math.PI * 2); c.fill(); };
    // eleven lines: the strip between the inner ends of the brows, taken out of the forehead region
    const frown = pick(f, [107, 9, 336, 285, 8, 55]);
    poly(eleven, frown, '#fff', ew * 0.1); poly(brow, frown, '#000', ew * 0.1);
    // nasal wrinkles: either side of the bridge, between it and the inner eye corner
    for (const c of [133, 362]) blob(nasal, mix(f[6], f[c], 0.5), ew * 0.3, ew * 0.42);
    // cheeks: between the outer eye corner and the corner of the mouth
    for (const [eye, mouth] of [[33, 61], [263, 291]]) blob(cheek, mix(f[eye], f[mouth], 0.5), ew * 0.62, ew * 0.7);
    // marionette lines: from each corner of the mouth down towards the chin
    for (const c of [61, 291]) line(mario, [f[c], mix(f[c], f[152], 0.55)], '#fff', ew * 0.42);
    // around the mouth, lips left out
    poly(peri, pick(f, LIPS_OUT), '#fff', ew * 0.4); poly(peri, pick(f, LIPS_OUT), '#000', ew * 0.03);
    line(nost, pick(f, NOSE_BASE), '#fff', ew * 0.3);
    { const c = mix(f[10], f[152], 1.42), fwp = dist(f[234], f[454], w, h); neck.fillStyle = '#fff'; neck.beginPath(); neck.ellipse(c.x * w, c.y * h, fwp * 0.6, dist(f[10], f[152], w, h) * 0.3, Math.atan2((f[454].y - f[234].y) * h, (f[454].x - f[234].x) * w), 0, Math.PI * 2); neck.fill(); }
    for (const [o, i] of [[33, 133], [263, 362]]) blob(lens, mix(f[o], f[i], 0.5), ew * 1.15, ew * 0.9);
  }
  const pack = (layers: Ctx[]) => {
    const out = new Uint8Array(w * h * 4), ch = layers.map(c => c.getImageData(0, 0, w, h).data);
    for (let i = 0; i < w * h; i++) for (let k = 0; k < 4; k++) out[i * 4 + k] = ch[k][i * 4];
    return out;
  };
  return { data: pack([skin, teeth, eyes, under]), data2: pack([lips, brow, crow, smile]), data3: pack([eleven, nasal, cheek, mario]), data4: pack([peri, nost, lens, neck]), w, h };
}

export function maskToBytes(m: Mask): { data: Uint8Array; w: number; h: number } {
  const out = new Uint8Array(m.w * m.h * 4);
  for (let i = 0; i < m.data.length; i++) { const v = Math.max(0, Math.min(255, Math.round(m.data[i] * 255))); out[i*4] = out[i*4+1] = out[i*4+2] = v; out[i*4+3] = 255; }
  return { data: out, w: m.w, h: m.h };
}

export const MAX_WARPS = 64;
export interface Warps { n: number; c: Float32Array; m: Float32Array; }

/**
 * Liquify-style warps from the face sliders. Coordinates are (x * aspect, y) so circles stay round.
 * c = (cx, cy, radius, type) with type 0 = push, 1 = magnify; m = (mx, my, strength, 0).
 */
export function buildWarps(faces: Pt[][], settings: Settings | Settings[], aspect: number): Warps {
  const c = new Float32Array(MAX_WARPS * 4), m = new Float32Array(MAX_WARPS * 4);
  let n = 0;
  const push = (p: number[], r: number, mv: number[]) => {
    if (n >= MAX_WARPS || Math.hypot(mv[0], mv[1]) < 1e-5) return;
    c.set([p[0], p[1], r, 0], n * 4); m.set([mv[0], mv[1], 0, 0], n * 4); n++;
  };
  const zoom = (p: number[], r: number, k: number) => {
    if (n >= MAX_WARPS || Math.abs(k) < 1e-4) return;
    c.set([p[0], p[1], r, 1], n * 4); m.set([0, 0, k, 0], n * 4); n++;
  };
  let s = Array.isArray(settings) ? settings[0] : settings;
  const v = (k: keyof Settings) => (s[k] as number) / 100;
  for (let fi = 0; fi < faces.length; fi++) {
    const f = faces[fi]; if (Array.isArray(settings)) s = settings[Math.min(fi, settings.length - 1)];
    const P = (i: number) => [f[i].x * aspect, f[i].y];
    const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1]];
    const len = (a: number[]) => Math.hypot(a[0], a[1]);
    const norm = (a: number[]) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
    const fw = len(sub(P(454), P(234)));
    if (fw < 1e-4) continue;
    const down = norm(sub(P(152), P(10))), right = norm(sub(P(454), P(234))), mid = P(1);
    // unit vector from a point toward the face's centre line
    const inward = (p: number[]) => { const side = (p[0] - mid[0]) * right[0] + (p[1] - mid[1]) * right[1]; return side > 0 ? [-right[0], -right[1]] : right; };
    const toward = (i: number, r: number, amt: number) => { const p = P(i), d = inward(p); push(p, r * fw, [d[0] * amt * fw, d[1] * amt * fw]); };

    for (const i of [132, 172, 136, 361, 397, 365]) toward(i, 0.30, v('slim') * 0.022);
    for (const i of [150, 176, 379, 400]) toward(i, 0.17, v('jaw') * 0.024);
    for (const i of [123, 352]) toward(i, 0.2, v('cheekbones') * 0.018);
    for (const i of [172, 136, 397, 365]) toward(i, 0.2, v('vShape') * 0.02);
    { const top = P(10), bot = P(152); zoom([(top[0] + bot[0]) / 2, (top[1] + bot[1]) / 2], 0.85 * fw, v('faceSize') * 0.1); }
    push(P(152), 0.26 * fw, [down[0] * v('chin') * 0.045 * fw, down[1] * v('chin') * 0.045 * fw]);
    for (const i of [129, 358]) toward(i, 0.11, v('nose') * 0.018);
    // double chin: the fold under the chin is drawn up towards the jaw
    // the jaw line sits on the rim of the moved area, so it stays where it is and only what hangs below is lifted
    const dc = v('doubleChin') * v('master') * 0.05 * fw;
    for (const side of [-0.2, 0, 0.2]) {
      const c = P(152), o = 0.3 + Math.abs(side) * 0.25;
      push([c[0] + down[0] * o * fw + right[0] * side * fw, c[1] + down[1] * o * fw + right[1] * side * fw], 0.29 * fw, [-down[0] * dc * 0.6, -down[1] * dc * 0.6]);
    }
    if (f.length >= 478) {
      const ew = len(sub(P(33), P(133)));
      zoom(P(468), ew * 0.85, v('eyeSize') * 0.2); zoom(P(473), ew * 0.85, v('eyeSize') * 0.2);
    }
    const mc = [(P(13)[0] + P(14)[0]) / 2, (P(13)[1] + P(14)[1]) / 2];
    zoom(mc, len(sub(P(61), P(291))) * 0.6, v('lips') * 0.16);
    for (const i of [61, 291]) {
      const p = P(i), d = inward(p), k = v('smile') * 0.02 * fw;
      push(p, 0.13 * fw, [(-down[0] * 0.75 - d[0] * 0.45) * k, (-down[1] * 0.75 - d[1] * 0.45) * k]);
    }
  }
  return { n, c, m };
}

/** Typical face width as a fraction of image width; sets how large the retouch blurs are. */
export function faceScale(faces: Pt[][]): number {
  if (!faces.length) return 0;
  const ws = faces.map(f => Math.abs(f[454].x - f[234].x)).sort((a, b) => a - b);
  return ws[Math.floor(ws.length / 2)];
}

/** A face the landmark model missed: its middle (0..1 of the photo) and width as a fraction of the photo's width. */
export interface Extra { x: number; y: number; s: number; }
/** Which person each part of the photo belongs to: the nearest face, measured in face widths. Red channel = person index. */
export function buildFaceMap(faces: Pt[][], aspect: number, extras: Extra[] = []): { data: Uint8Array; w: number; h: number } {
  const long = 256, w = aspect >= 1 ? long : Math.max(8, Math.round(long * aspect)), h = aspect >= 1 ? Math.max(8, Math.round(long / aspect)) : long;
  const data = new Uint8Array(w * h * 4);
  const c = [...faces.map(f => ({ x: (f[234].x + f[454].x + f[10].x + f[152].x) / 4 * aspect, y: (f[234].y + f[454].y + f[10].y + f[152].y) / 4, s: Math.max(1e-3, Math.hypot((f[454].x - f[234].x) * aspect, f[454].y - f[234].y)) })),
    ...extras.map(e => ({ x: e.x * aspect, y: e.y, s: Math.max(1e-3, e.s * aspect) }))].slice(0, 8);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let best = 0, bd = Infinity; const px = (x + 0.5) / w * aspect, py = (y + 0.5) / h;
    for (let i = 0; i < c.length; i++) { const d = Math.hypot(px - c[i].x, py - c[i].y) / c[i].s; if (d < bd) { bd = d; best = i; } }
    data[(y * w + x) * 4] = best; data[(y * w + x) * 4 + 3] = 255;
  }
  return { data, w, h };
}

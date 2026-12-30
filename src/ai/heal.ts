import type { Analysis, Mask, Pt } from './analyze';

/**
 * Face mark removal in three steps:
 *
 * 1. Detection: redness and dark-spot anomalies against the surrounding skin tone, thresholded per
 *    face from that face's own noise level, grown by hysteresis, then filtered by shape so folds,
 *    shadows and creases are left alone.
 * 2. Protection: marks are only ever removed from open, smooth facial skin. Beard, stubble,
 *    hairline, ears, lips, nostrils and the edges that give the nose and face their shape are
 *    mapped first, and anything touching them is left exactly as it was.
 * 3. Fill: the way a retoucher's healing brush works. Colour and lighting are interpolated from the
 *    skin around the mark; pore texture is transplanted from the calmest matching patch of the same
 *    face nearby. Nothing is generated, so the fill can only ever contain this person's real skin.
 *
 * The result is a full-frame "delta" image (healed minus original) so the renderer can add it at
 * any export size.
 */
export interface Heal { data: Uint8Array; w: number; h: number; spots: number; }
export type MarkLevel = 'normal' | 'medium' | 'deep';
/** What to remove: freckles and acne are 0..1 (0 = leave that kind alone); moles and beard are switches. */
export interface MarkOptions { freckles: number; acne: number; moles: boolean; beard: boolean; }

interface Level { ringTol: number; k: number; redMax: number; darkMax: number; darkCeil: number; passes: number; grow: number; areaCap: number; crowd: number; bright: boolean; clean: number; }
const LEVELS: Record<MarkLevel, Level> = {
  // k: sensitivity (lower finds fainter marks); redMax/darkMax: largest mark, as a fraction of face width;
  // crowd: how dense dark dots may be before they count as texture; clean: strength of the residual clean-up pass
  normal: { ringTol: 0.11, k: 2.2, redMax: 0.07, darkMax: 0.035, darkCeil: 0.45, passes: 1, grow: 0.008, areaCap: 0.18, crowd: 0.18, bright: false, clean: 0.2 },
  medium: { ringTol: 0.14, k: 1.5, redMax: 0.11, darkMax: 0.06, darkCeil: 0.52, passes: 2, grow: 0.009, areaCap: 0.3, crowd: 0.26, bright: true, clean: 0.45 },
  deep: { ringTol: 0.18, k: 1.0, redMax: 0.16, darkMax: 0.10, darkCeil: 0.62, passes: 3, grow: 0.011, areaCap: 0.48, crowd: 0.38, bright: true, clean: 0.75 },
};
/** Strength of the residual clean-up the renderer applies on open skin for a level. */
export const cleanAmount = (level: string): number => LEVELS[level as MarkLevel]?.clean ?? 0;

const N = 512, NN = N * N;
const DARK = 0.8, STRONG = 2.2; // hair test: darker than this fraction of skin brightness, or this many times the texture threshold

function box(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    let s = 0; const o = y * w;
    for (let x = 0; x <= r && x < w; x++) s += src[o + x];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = s * k;
      if (x + r + 1 < w) s += src[o + x + r + 1];
      if (x - r >= 0) s -= src[o + x - r];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = 0; y <= r && y < h; y++) s += tmp[y * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s * k;
      if (y + r + 1 < h) s += tmp[(y + r + 1) * w + x];
      if (y - r >= 0) s -= tmp[(y - r) * w + x];
    }
  }
  return out;
}
/** Gaussian blur approximated by three box blurs. */
function gauss(a: Float32Array, sigma: number): Float32Array {
  const r = Math.max(1, Math.round(sigma - 0.5));
  return box(box(box(a, N, N, r), N, N, r), N, N, r);
}
/** Blur that only averages skin pixels, so hair, eyes and background do not leak into the skin tone. */
function skinBlur(x: Float32Array, m: Float32Array, sigma: number): Float32Array {
  const xm = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) xm[i] = x[i] * m[i];
  const a = gauss(xm, sigma), b = gauss(m, sigma);
  for (let i = 0; i < a.length; i++) a[i] = a[i] / Math.max(b[i], 1e-3);
  return a;
}
function dilate(m: Uint8Array, r: number): Uint8Array {
  const f = new Float32Array(NN); for (let i = 0; i < NN; i++) f[i] = m[i];
  const b = box(f, N, N, Math.max(1, Math.round(r))), out = new Uint8Array(NN);
  for (let i = 0; i < NN; i++) out[i] = b[i] > 0.2 ? 1 : 0; // threshold rounds the corners of the box
  return out;
}
function percentile(d: Float32Array, where: Uint8Array, p: number): number {
  const v: number[] = [];
  for (let i = 0; i < d.length; i += 3) if (where[i]) v.push(d[i]);
  if (!v.length) return 0;
  v.sort((a, b) => a - b);
  return v[Math.min(v.length - 1, Math.floor(v.length * p))];
}
function mad(d: Float32Array, skin: Uint8Array): number {
  const v: number[] = [];
  for (let i = 0; i < d.length; i += 3) if (skin[i]) v.push(d[i]);
  if (v.length < 50) return 0;
  v.sort((a, b) => a - b);
  const med = v[v.length >> 1];
  const dev = v.map(x => Math.abs(x - med)).sort((a, b) => a - b);
  return 1.4826 * dev[dev.length >> 1];
}
/**
 * Hysteresis threshold plus shape filter. A region is kept when it contains a strong pixel (> hi),
 * is no longer than maxLen, is not a long thin line, does not exceed `ceil` (holes such as nostrils
 * and ear canals are far darker than any mark), and its surroundings are not protected.
 */
function blobs(d: Float32Array, skin: Uint8Array, hi: number, lo: number, maxLen: number, out: Uint8Array, near: Float32Array, ring: Float32Array, ringTol: number, minOpen: number, ceil = Infinity, crowd?: Float32Array, crowdMax = 0.16, nearMax = 0.02): number {
  const seen = new Uint8Array(NN), stack = new Int32Array(NN), comp = new Int32Array(NN);
  let kept = 0;
  for (let start = 0; start < NN; start++) {
    if (seen[start] || !skin[start] || d[start] <= lo) continue;
    let sp = 0, n = 0, x0 = N, x1 = 0, y0 = N, y1 = 0, peak = 0;
    stack[sp++] = start; seen[start] = 1;
    while (sp) {
      const i = stack[--sp]; comp[n++] = i;
      const x = i % N, y = (i / N) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (d[i] > peak) peak = d[i];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        const j = ny * N + nx;
        if (!seen[j] && skin[j] && d[j] > lo) { seen[j] = 1; stack[sp++] = j; }
      }
    }
    const L = Math.max(x1 - x0, y1 - y0) + 1, S = Math.min(x1 - x0, y1 - y0) + 1;
    if (peak <= hi || peak > ceil || n < 4 || L > maxLen || (L > 0.45 * maxLen && L > 3 * S)) continue;
    let pn = 0, cr = 0;
    for (let k = 0; k < n; k++) { pn += near[comp[k]]; if (crowd) cr += crowd[comp[k]]; }
    if (pn / n > nearMax || cr / n > crowdMax) continue; // next to something protected, or part of a crowded texture
    // island test: a mark sits in the middle of even, open skin. Anything bordering a lip, beard, nostril,
    // ear fold or the edge of the face has an uneven or incomplete surround and is left alone.
    const m = Math.max(3, Math.round(0.5 * L));
    const X0 = Math.max(0, x0 - m), X1 = Math.min(N - 1, x1 + m), Y0 = Math.max(0, y0 - m), Y1 = Math.min(N - 1, y1 + m);
    let cnt = 0, open = 0, s1 = 0, s2 = 0;
    for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
      if (x >= x0 - 2 && x <= x1 + 2 && y >= y0 - 2 && y <= y1 + 2) continue;
      cnt++; const i = y * N + x;
      if (skin[i]) { open++; s1 += ring[i]; s2 += ring[i] * ring[i]; }
    }
    const full = (2 * m + L + 0) * (2 * m + S + 0); // surround clipped by the crop edge counts as missing
    if (!open || open / Math.max(cnt, full * 0.6) < minOpen) continue;
    const mean = s1 / open, sd = Math.sqrt(Math.max(0, s2 / open - mean * mean));
    if (sd / Math.max(mean, 0.05) > ringTol) continue;
    for (let k = 0; k < n; k++) out[comp[k]] = 1;
    kept++;
  }
  return kept;
}

/**
 * Healing-brush fill, in place on `cur` (3 planes of N*N, 0..255).
 * `hole` marks what to replace; `allowed` marks where colour and texture may be taken from.
 * sTex: the blur scale that separates texture from tone.
 */
function patchHeal(cur: Float32Array, hole: Uint8Array, allowed: Uint8Array, sTex: number) {
  const w = new Float32Array(NN); let holes = 0;
  for (let i = 0; i < NN; i++) { w[i] = allowed[i] && !hole[i] ? 1 : 0; holes += hole[i]; }
  if (!holes) return;
  // 1. tone: normalised blur of the surrounding skin at three scales, the finest one that reaches each pixel
  const scales = [sTex, sTex * 3, sTex * 9], dens = scales.map(sc => gauss(w, sc));
  const low = new Float32Array(3 * NN), hp = new Float32Array(3 * NN), plane = new Float32Array(NN), pw = new Float32Array(NN);
  for (let ch = 0; ch < 3; ch++) {
    for (let i = 0; i < NN; i++) { plane[i] = cur[ch * NN + i]; pw[i] = plane[i] * w[i]; }
    const nums = scales.map(sc => gauss(pw, sc));
    for (let i = 0; i < NN; i++) {
      // tone = skin colour with texture and the marks themselves averaged out (marks carry no weight)
      let v = nums[2][i] / Math.max(dens[2][i], 1e-3);
      for (let k = 1; k >= 0; k--) { const t = Math.min(1, Math.max(0, (dens[k][i] - 0.12) / 0.3)); v += (nums[k][i] / Math.max(dens[k][i], 1e-3) - v) * t * t * (3 - 2 * t); }
      low[ch * NN + i] = v; hp[ch * NN + i] = plane[i] - v;
    }
  }
  // 2. texture: for each mark, the calmest nearby patch of allowed skin with the closest tone
  const seen = new Uint8Array(NN), stack = new Int32Array(NN), comp = new Int32Array(NN), dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  const res = new Float32Array(cur);
  for (let start = 0; start < NN; start++) {
    if (seen[start] || !hole[start]) continue;
    let sp = 0, n = 0, x0 = N, x1 = 0, y0 = N, y1 = 0;
    stack[sp++] = start; seen[start] = 1;
    while (sp) {
      const i = stack[--sp]; comp[n++] = i; const x = i % N, y = (i / N) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const j of [i - 1, i + 1, i - N, i + N]) {
        if (j < 0 || j >= NN || seen[j] || !hole[j] || (j === i - 1 && x === 0) || (j === i + 1 && x === N - 1)) continue;
        seen[j] = 1; stack[sp++] = j;
      }
    }
    const L = Math.max(x1 - x0, y1 - y0) + 1, stepK = Math.max(1, (n / 400) | 0);
    // tone inside the mark: a smooth membrane stretched between the skin tones around its edge, so there is
    // no step where the fill meets the untouched skin (successive over-relaxation on Laplace's equation)
    const sweeps = Math.min(900, 3 * L + 40), om = 1.85;
    for (let ch = 0; ch < 3; ch++) {
      const o = ch * NN;
      for (let it = 0; it < sweeps; it++) for (let k = 0; k < n; k++) {
        const i = comp[k], x = i % N, y = (i / N) | 0;
        let sum = 0, c = 0;
        if (x > 0) { sum += low[o + i - 1]; c++; } if (x < N - 1) { sum += low[o + i + 1]; c++; }
        if (y > 0) { sum += low[o + i - N]; c++; } if (y < N - 1) { sum += low[o + i + N]; c++; }
        low[o + i] += om * (sum / c - low[o + i]);
      }
    }
    // rank candidate source offsets: fully usable patches first, then by how calm and tone-matched they are
    const cands: { ox: number; oy: number; valid: number; score: number }[] = [];
    for (const mul of [1.3, 2, 3, 4.5, 6.5]) for (const [dx, dy] of dirs) {
      const ox = Math.round(dx * (L * mul + 4)), oy = Math.round(dy * (L * mul + 4));
      let good = 0, score = 0, cnt = 0;
      for (let k = 0; k < n; k += stepK) {
        const i = comp[k], x = i % N + ox, y = ((i / N) | 0) + oy; cnt++;
        if (x < 0 || y < 0 || x >= N || y >= N) continue;
        const j = y * N + x;
        if (!allowed[j] || hole[j]) continue;
        good++;
        score += Math.abs(hp[j]) + Math.abs(hp[NN + j]) + Math.abs(hp[2 * NN + j])
          + 0.6 * (Math.abs(low[j] - low[i]) + Math.abs(low[NN + j] - low[NN + i]) + Math.abs(low[2 * NN + j] - low[2 * NN + i]));
      }
      if (good) cands.push({ ox, oy, valid: good / cnt, score: score / good });
    }
    cands.sort((p, q) => (q.valid >= 0.999 ? 1 : 0) - (p.valid >= 0.999 ? 1 : 0) || (Math.abs(q.valid - p.valid) > 0.15 ? q.valid - p.valid : p.score - q.score));
    const top = cands.slice(0, 5);
    for (let k = 0; k < n; k++) {
      const i = comp[k], x = i % N, y = (i / N) | 0;
      let j = -1;
      for (const cd of top) { const sx = x + cd.ox, sy = y + cd.oy; if (sx < 0 || sy < 0 || sx >= N || sy >= N) continue; const q = sy * N + sx; if (allowed[q] && !hole[q]) { j = q; break; } }
      // last resort keeps a little of the pixel's own grain so the fill is never a flat patch
      for (let ch = 0; ch < 3; ch++) res[ch * NN + i] = low[ch * NN + i] + (j >= 0 ? hp[ch * NN + j] : 0.3 * hp[ch * NN + i]);
    }
  }
  // 3. feathered blend back into the picture
  const hf = new Float32Array(NN); for (let i = 0; i < NN; i++) hf[i] = hole[i];
  const feather = box(hf, N, N, 2);
  for (let i = 0; i < NN; i++) {
    if (!hole[i]) continue;
    const fe = Math.min(1, Math.max(0, (feather[i] - 0.3) * 2.2));
    for (let ch = 0; ch < 3; ch++) { const j = ch * NN + i; cur[j] += (res[j] - cur[j]) * fe; }
  }
}

interface Rect { x: number; y: number; w: number; h: number; }
interface FaceRegion { rect: Rect; fw: number; oval?: Pt[]; mid?: Pt[]; } // mid: between the brows up to mid-forehead // fw: face width in preview pixels
const OVAL = [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109];

function square(cx: number, cy: number, side: number, W: number, H: number): Rect {
  const x = Math.max(0, Math.round(cx - side / 2)), y = Math.max(0, Math.round(cy - side / 2));
  return { x, y, w: Math.min(W, Math.round(cx + side / 2)) - x, h: Math.min(H, Math.round(cy + side / 2)) - y };
}
/** Faces the landmark model missed (profiles, sunglasses), so each can still be picked and retouched on its own. */
export function extraFaces(a: Analysis, W: number, H: number): { x: number; y: number; s: number }[] {
  return faceRegions(a, W, H).slice(a.faces.length).map(r => ({ x: (r.rect.x + r.rect.w / 2) / W, y: (r.rect.y + r.rect.h / 2) / H, s: r.fw / W }));
}

/**
 * Where the faces are. Faces with landmarks use them (exact outline, so ears and neck are excluded).
 * Faces the landmark model misses (profiles, sunglasses) come from the segmenter's face-skin blobs,
 * merged so a beard or glasses do not split one face into several.
 */
function faceRegions(a: Analysis, W: number, H: number): FaceRegion[] {
  const out: FaceRegion[] = [];
  const boxes: number[][] = [];
  for (const f of a.faces) {
    let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
    for (const p of f) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
    boxes.push([x0, y0, x1, y1]);
    out.push({ rect: square((x0 + x1) / 2 * W, (y0 + y1) / 2 * H, Math.max((x1 - x0) * W, (y1 - y0) * H) * 1.35, W, H),
      fw: Math.hypot((f[454].x - f[234].x) * W, (f[454].y - f[234].y) * H), oval: OVAL.map(i => f[i]), mid: [f[9], f[151]] });
  }
  const m = a.faceSkin;
  if (m) {
    const found: { x0: number; x1: number; y0: number; y1: number; n: number }[] = [];
    const seen = new Uint8Array(m.w * m.h), stack = new Int32Array(m.w * m.h);
    for (let s0 = 0; s0 < seen.length; s0++) {
      if (seen[s0] || m.data[s0] <= 0.5) continue;
      let sp = 0, n = 0, x0 = m.w, x1 = 0, y0 = m.h, y1 = 0;
      stack[sp++] = s0; seen[s0] = 1;
      while (sp) {
        const i = stack[--sp]; n++;
        const x = i % m.w, y = (i / m.w) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (const j of [i - 1, i + 1, i - m.w, i + m.w]) {
          if (j < 0 || j >= seen.length || seen[j] || m.data[j] <= 0.5) continue;
          if ((j === i - 1 && x === 0) || (j === i + 1 && x === m.w - 1)) continue;
          seen[j] = 1; stack[sp++] = j;
        }
      }
      if (n < 12) continue;
      // already covered by a face with landmarks?
      const cx = (x0 + x1 + 1) / 2 / m.w, cy = (y0 + y1 + 1) / 2 / m.h;
      if (boxes.some(b => { const mx = (b[2] - b[0]) * 0.2, my = (b[3] - b[1]) * 0.2; return cx > b[0] - mx && cx < b[2] + mx && cy > b[1] - my && cy < b[3] + my; })) continue;
      found.push({ x0, x1, y0, y1, n });
    }
    // merge nearby blobs into one face
    let merged = true;
    while (merged) {
      merged = false;
      outer: for (let i = 0; i < found.length; i++) for (let j = i + 1; j < found.length; j++) {
        const p = found[i], q = found[j];
        const gap = Math.max(0, Math.max(p.x0, q.x0) - Math.min(p.x1, q.x1), Math.max(p.y0, q.y0) - Math.min(p.y1, q.y1));
        if (gap < 0.5 * Math.sqrt(Math.max(p.n, q.n))) {
          found[i] = { x0: Math.min(p.x0, q.x0), x1: Math.max(p.x1, q.x1), y0: Math.min(p.y0, q.y0), y1: Math.max(p.y1, q.y1), n: p.n + q.n };
          found.splice(j, 1); merged = true; break outer;
        }
      }
    }
    const kx = W / m.w, ky = H / m.h;
    for (const b of found.filter(b => b.n >= 40).sort((p, q) => q.n - p.n).slice(0, 6)) {
      const side = Math.max((b.x1 - b.x0 + 1) * kx, (b.y1 - b.y0 + 1) * ky) * 1.4;
      out.push({ rect: square((b.x0 + b.x1 + 1) / 2 * kx, (b.y0 + b.y1 + 1) / 2 * ky, side, W, H), fw: 1.15 * Math.sqrt(b.n * kx * ky) });
    }
  }
  return out.slice(0, 8);
}

function sampleMask(m: Mask, u: number, v: number): number {
  return m.data[Math.min(m.h - 1, (v * m.h) | 0) * m.w + Math.min(m.w - 1, (u * m.w) | 0)];
}

/**
 * Everything that must never be touched, as a 0/1 map for one face crop: hair and beard (by texture,
 * by darkness and from the segmenter), strong shape edges (ear folds, nose and jaw contours, glasses),
 * and lip-coloured areas on faces that have no landmarks to locate the lips.
 */
function protectMap(lum: Float32Array, rgRaw: Float32Array, baseSkin: Uint8Array, hairSeg: Uint8Array, fw: number, landmarks: boolean, beard: boolean, moles = false): Uint8Array {
  const lumBroad = gauss(lum, fw * 0.03);
  // fine texture energy: pores are faint, hair is strong
  const lumFine = gauss(lum, Math.max(1, fw * 0.004)), e = new Float32Array(NN);
  for (let i = 0; i < NN; i++) { const d = lum[i] - lumFine[i]; e[i] = d * d; }
  const eB = gauss(e, fw * 0.03), T = new Float32Array(NN);
  for (let i = 0; i < NN; i++) T[i] = Math.sqrt(eB[i]) / (lumBroad[i] + 0.1);
  const tThr = Math.max(0.03, 2.5 * percentile(T, baseSkin, 0.25));
  const lRef = percentile(lum, baseSkin, 0.75);
  // shape edges at the scale of facial features
  const lumS = gauss(lum, fw * 0.028), g = new Float32Array(NN); // blurred enough that a pimple is not an "edge"
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
    const i = y * N + x;
    g[i] = Math.hypot(lumS[i + 1] - lumS[i - 1], lumS[i + N] - lumS[i - N]) * 0.5 * fw / (lumS[i] + 0.2);
  }
  const gB = gauss(g, fw * 0.018), gThr = landmarks ? Infinity : 4.2; // with landmarks the outline, eyes, brows, lips and nostrils are already exact
  const rgBroad = gauss(rgRaw, fw * 0.05), rgRef = percentile(rgRaw, baseSkin, 0.5);
  const p = new Uint8Array(NN), hy = new Uint8Array(NN);
  const parts = (globalThis as { __HEAL_PARTS?: Uint8Array[] }).__HEAL_PARTS, part = parts ? new Uint8Array(NN) : null;
  for (let i = 0; i < NN; i++) {
    // hair is textured AND darker than the skin; very strong texture counts on its own (grey beard, stray strands)
    const hairy = beard && ((T[i] > tThr && lumBroad[i] < DARK * lRef) || T[i] > STRONG * tThr || (lumBroad[i] < 0.5 * lRef && T[i] > 0.6 * tThr));
    const lippy = !landmarks && rgBroad[i] - rgRef > 0.1;
    const edgy = gB[i] > gThr;
    p[i] = hairy || hairSeg[i] || edgy || lippy ? 1 : 0; hy[i] = hairy && !hairSeg[i] && !edgy && !lippy ? 1 : 0;
    if (part) part[i] = (hairy ? 1 : 0) | (edgy ? 2 : 0) | (hairSeg[i] ? 4 : 0) | (lippy ? 8 : 0);
  }
  if (parts && part) parts.push(part);
  if (moles) {
    // One dark mole on clear skin reads as "texture" just like hair does. With mole removal on, a small patch of
    // texture standing on its own (not joined to hair, beard or an edge) is given back to the skin so the mole can be found.
    const seen = new Uint8Array(NN), stack = new Int32Array(NN), comp = new Int32Array(NN), maxSide = 0.16 * fw;
    for (let s0 = 0; s0 < NN; s0++) {
      if (seen[s0] || !hy[s0]) continue;
      let sp = 0, n = 0, x0 = N, x1 = 0, y0 = N, y1 = 0, joined = false;
      stack[sp++] = s0; seen[s0] = 1;
      while (sp) {
        const i = stack[--sp]; comp[n++] = i; const x = i % N, y = (i / N) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (const j of [i - 1, i + 1, i - N, i + N]) {
          if (j < 0 || j >= NN || (j === i - 1 && x === 0) || (j === i + 1 && x === N - 1)) continue;
          if (p[j] && !hy[j]) joined = true;
          if (hy[j] && !seen[j]) { seen[j] = 1; stack[sp++] = j; }
        }
      }
      if (!joined && x1 - x0 < maxSide && y1 - y0 < maxSide && x0 > 0 && y0 > 0 && x1 < N - 1 && y1 < N - 1) for (let k = 0; k < n; k++) p[comp[k]] = 0;
    }
  }
  return dilate(p, fw * 0.015);
}

type Progress = (text: string) => void;

function writeDelta(heal: Uint8Array, W: number, r: Rect, delta: Float32Array, flag = false) {
  // bilinear into the full-frame delta, square-root companded for precision near zero
  for (let y = 0; y < r.h; y++) {
    const fy = Math.min(N - 1.001, Math.max(0, (y + 0.5) / r.h * N - 0.5)), y0 = fy | 0, ty = fy - y0;
    for (let x = 0; x < r.w; x++) {
      const fx = Math.min(N - 1.001, Math.max(0, (x + 0.5) / r.w * N - 0.5)), x0 = fx | 0, tx = fx - x0;
      const i00 = y0 * N + x0, o = ((r.y + y) * W + r.x + x) * 4;
      let any = false;
      for (let ch = 0; ch < 3; ch++) {
        const b = ch * NN + i00;
        const d = (delta[b] * (1 - tx) + delta[b + 1] * tx) * (1 - ty) + (delta[b + N] * (1 - tx) + delta[b + N + 1] * tx) * ty;
        if (d !== 0) { heal[o + ch] = Math.max(0, Math.min(255, Math.round(128 + 127 * Math.sign(d) * Math.sqrt(Math.abs(d))))); any = true; }
      }
      if (flag && any) heal[o + 3] = 255;
    }
  }
}

/**
 * `level` 'off' removes nothing but still maps open skin (the alpha channel), which the renderer uses to keep
 * wrinkle and clean-up work off beard, hairline and edges.
 */
export async function computeHeal(preview: HTMLCanvasElement, a: Analysis, region: { data: Uint8Array; w: number; h: number }, level: MarkLevel | 'off', opts: MarkOptions, progress?: Progress): Promise<Heal | null> {
  const W = preview.width, H = preview.height, lv = LEVELS[level === 'off' ? 'normal' : level];
  const regions = faceRegions(a, W, H);
  if (!regions.length) return null;
  const heal = new Uint8Array(W * H * 4).fill(128);
  for (let i = 3; i < heal.length; i += 4) heal[i] = 0; // alpha: open skin, where the renderer may clean up what is left
  const c = document.createElement('canvas'); c.width = N; c.height = N;
  const ctx = c.getContext('2d', { willReadFrequently: true })!; ctx.imageSmoothingQuality = 'high';
  const oc = document.createElement('canvas'); oc.width = N; oc.height = N;
  const octx = oc.getContext('2d', { willReadFrequently: true })!;
  const debug = (globalThis as { __HEAL_DEBUG?: unknown[] }).__HEAL_DEBUG;
  let spots = 0;

  for (const face of regions) {
    const r = face.rect;
    if (r.w < 48 || r.h < 48) continue;

    // ---- whole-face pass at 512px: what is skin, and what must be protected ----
    ctx.drawImage(preview, r.x, r.y, r.w, r.h, 0, 0, N, N);
    const fpx = ctx.getImageData(0, 0, N, N).data;
    const fwFace = face.fw * N / ((r.w + r.h) / 2);
    let inOval: Uint8ClampedArray | null = null;
    if (face.oval) {
      octx.fillStyle = '#000'; octx.fillRect(0, 0, N, N); octx.fillStyle = '#fff'; octx.beginPath();
      face.oval.forEach((p, i) => { const x = (p.x * W - r.x) / r.w * N, y = (p.y * H - r.y) / r.h * N; if (i) octx.lineTo(x, y); else octx.moveTo(x, y); });
      octx.closePath(); octx.fill();
      if (face.mid) { // a bindi or tilak sits here and is never a blemish
        octx.strokeStyle = '#000'; octx.lineCap = 'round'; octx.lineWidth = fwFace * 0.1; octx.beginPath();
        face.mid.forEach((p, i) => { const x = (p.x * W - r.x) / r.w * N, y = (p.y * H - r.y) / r.h * N; if (i) octx.lineTo(x, y); else octx.moveTo(x, y); });
        octx.stroke();
      }
      inOval = octx.getImageData(0, 0, N, N).data;
    }
    const faceSkin = new Uint8Array(NN), hairSeg = new Uint8Array(NN);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, u = (r.x + (x + 0.5) / N * r.w) / W, v = (r.y + (y + 0.5) / N * r.h) / H;
      const ru = Math.min(region.w - 1, (u * region.w) | 0), rv = Math.min(region.h - 1, (v * region.h) | 0);
      const onFace = inOval ? inOval[i * 4] > 128 : !!a.faceSkin && sampleMask(a.faceSkin, u, v) > 0.5; // never body skin or background
      faceSkin[i] = onFace && region.data[(rv * region.w + ru) * 4] > 200 ? 1 : 0;
      hairSeg[i] = a.hair && sampleMask(a.hair, u, v) > 0.4 ? 1 : 0;
    }
    const lum0 = new Float32Array(NN), rg0 = new Float32Array(NN);
    for (let i = 0; i < NN; i++) {
      const R = fpx[i * 4] / 255, G = fpx[i * 4 + 1] / 255, B = fpx[i * 4 + 2] / 255;
      lum0[i] = 0.2126 * R + 0.7152 * G + 0.0722 * B; rg0[i] = (R - G) / (lum0[i] + 0.1);
    }
    const faceProtect = protectMap(lum0, rg0, faceSkin, dilate(hairSeg, fwFace * 0.02), fwFace, !!face.oval, opts.beard, opts.moles);

    { // open-skin map for this face, softened, into the alpha channel
      const of = new Float32Array(NN); for (let i = 0; i < NN; i++) of[i] = faceSkin[i] && !faceProtect[i] ? 1 : 0;
      const ob = box(box(of, N, N, 9), N, N, 9); // wide, soft edge so the clean-up never ends in a visible line
      for (let y = 0; y < r.h; y++) { const fy = Math.min(N - 1, ((y + 0.5) / r.h * N) | 0); for (let x = 0; x < r.w; x++) {
        const fx = Math.min(N - 1, ((x + 0.5) / r.w * N) | 0), o = ((r.y + y) * W + r.x + x) * 4 + 3;
        heal[o] = Math.max(heal[o], Math.round(Math.min(1, Math.max(0, (ob[fy * N + fx] - 0.55) * 2.2)) * 255));
      } }
    }
    // ---- tiles: a large face is worked at full preview resolution so small marks are not lost ----
    const tiles: Rect[] = [];
    if (face.fw <= 420 || Math.min(r.w, r.h) <= N) tiles.push(r);
    else {
      // at most about 4 x 4 tiles per face; a very large face uses bigger tiles, scaled down to the model size
      const ts = Math.max(N, Math.ceil(Math.max(r.w, r.h) / 3.25)), step = Math.round(ts * 0.75);
      const at = (from: number, len: number) => { const v: number[] = []; if (len <= ts) return [from]; for (let p = from; p + ts < from + len; p += step) v.push(p); v.push(from + len - ts); return v; };
      for (const ty of at(r.y, r.h)) for (const tx of at(r.x, r.w)) tiles.push({ x: tx, y: ty, w: Math.min(ts, r.w), h: Math.min(ts, r.h) });
    }
    let faceSpots = 0;
    const dbgHoles = new Uint8Array(NN);
    for (let ti = 0; ti < tiles.length && level !== 'off' && (opts.freckles > 0 || opts.acne > 0 || opts.moles); ti++) {
      const t = tiles[ti];
      if (tiles.length > 1) progress?.(`Removing face marks… ${Math.round(ti / tiles.length * 100)}%`);
      const fw = face.fw * N / ((t.w + t.h) / 2); // face width in tile pixels
      // bring skin and protection down from the whole-face pass
      const baseSkin = new Uint8Array(NN), protect = new Uint8Array(NN), edge = Math.round(N * 0.03);
      let any = 0;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const fx = Math.min(N - 1, Math.max(0, ((t.x + (x + 0.5) / N * t.w - r.x) / r.w * N) | 0));
        const fy = Math.min(N - 1, Math.max(0, ((t.y + (y + 0.5) / N * t.h - r.y) / r.h * N) | 0));
        const i = y * N + x, j = fy * N + fx;
        const inside = x >= edge && y >= edge && x < N - edge && y < N - edge; // fills at the tile border are unreliable
        protect[i] = faceProtect[j]; baseSkin[i] = inside && faceSkin[j] ? 1 : 0; any += baseSkin[i];
      }
      if (any < 1500) continue;
      ctx.drawImage(preview, t.x, t.y, t.w, t.h, 0, 0, N, N);
      const px = ctx.getImageData(0, 0, N, N).data;
      const pf = new Float32Array(NN); for (let i = 0; i < NN; i++) pf[i] = protect[i];
      const near = box(pf, N, N, Math.max(2, Math.round(fw * 0.012))); // > 0 means a protected pixel is close by

      // open skin: base skin minus protected areas, pulled in slightly from its edges
      const skinF = new Float32Array(NN);
      for (let i = 0; i < NN; i++) skinF[i] = baseSkin[i] && !protect[i] ? 1 : 0;
      const er = box(skinF, N, N, Math.max(2, Math.round(fw * 0.012)));
      const skin = new Uint8Array(NN); let skinCount = 0;
      for (let i = 0; i < NN; i++) { skin[i] = er[i] > 0.985 ? 1 : 0; skinF[i] = skin[i]; skinCount += skin[i]; }
      if (skinCount < 1500) continue;

      // working copy of the tile; each pass heals what the previous one revealed
      const cur = new Float32Array(3 * NN);
      for (let i = 0; i < NN; i++) { cur[i] = px[i * 4]; cur[NN + i] = px[i * 4 + 1]; cur[2 * NN + i] = px[i * 4 + 2]; }
      let tileSpots = 0;
      for (let pass = 0; pass < lv.passes; pass++) {
        const rg = new Float32Array(NN), lum = new Float32Array(NN);
        for (let i = 0; i < NN; i++) {
          const R = cur[i] / 255, G = cur[NN + i] / 255, B = cur[2 * NN + i] / 255;
          lum[i] = 0.2126 * R + 0.7152 * G + 0.0722 * B; rg[i] = (R - G) / (lum[i] + 0.1);
        }
        const rgA = skinBlur(rg, skinF, fw * 0.006), rgB = skinBlur(rg, skinF, fw * 0.07);
        const rgC = skinBlur(rg, skinF, fw * 0.003), rgD = skinBlur(rg, skinF, fw * 0.03);
        const lA = skinBlur(lum, skinF, fw * 0.006), lD = skinBlur(lum, skinF, fw * 0.03);
        const lF = skinBlur(lum, skinF, Math.max(1, fw * 0.0025)), lE = skinBlur(lum, skinF, fw * 0.012); // pin-point dots
        const dr = new Float32Array(NN), dl = new Float32Array(NN), db = new Float32Array(NN);
        for (let i = 0; i < NN; i++) {
          dr[i] = Math.max(rgA[i] - rgB[i], rgC[i] - rgD[i]);
          dl[i] = Math.max((lD[i] - lA[i]) / Math.max(lD[i], 0.12), (lE[i] - lF[i]) / Math.max(lE[i], 0.12));
          db[i] = Math.max((lA[i] - lD[i]) / Math.max(lD[i], 0.12), (lF[i] - lE[i]) / Math.max(lE[i], 0.12)); // raised bumps and whiteheads catch the light
        }

        // faces without landmarks have only estimated protection, so they get the stricter island test
        const tol = face.oval ? lv.ringTol * 1.45 : lv.ringTol * 1.15, minOpen = face.oval ? 0.45 : 0.55;
        // and only small marks are touched there, whatever the level
        const redMax = face.oval ? lv.redMax : Math.min(lv.redMax, 0.08);
        // with mole removal, larger and much darker marks go too
        const darkMax = opts.moles ? Math.max(lv.darkMax, 0.12) : face.oval ? lv.darkMax : Math.min(lv.darkMax, 0.06), darkCeil = opts.moles ? 0.985 : lv.darkCeil; // a mole can be almost black
        // a lower slider means that kind of mark has to be more obvious before it is touched
        const kA = 1 + (1 - opts.acne) * 1.6, kF = opts.freckles > 0 ? 1 + (1 - opts.freckles) * 1.6 : 1;
        const mr = mad(dr, skin), ml = mad(dl, skin), mb = mad(db, skin);
        let hole: Uint8Array = new Uint8Array(NN), found = 0, k = lv.k;
        for (let attempt = 0; attempt < 3; attempt++, k *= 1.4) {
          const spot = new Uint8Array(NN), q = k / 1.8, fl = Math.min(1, q); // absolute floors relax with the level
          const lo = Math.max(0.05 * fl, 2.2 * q * ml), crowdF = new Float32Array(NN);
          for (let i = 0; i < NN; i++) crowdF[i] = skin[i] && dl[i] > lo ? 1 : 0;
          const crowd = box(crowdF, N, N, Math.max(3, Math.round(fw * 0.05)));
          found = 0;
          if (opts.acne > 0) found += blobs(dr, skin, Math.max(0.022 * fl, k * mr) * kA, Math.max(0.013 * fl, 0.55 * k * mr) * kA, fw * redMax, spot, near, lA, tol, minOpen);
          if (opts.freckles > 0 || opts.moles) found += blobs(dl, skin, Math.max(0.075 * fl, 3.2 * q * ml) * kF, lo * kF, fw * darkMax, spot, near, lA, tol, minOpen, darkCeil, crowd, lv.crowd);
          // a mole is compact and very dark: with mole removal on it may sit close to the lips or the edge of the face
          if (opts.moles) found += blobs(dl, skin, 0.3, 0.16, fw * 0.12, spot, near, lA, tol, minOpen, 0.985, undefined, 1, 0.7);
          if (lv.bright && opts.acne > 0) found += blobs(db, skin, Math.max(0.085 * fl, 3.6 * q * mb) * kA, Math.max(0.055 * fl, 2.4 * q * mb) * kA, fw * 0.035, spot, near, lA, tol, minOpen);
          hole = dilate(spot, Math.max(2, fw * lv.grow));
          let area = 0;
          for (let i = 0; i < NN; i++) { if (protect[i] || !baseSkin[i]) hole[i] = 0; area += hole[i]; }
          if (area < skinCount * lv.areaCap) break; // too much of the face flagged: be stricter and try again
        }
        if (!found) break;
        tileSpots += found;

        if (tiles.length === 1) for (let i = 0; i < NN; i++) if (hole[i]) dbgHoles[i] = 1;
        const allowed = new Uint8Array(NN); for (let i = 0; i < NN; i++) allowed[i] = baseSkin[i] && !protect[i] ? 1 : 0;
        patchHeal(cur, hole, allowed, Math.max(1.5, fw * 0.008));
      }
      await new Promise(res => setTimeout(res, 0)); // keep the page responsive between tiles
      if (!tileSpots) continue;
      faceSpots += tileSpots;
      const delta = new Float32Array(3 * NN);
      for (let i = 0; i < NN; i++) for (let ch = 0; ch < 3; ch++) delta[ch * NN + i] = (cur[ch * NN + i] - px[i * 4 + ch]) / 255;
      writeDelta(heal, W, t, delta);
    }
    if (debug) debug.push({ rect: r, protect: faceProtect, holes: dbgHoles, skin: faceSkin, n: N });
    spots += faceSpots;
  }
  return { data: heal, w: W, h: H, spots };
}

// ---------- marks the user picks by hand ----------

/** Hand-picked removals for one photo: a delta layer like Heal, with alpha = 255 where the user has painted. */
export interface Manual { data: Uint8Array; w: number; h: number; undo: { rect: Rect; before: Uint8Array }[]; }
export function newManual(w: number, h: number): Manual {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = data[i + 1] = data[i + 2] = 128; }
  return { data, w, h, undo: [] };
}
/** Automatic result with the hand-picked layer on top. */
export function combineHeal(auto: Heal | null | undefined, manual: Manual | undefined): { data: Uint8Array; w: number; h: number } | null {
  if (!manual || !manual.undo.length) return auto ?? null;
  if (!auto) return manual;
  const out = new Uint8Array(auto.data);
  const m = manual.data;
  for (let i = 0; i < out.length; i += 4) if (m[i + 3]) { out[i] = m[i]; out[i + 1] = m[i + 1]; out[i + 2] = m[i + 2]; }
  return { data: out, w: auto.w, h: auto.h };
}
const decode = (v: number) => { const s = (v - 128) / 127; return s * Math.abs(s) * 255; };

/**
 * Removes exactly what the user painted: `pts` are brush centres in preview pixels, `radius` the brush radius.
 * Only pixels under the brush change. The fill is generated from the picture as it currently looks
 * (automatic removal and earlier picks included), so strokes build on each other.
 */
export function healStroke(preview: HTMLCanvasElement, current: { data: Uint8Array } | null, manual: Manual, pts: number[][], radius: number): void {
  const W = preview.width, H = preview.height;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x - radius); x1 = Math.max(x1, x + radius); y0 = Math.min(y0, y - radius); y1 = Math.max(y1, y + radius); }
  // the painted area should be a small part of what the model sees, so it has skin to copy from
  const side = Math.round(Math.min(Math.min(W, H), Math.max(N, Math.max(x1 - x0, y1 - y0) * 3)));
  const t: Rect = { x: Math.round(Math.max(0, Math.min(W - side, (x0 + x1) / 2 - side / 2))), y: Math.round(Math.max(0, Math.min(H - side, (y0 + y1) / 2 - side / 2))), w: side, h: side };
  const c = document.createElement('canvas'); c.width = N; c.height = N;
  const ctx = c.getContext('2d', { willReadFrequently: true })!; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(preview, t.x, t.y, t.w, t.h, 0, 0, N, N);
  const px = ctx.getImageData(0, 0, N, N).data;
  // brush mask in tile space
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, N, N); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff';
  const k = N / side, rr = Math.max(1.5, radius * k);
  ctx.lineWidth = rr * 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath();
  pts.forEach(([x, y], i) => { const X = (x - t.x) * k, Y = (y - t.y) * k; if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); });
  ctx.stroke();
  for (const [x, y] of pts) { ctx.beginPath(); ctx.arc((x - t.x) * k, (y - t.y) * k, rr, 0, Math.PI * 2); ctx.fill(); }
  const mk = ctx.getImageData(0, 0, N, N).data;

  const cur = new Float32Array(3 * NN), hole = new Uint8Array(NN), allowed = new Uint8Array(NN).fill(1);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    const sx = Math.min(W - 1, (t.x + (x + 0.5) / k) | 0), sy = Math.min(H - 1, (t.y + (y + 0.5) / k) | 0), o = (sy * W + sx) * 4;
    for (let ch = 0; ch < 3; ch++) cur[ch * NN + i] = px[i * 4 + ch] + (current ? decode(current.data[o + ch]) : 0);
    hole[i] = mk[i * 4] > 127 ? 1 : 0;
  }
  patchHeal(cur, hole, allowed, Math.max(1.5, Math.min(6, rr * 0.3)));
  const delta = new Float32Array(3 * NN);
  // delta is always measured from the untouched photo
  for (let i = 0; i < NN; i++) if (hole[i]) for (let ch = 0; ch < 3; ch++) delta[ch * NN + i] = (cur[ch * NN + i] - px[i * 4 + ch]) / 255 || 1e-6;
  const before = new Uint8Array(t.w * t.h * 4);
  for (let y = 0; y < t.h; y++) before.set(manual.data.subarray(((t.y + y) * W + t.x) * 4, ((t.y + y) * W + t.x + t.w) * 4), y * t.w * 4);
  manual.undo.push({ rect: t, before });
  writeDelta(manual.data, W, t, delta, true);
}
export function undoStroke(manual: Manual): boolean {
  const u = manual.undo.pop(); if (!u) return false;
  const { rect: t, before } = u;
  for (let y = 0; y < t.h; y++) manual.data.set(before.subarray(y * t.w * 4, (y + 1) * t.w * 4), ((t.y + y) * manual.w + t.x) * 4);
  return true;
}

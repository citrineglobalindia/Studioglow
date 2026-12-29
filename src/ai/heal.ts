import * as ort from 'onnxruntime-web/wasm';
import { ortSession, type Analysis } from './analyze';

/**
 * Blemish healing in two steps, the way current retouching research frames it:
 * find the imperfections, then synthesise clean skin in their place.
 *
 * 1. Detection (here): redness and dark-spot anomalies against the surrounding skin tone,
 *    thresholded per face from that face's own noise level, grown by hysteresis, then filtered
 *    by shape so folds, shadows and creases are left alone.
 * 2. Fill: MI-GAN inpainting (Picsart AI Research, MIT) on a 512px crop of each face.
 *
 * The result is a full-frame "delta" image (healed minus original) so the renderer can add it at
 * any strength and at any export size.
 */
export interface Heal { data: Uint8Array; w: number; h: number; spots: number; }

const N = 512;
let session: Promise<ort.InferenceSession> | null = null;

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
 * is no longer than maxLen, and is not a long thin line.
 */
function blobs(d: Float32Array, skin: Uint8Array, hi: number, lo: number, maxLen: number, out: Uint8Array, density?: Float32Array): number {
  const seen = new Uint8Array(N * N), stack = new Int32Array(N * N), comp = new Int32Array(N * N);
  let kept = 0;
  for (let start = 0; start < N * N; start++) {
    if (seen[start] || !skin[start] || d[start] <= lo) continue;
    let sp = 0, n = 0, x0 = N, x1 = 0, y0 = N, y1 = 0, strong = false;
    stack[sp++] = start; seen[start] = 1;
    while (sp) {
      const i = stack[--sp]; comp[n++] = i;
      const x = i % N, y = (i / N) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (d[i] > hi) strong = true;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        const j = ny * N + nx;
        if (!seen[j] && skin[j] && d[j] > lo) { seen[j] = 1; stack[sp++] = j; }
      }
    }
    const L = Math.max(x1 - x0, y1 - y0) + 1, S = Math.min(x1 - x0, y1 - y0) + 1;
    if (!strong || n < 4 || L > maxLen || (L > 0.45 * maxLen && L > 3 * S)) continue;
    if (density) { let dsum = 0; for (let k = 0; k < n; k++) dsum += density[comp[k]]; if (dsum / n > 0.2) continue; }
    for (let k = 0; k < n; k++) out[comp[k]] = 1;
    kept++;
  }
  return kept;
}

interface Rect { x: number; y: number; w: number; h: number; }
interface FaceRegion { rect: Rect; fw: number; } // fw: approximate face width in preview pixels

function square(cx: number, cy: number, side: number, W: number, H: number): Rect {
  const x = Math.max(0, Math.round(cx - side / 2)), y = Math.max(0, Math.round(cy - side / 2));
  return { x, y, w: Math.min(W, Math.round(cx + side / 2)) - x, h: Math.min(H, Math.round(cy + side / 2)) - y };
}
/**
 * Where the faces are. Uses the segmenter's face-skin blobs, which also cover profiles and faces
 * behind sunglasses that the landmark model does not return; falls back to landmarks.
 */
function faceRegions(a: Analysis, W: number, H: number): FaceRegion[] {
  const out: (FaceRegion & { area: number })[] = [];
  const m = a.faceSkin;
  if (m) {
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
      if (n < 30) continue;
      const kx = W / m.w, ky = H / m.h;
      const side = Math.max((x1 - x0 + 1) * kx, (y1 - y0 + 1) * ky) * 1.5;
      out.push({ rect: square((x0 + x1 + 1) / 2 * kx, (y0 + y1 + 1) / 2 * ky, side, W, H), fw: 1.15 * Math.sqrt(n * kx * ky), area: n });
    }
    out.sort((p, q) => q.area - p.area);
  }
  if (!out.length) for (const f of a.faces) {
    let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
    for (const p of f) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
    out.push({ rect: square((x0 + x1) / 2 * W, (y0 + y1) / 2 * H, Math.max((x1 - x0) * W, (y1 - y0) * H) * 1.35, W, H), fw: Math.hypot((f[454].x - f[234].x) * W, (f[454].y - f[234].y) * H), area: 0 });
  }
  return out.slice(0, 8);
}

export async function computeHeal(preview: HTMLCanvasElement, a: Analysis, region: { data: Uint8Array; w: number; h: number }): Promise<Heal | null> {
  const regions = faceRegions(a, preview.width, preview.height);
  if (!regions.length) return null;
  session ??= ortSession('/models/migan.onnx');
  const sess = await session;
  const W = preview.width, H = preview.height;
  const heal = new Uint8Array(W * H * 4).fill(128);
  for (let i = 3; i < heal.length; i += 4) heal[i] = 255;
  const c = document.createElement('canvas'); c.width = N; c.height = N;
  const ctx = c.getContext('2d', { willReadFrequently: true })!; ctx.imageSmoothingQuality = 'high';
  let spots = 0;

  for (const face of regions) {
    const r = face.rect;
    if (r.w < 48 || r.h < 48) continue;
    ctx.drawImage(preview, r.x, r.y, r.w, r.h, 0, 0, N, N);
    const px = ctx.getImageData(0, 0, N, N).data;
    const fw = face.fw * N / ((r.w + r.h) / 2); // face width in crop pixels

    // skin inside this crop, pulled in slightly from its edges
    const skinF = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = Math.min(region.w - 1, ((r.x + (x + 0.5) / N * r.w) / W * region.w) | 0);
      const v = Math.min(region.h - 1, ((r.y + (y + 0.5) / N * r.h) / H * region.h) | 0);
      skinF[y * N + x] = region.data[(v * region.w + u) * 4] > 200 ? 1 : 0;
    }
    const er = box(skinF, N, N, Math.max(2, Math.round(fw * 0.012)));
    const skin = new Uint8Array(N * N); let skinCount = 0;
    for (let i = 0; i < skin.length; i++) { skin[i] = er[i] > 0.985 ? 1 : 0; skinF[i] = skin[i]; skinCount += skin[i]; }
    if (skinCount < 2000) continue;

    // working copy of the crop; each pass heals what the previous one revealed
    const cur = new Float32Array(3 * N * N);
    for (let i = 0; i < N * N; i++) { cur[i] = px[i * 4]; cur[N * N + i] = px[i * 4 + 1]; cur[2 * N * N + i] = px[i * 4 + 2]; }
    let faceSpots = 0;
    for (let pass = 0; pass < 2; pass++) {
      const rg = new Float32Array(N * N), lum = new Float32Array(N * N);
      for (let i = 0; i < N * N; i++) {
        const R = cur[i] / 255, G = cur[N * N + i] / 255, B = cur[2 * N * N + i] / 255;
        lum[i] = 0.2126 * R + 0.7152 * G + 0.0722 * B; rg[i] = (R - G) / (lum[i] + 0.1);
      }
      const rgA = skinBlur(rg, skinF, fw * 0.006), rgB = skinBlur(rg, skinF, fw * 0.07);
      const rgC = skinBlur(rg, skinF, fw * 0.003), rgD = skinBlur(rg, skinF, fw * 0.03);
      const lA = skinBlur(lum, skinF, fw * 0.006), lD = skinBlur(lum, skinF, fw * 0.03);
      const dr = new Float32Array(N * N), dl = new Float32Array(N * N);
      for (let i = 0; i < dr.length; i++) { dr[i] = Math.max(rgA[i] - rgB[i], rgC[i] - rgD[i]); dl[i] = (lD[i] - lA[i]) / Math.max(lD[i], 0.12); }
      // how crowded the dark pixels are nearby: beard, stubble and hairline are texture, not blemishes
      const darkLo = (kk: number) => Math.max(0.05, 2.2 * kk / 1.8 * ml);

      const mr = mad(dr, skin), ml = mad(dl, skin);
      let hole = new Uint8Array(N * N), found = 0, k = 1.8;
      for (let attempt = 0; attempt < 3; attempt++, k *= 1.4) {
        const spot = new Uint8Array(N * N);
        const lo = darkLo(k), crowd = new Float32Array(N * N);
        for (let i = 0; i < crowd.length; i++) crowd[i] = skin[i] && dl[i] > lo ? 1 : 0;
        const density = box(crowd, N, N, Math.max(3, Math.round(fw * 0.05)));
        found = blobs(dr, skin, Math.max(0.022, k * mr), Math.max(0.013, 0.55 * k * mr), fw * 0.11, spot)
              + blobs(dl, skin, Math.max(0.075, 3.2 * k / 1.8 * ml), lo, fw * 0.06, spot, density);
        const sf = new Float32Array(N * N); for (let i = 0; i < sf.length; i++) sf[i] = spot[i];
        const grown = box(sf, N, N, Math.max(2, Math.round(fw * 0.009)));
        let area = 0; hole = new Uint8Array(N * N);
        for (let i = 0; i < hole.length; i++) if (grown[i] > 0) { hole[i] = 1; area++; }
        if (area < skinCount * 0.22) break; // too much of the face flagged: be stricter and try again
      }
      if (!found) break;
      faceSpots += found;

      const image = new Uint8Array(3 * N * N), mask = new Uint8Array(N * N);
      for (let i = 0; i < 3 * N * N; i++) image[i] = Math.round(cur[i]);
      for (let i = 0; i < N * N; i++) mask[i] = hole[i] ? 0 : 255;
      const res = await sess.run({ image: new ort.Tensor('uint8', image, [1, 3, N, N]), mask: new ort.Tensor('uint8', mask, [1, 1, N, N]) });
      const out = res[sess.outputNames[0]].data as Uint8Array;
      const hf = new Float32Array(N * N); for (let i = 0; i < hf.length; i++) hf[i] = hole[i];
      const feather = box(hf, N, N, 2);
      for (let i = 0; i < N * N; i++) {
        const fe = Math.min(1, feather[i] * 1.6);
        if (fe > 0) for (let ch = 0; ch < 3; ch++) { const j = ch * N * N + i; cur[j] += (out[j] - cur[j]) * fe; }
      }
    }
    if (!faceSpots) continue;
    spots += faceSpots;
    const delta = new Float32Array(3 * N * N);
    for (let i = 0; i < N * N; i++) for (let ch = 0; ch < 3; ch++) delta[ch * N * N + i] = (cur[ch * N * N + i] - px[i * 4 + ch]) / 255;
    // write into the full-frame delta, bilinear, square-root companded for precision near zero
    for (let y = 0; y < r.h; y++) {
      const fy = Math.min(N - 1.001, Math.max(0, (y + 0.5) / r.h * N - 0.5)), y0 = fy | 0, ty = fy - y0;
      for (let x = 0; x < r.w; x++) {
        const fx = Math.min(N - 1.001, Math.max(0, (x + 0.5) / r.w * N - 0.5)), x0 = fx | 0, tx = fx - x0;
        const i00 = y0 * N + x0, o = ((r.y + y) * W + r.x + x) * 4;
        for (let ch = 0; ch < 3; ch++) {
          const b = ch * N * N + i00;
          const d = (delta[b] * (1 - tx) + delta[b + 1] * tx) * (1 - ty) + (delta[b + N] * (1 - tx) + delta[b + N + 1] * tx) * ty;
          if (d !== 0) heal[o + ch] = Math.max(0, Math.min(255, Math.round(128 + 127 * Math.sign(d) * Math.sqrt(Math.abs(d)))));
        }
      }
    }
  }
  return spots ? { data: heal, w: W, h: H, spots } : null;
}

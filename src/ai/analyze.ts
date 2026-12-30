import { FilesetResolver, FaceLandmarker, ImageSegmenter } from '@mediapipe/tasks-vision';
import * as ort from 'onnxruntime-web/wasm';

export interface Pt { x: number; y: number; }
export interface Mask { data: Float32Array; w: number; h: number; }
export interface Analysis {
  faces: Pt[][];          // 478 landmarks per face, normalised 0..1
  skin: Mask | null;      // skin confidence (face + body)
  person: Mask | null;    // coarse person confidence, fallback matte
  faceSkin: Mask | null;  // face skin only; finds faces the landmark model misses (profiles, sunglasses)
  matte: Mask | null;     // fine alpha matte, filled in when a background tool is used
  hair: Mask | null;      // hair from the segmenter, protected during mark removal
  heals: Partial<Record<string, { data: Uint8Array; w: number; h: number; spots: number } | null>>; // mark-removal result per level
}

let landmarker: FaceLandmarker | null = null;
let segmenter: ImageSegmenter | null = null;
let matting: ort.InferenceSession | null = null;
let visionReady: Promise<void> | null = null;

async function create<T>(make: (delegate: 'GPU' | 'CPU') => Promise<T>): Promise<T> {
  try { return await make('GPU'); } catch { return await make('CPU'); }
}

function initVision(): Promise<void> {
  if (!visionReady) visionReady = (async () => {
    const fileset = await FilesetResolver.forVisionTasks('/mp');
    landmarker = await create(d => FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: '/models/face_landmarker.task', delegate: d },
      runningMode: 'IMAGE', numFaces: 8, minFaceDetectionConfidence: 0.4,
    }));
    segmenter = await create(d => ImageSegmenter.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: '/models/selfie_multiclass.tflite', delegate: d },
      runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false,
    }));
  })();
  return visionReady;
}

/** Finds faces and skin. `src` should be a canvas no larger than about 2000px on its long edge. */
export async function analyze(src: HTMLCanvasElement): Promise<Analysis> {
  await initVision();
  const faces: Pt[][] = [];
  try {
    const r = landmarker!.detect(src);
    for (const f of r.faceLandmarks) if (f.length >= 468) faces.push(f.map(p => ({ x: p.x, y: p.y })));
  } catch (e) { console.warn('face detection failed', e); }

  let skin: Mask | null = null, person: Mask | null = null, faceSkin: Mask | null = null, hair: Mask | null = null;
  try {
    const r = segmenter!.segment(src);
    const cm = r.confidenceMasks;
    if (cm && cm.length >= 6) {
      // 0 background, 1 hair, 2 body skin, 3 face skin, 4 clothes, 5 accessories
      const w = cm[0].width, h = cm[0].height;
      const bg = cm[0].getAsFloat32Array(), body = cm[2].getAsFloat32Array(), face = cm[3].getAsFloat32Array();
      const s = new Float32Array(w * h), p = new Float32Array(w * h);
      for (let i = 0; i < s.length; i++) { s[i] = Math.min(1, body[i] + face[i]); p[i] = 1 - bg[i]; }
      skin = { data: s, w, h }; person = { data: p, w, h }; faceSkin = { data: Float32Array.from(face), w, h }; hair = { data: Float32Array.from(cm[1].getAsFloat32Array()), w, h };
    }
    r.close();
  } catch (e) { console.warn('segmentation failed', e); }
  faces.sort((p, q) => p[1].x - q[1].x); // left to right, so Person 1 is the leftmost face
  return { faces, skin, person, faceSkin, hair, heals: {}, matte: null };
}

/** One place that configures ONNX Runtime Web for every model. */
export function ortSession(url: string): Promise<ort.InferenceSession> {
  ort.env.wasm.wasmPaths = '/ort/'; // separate runtime files, so worker threads do not load the app bundle
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  return ort.InferenceSession.create(url, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
}

/** Portrait matting (MODNet). Slower than analyze(), so it only runs when a background tool needs it. */
export async function computeMatte(src: HTMLCanvasElement): Promise<Mask> {
  matting ??= await ortSession('/models/modnet.onnx');
  // model wants the short side near 512 and both sides divisible by 32
  const scale = 512 / Math.min(src.width, src.height);
  const w = Math.max(32, Math.round(src.width * scale / 32) * 32);
  const h = Math.max(32, Math.round(src.height * scale / 32) * 32);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const n = w * h, input = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    input[i] = px[i * 4] / 127.5 - 1;
    input[n + i] = px[i * 4 + 1] / 127.5 - 1;
    input[2 * n + i] = px[i * 4 + 2] / 127.5 - 1;
  }
  const out = await matting.run({ [matting.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, h, w]) });
  const t = out[matting.outputNames[0]];
  return { data: t.data as Float32Array, w: t.dims[3], h: t.dims[2] };
}

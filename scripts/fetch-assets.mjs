// Runs before every build: puts the AI runtime and model files into public/ so the app serves them itself.
import { mkdir, copyFile, stat, writeFile } from 'node:fs/promises';

const MODELS = {
  'face_landmarker.task': 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  'selfie_multiclass.tflite': 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite',
  'modnet.onnx': 'https://huggingface.co/Xenova/modnet/resolve/main/onnx/model.onnx',
};
// Optional: only used to pre-select groups of people. The app works without it. face-lens by snakajima, CC BY 4.0.
const OPTIONAL = {
  'face_lens.onnx': 'https://huggingface.co/snakajima/face-lens/resolve/main/student.onnx',
  'face_lens_ATTRIBUTION.csv': 'https://huggingface.co/snakajima/face-lens/resolve/main/ATTRIBUTION.csv',
};
const MIN_BYTES = 1_000_000;
const exists = async p => { try { return (await stat(p)).size > MIN_BYTES; } catch { return false; } };

await mkdir('public/models', { recursive: true });
await mkdir('public/mp', { recursive: true });
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm', 'vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm'])
  await copyFile(`node_modules/@mediapipe/tasks-vision/wasm/${f}`, `public/mp/${f}`);

await mkdir('public/ort', { recursive: true });
for (const f of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'])
  await copyFile(`node_modules/onnxruntime-web/dist/${f}`, `public/ort/${f}`);

for (const [name, url] of Object.entries(MODELS)) {
  const dest = `public/models/${name}`;
  if (await exists(dest)) { console.log('have', name); continue; }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not download ${name}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < MIN_BYTES) throw new Error(`${name} looks truncated (${buf.length} bytes)`);
  await writeFile(dest, buf); console.log('downloaded', name, buf.length);
}

for (const [name, url] of Object.entries(OPTIONAL)) {
  const dest = `public/models/${name}`, min = name.endsWith('.onnx') ? MIN_BYTES : 100;
  try {
    if ((await stat(dest).catch(() => null))?.size > min) { console.log('have', name); continue; }
    let buf = null;
    for (let attempt = 0; attempt < 3 && !buf; attempt++) {
      const res = await fetch(url);
      if (res.ok) { const b = Buffer.from(await res.arrayBuffer()); if (b.length > min) buf = b; }
      if (!buf) await new Promise(r => setTimeout(r, 4000));
    }
    if (!buf) throw new Error('download failed');
    await writeFile(dest, buf); console.log('downloaded', name, buf.length);
  } catch (e) { console.warn(`skipped optional ${name}: ${e.message}`); }
}

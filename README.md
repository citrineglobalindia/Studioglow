# StudioShark Retouch

Portrait retouching that runs entirely in the browser. Photos are never uploaded.

- Skin: AI blemish healing (detect, then inpaint), even skin tone, smoothing that keeps texture, dark circles, teeth, eyes
- Face shape: slim, jawline, chin, nose, eye size, lips, smile
- Colour: exposure, contrast, highlights, shadows, warmth, tint, saturation, vibrance, sharpen
- Background: remove, solid colour, blur, replace with an image
- Looks (presets), copy edits to all photos, batch export as a zip

HEIC photos are decoded in the browser with `heic-to` (libheif, LGPL-3.0), loaded only when a HEIC file is added.

## Run

    npm install
    npm run dev

`npm run build` downloads the four AI models into `public/models` and copies the runtime files from `node_modules`, then builds to `dist`.

## How it works

- `src/ai/analyze.ts` finds faces (MediaPipe Face Landmarker), skin (MediaPipe selfie multiclass segmenter) and the background matte (MODNet through ONNX Runtime Web). All three models are Apache-2.0.
- `src/ai/heal.ts` heals blemishes: per-face anomaly detection with hysteresis and shape filtering, then MI-GAN inpainting (MIT) on a 512px face crop, run twice. The result is stored as a delta image the renderer adds at any strength.
- `src/ai/masks.ts` turns landmarks into region masks and liquify warps.
- `src/engine/renderer.ts` is the WebGL2 pipeline: warp, frequency separation, skin retouch, colour, background.
- `src/main.ts` is the editor.

The site must be served with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` (see `vercel.json`) so background matting can use several threads.

## Deploy

Pushes to `main` deploy automatically to https://studioshark-retouch.vercel.app through the connected Vercel project.

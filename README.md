# StudioShark Retouch

Portrait retouching that runs entirely in the browser. Photos are never uploaded.

- Skin: smoothing that keeps texture, blemishes, dark circles, teeth, eyes
- Face shape: slim, jawline, chin, nose, eye size, lips, smile
- Colour: exposure, contrast, highlights, shadows, warmth, tint, saturation, vibrance, sharpen
- Background: remove, solid colour, blur, replace with an image
- Looks (presets), copy edits to all photos, batch export as a zip

## Run

    npm install
    npm run dev

`npm run build` downloads the three AI models into `public/models` and copies the runtime files from `node_modules`, then builds to `dist`.

## How it works

- `src/ai/analyze.ts` finds faces (MediaPipe Face Landmarker), skin (MediaPipe selfie multiclass segmenter) and the background matte (MODNet through ONNX Runtime Web). All three models are Apache-2.0.
- `src/ai/masks.ts` turns landmarks into region masks and liquify warps.
- `src/engine/renderer.ts` is the WebGL2 pipeline: warp, frequency separation, skin retouch, colour, background.
- `src/main.ts` is the editor.

The site must be served with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` (see `vercel.json`) so background matting can use several threads.

## Deploy

Pushes to `main` deploy automatically to https://studioshark-retouch.vercel.app through the connected Vercel project.

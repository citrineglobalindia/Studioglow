# StudioShark Retouch

Portrait retouching that runs entirely in the browser. Photos are never uploaded.

- Skin: Remove face marks at three levels (Normal, Medium, Deep) with beard, hairline, ears, lips and nose shape protected; even skin tone, smoothing that keeps texture, dark circles, teeth, eyes
- Face shape: slim, jawline, chin, nose, eye size, lips, smile
- Colour: exposure, contrast, highlights, shadows, warmth, tint, saturation, vibrance, sharpen
- Background: remove, solid colour, blur, replace with an image
- Looks (presets), copy edits to all photos, batch export as a zip

HEIC photos are decoded in the browser with `heic-to` (libheif, LGPL-3.0), loaded only when a HEIC file is added.

## Run

    npm install
    npm run dev

`npm run build` downloads the three AI models into `public/models` and copies the runtime files from `node_modules`, then builds to `dist`.

## How it works

- `src/ai/analyze.ts` finds faces (MediaPipe Face Landmarker), skin (MediaPipe selfie multiclass segmenter) and the background matte (MODNet through ONNX Runtime Web). All three models are Apache-2.0.
- `src/ai/heal.ts` removes face marks. Detection: per-face anomaly detection (hysteresis, shape filter), a protection map (hair and beard by texture and darkness, hair segmentation, shape edges, lips) and an island test (a mark must sit inside even, open skin). Large faces are processed in full-resolution tiles so small marks are not lost. Fill: a healing-brush fill, with tone solved as a membrane between the surrounding skin tones and texture transplanted from the calmest matching patch nearby; nothing is generated. The same fill powers "Pick marks by hand", with per-stroke undo. Set `window.__HEAL_DEBUG = []` before loading a photo to collect the masks for inspection.
- `src/ai/masks.ts` turns landmarks into region masks and liquify warps.
- `src/engine/renderer.ts` is the WebGL2 pipeline: warp, frequency separation, skin retouch, colour, background.
- `src/main.ts` is the editor.

The site must be served with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` (see `vercel.json`) so background matting can use several threads.

## Deploy

Pushes to `main` deploy automatically to https://studioshark-retouch.vercel.app through the connected Vercel project.

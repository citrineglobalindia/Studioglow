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

### Portrait retouching controls

- **Blemish removal**: the Off / Normal / Medium / Deep level, plus *Freckles and dark dots* and *Acne and red marks*
  sliders (how obvious that kind of mark must be before it is touched; 0 leaves it alone), *Remove moles* (also takes
  large and very dark marks) and *Protect beard and stubble*. Each combination is computed once per photo and cached.
- **Face refinement**: *Overall strength* scales every skin retouch. *Reduce face shine* lowers skin that is both
  brighter than the face's broad tone and washed out towards white, so ordinary lighting is kept. *Eye bags* and
  *Dark circles* work in the under-eye band and skip anything far from the local skin tone (glasses rims, lashes).
  *Lip lines and flakes* smooths inside the lip outline with the edge-keeping layer.
- **Facial wrinkles** (forehead and frown, crow's feet, smile lines): the skin is "closed" (largest value, then
  smallest, over a window of about 1.4% of the face width), which fills narrow dark lines; the gap between that and
  the skin is the line, and it is lifted. Lines that differ in colour from skin, are much darker than it, or sit by a
  glasses frame are left alone. Regions come from a second landmark mask (`data2` in `buildRegionMask`).

### Layout and per-person editing

- Presets with live preview tiles on the left, the photo in the middle, the filmstrip along the bottom, and the
  Portrait retouching panel on the right (master slider, then Blemish removal, Skin retouching, Facial reshape,
  Teeth, Eyes, Colour, Background; Save preset / Sync / Reset pinned at the bottom).
- With two or more faces the panel shows **All / Person 1 / Person 2 …** (left to right). `Photo.per` holds what
  differs for one person; a change under All replaces individual choices for that setting. `buildFaceMap` assigns
  each pixel to its nearest face, the shaders read that person's amounts from `u_p0..u_p4`, mark removal is computed
  once per distinct choice and stitched by the same map (`mixHeals`), and `buildWarps` takes one settings object per face.
- The mark-removal slider *Freckles and acne* runs through the levels: 1–35 Normal, 36–70 Medium, 71–100 Deep.
- Eight wrinkle regions (forehead, eleven lines, eye, nasal, smile, cheek, marionette, perioral), *Nostril clean-up*
  and *Double chin* (lifts what hangs below a fixed jaw line).

Group chips (Female, Male, Child, Elderly) come from the optional face-lens model (snakajima, CC BY 4.0), loaded only for photos with several people; faces without landmarks get a Person chip too. Makeup: lip colour and blush.

What Evoto has and where StudioShark stands: `docs/EVOTO_REFERENCE.md`.

### Camera RAW

Sony ARW and other RAW files (CR2, CR3, NEF, DNG, RAF, ORF, RW2, PEF) are developed in the browser with LibRaw
(`libraw-wasm`; LibRaw itself is LGPL-2.1 / CDDL) using the camera's white balance, 8-bit sRGB, then edited like any
photo. The decoder is loaded only when a RAW file is opened.

## Deploy

Pushes to `main` deploy automatically to https://studioshark-retouch.vercel.app through the connected Vercel project.

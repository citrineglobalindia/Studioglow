# Evoto feature reference and StudioShark status

Taken from the Evoto desktop app on 30 Dec 2026 (Edit view). Status: **Done**, **Basic** (works, simpler than
Evoto's), **Not built**. "Needs a model" means it cannot be done well with the two models StudioShark runs today
(face landmarks and a 6-class person segmenter) and waits for the face/body parsing model we plan to train.

## Workspace

| Evoto | StudioShark |
|---|---|
| Presets pane on the left with preview tiles (Recommended / My Presets) | Done: built-in and saved looks as live tiles of the current photo. No categories or store. |
| Photo in the middle, Fit / 1:1 / zoom %, before-after | Done: Fit / 100%, scroll zoom, Compare divider, Hold for original |
| Filmstrip along the bottom, rating stars, flags, filters | Basic: filmstrip with add / remove. No ratings, flags or filters. |
| Tool panel on the right, Save Preset and Sync at the bottom | Done: Save preset, Sync, Reset |
| Library view (import, folders) | Not built |
| Top tools: Hand, Liquify brush, Healing tool, Matte refinement, undo history | Basic: pan, pick-marks-by-hand healing brush with undo. No liquify brush, matte brush or history. |
| Export dialog | Basic: JPEG, PNG for cut-outs, zip for batches; long edge capped at 6000 px |

## Right-rail tabs

| Tab | StudioShark |
|---|---|
| AI Color Adjustments | Not built |
| Color Adjustments | Basic: exposure, contrast, highlights, shadows, warmth, tint, saturation, vibrance, sharpen. Contents of Evoto's tab not yet surveyed. |
| Masking | Not built |
| Portrait Retouching | See below |
| Background Adjustments | Basic: remove, colour, blur, replace with an image. Contents of Evoto's tab not yet surveyed. |
| Clothes & Accessories Adjustments | Not built (needs a model) |
| Pets, Crop, and the remaining four tabs | Not built; not yet surveyed |

## Portrait Retouching

| Evoto | StudioShark |
|---|---|
| Female / Male / Child / Elderly Female / Elderly Male | Basic: group chips appear when a photo has several people; groups are guessed by the face-lens model and can be wrong |
| Indiv. / All | Done: All and one chip per person, including faces in profile or sunglasses |
| Master Slider | Done |

### Blemish Removal

| Evoto | StudioShark |
|---|---|
| Freckles & Acne, with Freckles and Acne | Done (levels Normal / Medium / Deep along the slider) |
| Face Mole Removal | Done |
| Reduce Face Shine | Done |
| Dark Circles | Done |
| Eye Bags (with Lower Eyelids) | Basic: one slider |
| Remove Glasses Glare | Not built: two attempts either did nothing or touched the frame. Needs a model. |
| Nostril Cleanup | Basic |
| Lip Wrinkles & Flakes | Done |
| Double Chin (with sub-controls) | Basic: one slider, not yet tried on a real double chin |
| Beard Protection | Done |
| Forehead, Eleven Lines, Eye, Nasal, Cheek, Marionette, Perioral wrinkles | Done for narrow lines; lines touching the eyebrows are left |
| Smile Line, left and right | Basic: one slider for both sides |
| Body Blemishes, Neck Wrinkles, Armpit Touch-up, Stretch Marks, Tattoos | Not built (needs a model) |

### Skin Retouching

| Evoto | StudioShark |
|---|---|
| Even (Dodge & Burn) | Basic: Even skin tone |
| Sculpt (Dodge & Burn) | Not built |
| Textured Smoothing, Skin Softening | Basic: Skin softening with Keep texture |
| Frequency Separation | Not built as a control (used inside the engine) |
| Body Skin: Even, Frequency Separation | Not built |

### Facial Reshape

| Evoto | StudioShark |
|---|---|
| Head Pose up / down | Not built (needs a model) |
| Face Shape: Face, Temple, Cheekbones, Jaw (each left / right), Face Size, V-Shape, Jaw Length, Face Width (left / right), Chin Taper, Chin Length, Chin Shape, Symmetrize | Basic: Face width, Jaw, Chin length |
| Face Ratio, Eyebrows, Eyes, Nose, Mouth tabs | Basic: Nose width, Eye size, Lip fullness, Smile. Contents of Evoto's tabs not yet surveyed. |

### Other sections

| Evoto | StudioShark |
|---|---|
| Facial Expression | Basic: Smile. Contents not yet surveyed. |
| Teeth | Basic: Whiten teeth. Contents not yet surveyed. |
| Eyes | Basic: Brighten eyes. Contents not yet surveyed. |
| Makeup | Basic: Lip colour, Blush. Contents not yet surveyed. |
| Hair, Hands, Full Body Reshape, Feet | Not built (needs a model) |
| AI Lab: Belly Slimming, Strong Glare Removal, Face Shadow Removal, Golden Blonde Hair, Nail Touch-Up, Liquify Background Repair | Not built (generative models) |

## Credits

Grouping of people uses face-lens by snakajima, CC BY 4.0 (`public/models/face_lens_ATTRIBUTION.csv`).

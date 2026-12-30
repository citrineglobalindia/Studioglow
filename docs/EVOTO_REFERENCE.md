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
| Opens camera RAW | Done: Sony ARW and other RAW files are developed in the browser (8-bit, camera white balance; no RAW exposure recovery) |
| Export dialog | Basic: JPEG, PNG for cut-outs, zip for batches; long edge capped at 6000 px |

## Right-rail tabs

Every tab was opened in the app. Tabs marked "top only" are long lists whose lower sections were not read.

| Tab | What Evoto has | StudioShark |
|---|---|---|
| AI Color Adjustments | Histogram with camera data; Real-Time Color Adjustments switch; AI Color Tools: Auto Color Corrections, Multi-Image Consistency (Overall Color, Background Color match); AI Style: Color Looks, Color Match, Train Your AI Look, Recommended / My Looks | Not built |
| Color Adjustments (top only) | Histogram; Profile (Standard …); Filters; Basic: White Balance preset, eyedropper, Temp, Tint; further sections below | Basic: exposure, contrast, highlights, shadows, warmth, tint, saturation, vibrance, sharpen. No histogram, profiles, filters or eyedropper. |
| Masking | Person / Pets / Background / Custom masks; per-person masks (All, P1, P2); Create Mask, Entire Person, Feather; colour adjustments inside the mask | Not built (per-person selection exists for retouching only) |
| Portrait Retouching | See below | See below |
| Background Adjustments (top only) | Solid Backdrop Refinement: Distractions Removal, Clean Backdrop, Unify Lighting, Color Banding Removal; Background Refinement: Grass Fill, Background Enhancement; Backdrop Changer; Sky Replacement; AI Lab: Smart Removal, People Removal, more | Basic: remove, solid colour, blur, replace with an image. The rest is not built (generative models). |
| Clothes & Accessories Adjustments | Groups (All, Female, Male, Child, Elderly); De-wrinkle Clothing (Amount, Fine, Deep); De-blemish Clothing: Lint Removal, Sweat Stain Removal, Clothing Edge Smoothing, Moiré Removal; AI Lab | Not built (needs a model) |
| Pet Retouching | Leash Removal, Stray Fur Removal; Eyes: Eye Lightening, Eye Color Enhancement (left / right); Catchlights (General, Indoors, Outdoors) | Not built |
| Crop & Rotate | Crop ratio, grid; Expand; AI Locate (Subject, Face), Person Auto Alignment (vertical, horizontal eye); Rotate, flip, AI Horizontal Correction, Angle | Not built |
| Creative Effects | AI Lens Blur, Glow Effect, Post-Crop Vignetting; AI Lab: Old Photo Restoration, Detail Enhance | Basic: background blur only |
| Tethered Shooting | Wired / wireless camera tethering, import settings | Not built (a browser app cannot tether a camera this way) |
| Auto Import & Export | Watched folders, presets per folder, automatic export | Not built |
| Last tab (star icon) | Not read | — |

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
| Neck Wrinkles | Basic: fills narrow lines under the chin; not yet tried on a wrinkled neck |
| Body Blemishes, Armpit Touch-up, Stretch Marks, Tattoos | Not built (needs a model) |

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

## Panel parity (30 Dec 2026)

The Portrait retouching panel now lists every Evoto section and sub-control in Evoto's order. Controls StudioShark
cannot do yet are shown greyed out. Added in this pass: Skin softening, Cheekbones, Face size, V-shape, Teeth flaws
removal, Eye white enhance, Red eye removal. Left / right split sliders, style thumbnails (Smile generation,
Catchlights, Makeup suite) and everything under Hair, Hands, Full body reshape, Feet and AI Lab are greyed out.

## Side-by-side checks against Evoto

Same photo in both apps, Evoto's 3000 px trial preview against StudioShark's preview.

| Date | Photo | Control (Evoto value) | Evoto | StudioShark | Status |
|---|---|---|---|---|---|
| 30 Dec 2026 | DSC09976.ARW, bride | Freckles & Acne (98) | No visible change on made-up skin | No visible change | Matches |
| 30 Dec 2026 | DSC09976.ARW, bride | Face Mole Removal (on) | Removes the mole beside the mouth; also fades the bindi | Keeps the bindi (intended); does **not** remove that mole, which sits at the edge of the face where marks are not yet searched; Pick marks by hand removes it | Open |
| 30 Dec 2026 | DSC09976.ARW, bride | Reduce Face Shine (98) | Forehead, nose and cheek highlights clearly lower, skin colour kept | Retuned stronger after this check; close on the forehead, slightly greyer on the nose | Close |
| 30 Dec 2026 | DSC09976.ARW, bride | Dark Circles (98), Eye Bags (93) | Subtle | Subtle | Close |
| 30 Dec 2026 | DSC09976.ARW | RAW rendering | Lighter, more neutral | Now developed with the sRGB tone curve and a 1.2 lift: brightness is close, skin is still pinker and more saturated | Close |
| 30 Dec 2026 | DSC09976.ARW, bride | Even (Dodge & Burn) (98) | Evens blotches, blush kept | Was removing the blush; redness pull reduced so the blush stays | Close |
| 30 Dec 2026 | DSC09976.ARW, bride | Textured Smoothing (98) | Light smoothing, texture kept | Light smoothing, texture kept | Close |
| 30 Dec 2026 | DSC09976.ARW, bride | Skin Softening (98) | Stronger smoothing | Stronger smoothing | Close |

Still to check: every wrinkle slider, Facial reshape, Teeth, Eyes, Makeup. "Close" is judged by eye at preview size, not measured.

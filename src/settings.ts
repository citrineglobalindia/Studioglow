export type Marks = 'off' | 'normal' | 'medium' | 'deep';
export type BgMode = 'none' | 'remove' | 'color' | 'blur' | 'image';

export interface Settings {
  // skin
  master: number; marks: Marks; freckles: number; acne: number; moles: boolean; beardProtect: boolean;
  shine: number; eyeBags: number; lipLines: number; foreheadWrinkles: number; crowsFeet: number; smileLines: number;
  smooth: number; texture: number; evenTone: number; darkCircles: number; teeth: number; eyes: number;
  // face shape
  slim: number; jaw: number; chin: number; nose: number; eyeSize: number; lips: number; smile: number;
  // colour
  exposure: number; contrast: number; highlights: number; shadows: number;
  temp: number; tint: number; saturation: number; vibrance: number; sharpen: number;
  // background
  bgMode: BgMode; bgColor: string; bgBlur: number;
}

export const DEFAULTS: Settings = {
  master: 100, marks: 'off', freckles: 100, acne: 100, moles: false, beardProtect: true,
  shine: 0, eyeBags: 0, lipLines: 0, foreheadWrinkles: 0, crowsFeet: 0, smileLines: 0,
  smooth: 0, texture: 70, evenTone: 0, darkCircles: 0, teeth: 0, eyes: 0,
  slim: 0, jaw: 0, chin: 0, nose: 0, eyeSize: 0, lips: 0, smile: 0,
  exposure: 0, contrast: 0, highlights: 0, shadows: 0,
  temp: 0, tint: 0, saturation: 0, vibrance: 0, sharpen: 0,
  bgMode: 'none', bgColor: '#ffffff', bgBlur: 50,
};

export interface SliderDef { key: keyof Settings; label: string; min: number; max: number; }
export interface Group { id: string; title: string; sliders: SliderDef[]; }

export const GROUPS: Group[] = [
  { id: 'skin', title: 'Blemish removal', sliders: [
    { key: 'freckles', label: 'Freckles and dark dots', min: 0, max: 100 },
    { key: 'acne', label: 'Acne and red marks', min: 0, max: 100 },
  ]},
  { id: 'refine', title: 'Face refinement', sliders: [
    { key: 'master', label: 'Overall strength', min: 0, max: 100 },
    { key: 'shine', label: 'Reduce face shine', min: 0, max: 100 },
    { key: 'darkCircles', label: 'Dark circles', min: 0, max: 100 },
    { key: 'eyeBags', label: 'Eye bags', min: 0, max: 100 },
    { key: 'lipLines', label: 'Lip lines and flakes', min: 0, max: 100 },
    { key: 'smooth', label: 'Smooth skin', min: 0, max: 100 },
    { key: 'texture', label: 'Keep texture', min: 0, max: 100 },
    { key: 'evenTone', label: 'Even skin tone', min: 0, max: 100 },
    { key: 'teeth', label: 'Whiten teeth', min: 0, max: 100 },
    { key: 'eyes', label: 'Brighten eyes', min: 0, max: 100 },
  ]},
  { id: 'wrinkles', title: 'Facial wrinkles', sliders: [
    { key: 'foreheadWrinkles', label: 'Forehead and frown lines', min: 0, max: 100 },
    { key: 'crowsFeet', label: "Crow's feet", min: 0, max: 100 },
    { key: 'smileLines', label: 'Smile lines', min: 0, max: 100 },
  ]},
  { id: 'face', title: 'Face shape', sliders: [
    { key: 'slim', label: 'Slim face', min: -100, max: 100 },
    { key: 'jaw', label: 'Jawline', min: -100, max: 100 },
    { key: 'chin', label: 'Chin length', min: -100, max: 100 },
    { key: 'nose', label: 'Nose width', min: -100, max: 100 },
    { key: 'eyeSize', label: 'Eye size', min: -100, max: 100 },
    { key: 'lips', label: 'Lip fullness', min: -100, max: 100 },
    { key: 'smile', label: 'Smile', min: -100, max: 100 },
  ]},
  { id: 'colour', title: 'Colour', sliders: [
    { key: 'exposure', label: 'Exposure', min: -100, max: 100 },
    { key: 'contrast', label: 'Contrast', min: -100, max: 100 },
    { key: 'highlights', label: 'Highlights', min: -100, max: 100 },
    { key: 'shadows', label: 'Shadows', min: -100, max: 100 },
    { key: 'temp', label: 'Warmth', min: -100, max: 100 },
    { key: 'tint', label: 'Tint', min: -100, max: 100 },
    { key: 'saturation', label: 'Saturation', min: -100, max: 100 },
    { key: 'vibrance', label: 'Vibrance', min: -100, max: 100 },
    { key: 'sharpen', label: 'Sharpen', min: 0, max: 100 },
  ]},
];

export interface Preset { name: string; builtin?: boolean; values: Partial<Settings>; }

export const BUILTIN_PRESETS: Preset[] = [
  { name: 'Natural clean-up', builtin: true, values: { marks: 'normal', smooth: 35, texture: 85, evenTone: 40, darkCircles: 30, teeth: 20, eyes: 15 } },
  { name: 'Studio headshot', builtin: true, values: { marks: 'medium', shine: 30, eyeBags: 25, foreheadWrinkles: 30, smooth: 50, texture: 75, evenTone: 60, darkCircles: 45, teeth: 35, eyes: 30, contrast: 8, sharpen: 20, slim: 8 } },
  { name: 'Wedding glow', builtin: true, values: { marks: 'medium', shine: 40, eyeBags: 35, foreheadWrinkles: 40, crowsFeet: 30, smileLines: 25, lipLines: 30, smooth: 60, texture: 65, evenTone: 70, darkCircles: 50, teeth: 40, eyes: 35, exposure: 6, temp: 10, vibrance: 15, shadows: 12, highlights: -10 } },
  { name: 'Soft matte', builtin: true, values: { marks: 'medium', smooth: 45, texture: 70, evenTone: 50, darkCircles: 40, contrast: -12, shadows: 20, saturation: -10, temp: 4 } },
];

const KEY = 'studioshark.presets.v1';
export function loadUserPresets(): Preset[] {
  try { const r = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(r) ? r : []; } catch { return []; }
}
export function saveUserPresets(p: Preset[]) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage unavailable: presets last for this session only */ }
}

/** A preset replaces every retouch value; anything it does not mention goes back to default. Background choice is kept. */
export function applyPreset(current: Settings, p: Preset): Settings {
  const keep = { bgMode: current.bgMode, bgColor: current.bgColor, bgBlur: current.bgBlur };
  const s = { ...DEFAULTS, ...keep, ...p.values };
  if (!['off', 'normal', 'medium', 'deep'].includes(s.marks)) s.marks = 'off'; // presets saved before mark levels existed
  return s;
}

export function isEdited(s: Settings): boolean {
  return (Object.keys(DEFAULTS) as (keyof Settings)[]).some(k => s[k] !== DEFAULTS[k]);
}

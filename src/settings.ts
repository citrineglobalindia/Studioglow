export type BgMode = 'none' | 'remove' | 'color' | 'blur' | 'image';

export interface Settings {
  // skin
  smooth: number; texture: number; blemish: number; evenTone: number; darkCircles: number; teeth: number; eyes: number;
  // face shape
  slim: number; jaw: number; chin: number; nose: number; eyeSize: number; lips: number; smile: number;
  // colour
  exposure: number; contrast: number; highlights: number; shadows: number;
  temp: number; tint: number; saturation: number; vibrance: number; sharpen: number;
  // background
  bgMode: BgMode; bgColor: string; bgBlur: number;
}

export const DEFAULTS: Settings = {
  smooth: 0, texture: 70, blemish: 0, evenTone: 0, darkCircles: 0, teeth: 0, eyes: 0,
  slim: 0, jaw: 0, chin: 0, nose: 0, eyeSize: 0, lips: 0, smile: 0,
  exposure: 0, contrast: 0, highlights: 0, shadows: 0,
  temp: 0, tint: 0, saturation: 0, vibrance: 0, sharpen: 0,
  bgMode: 'none', bgColor: '#ffffff', bgBlur: 50,
};

export interface SliderDef { key: keyof Settings; label: string; min: number; max: number; }
export interface Group { id: string; title: string; sliders: SliderDef[]; }

export const GROUPS: Group[] = [
  { id: 'skin', title: 'Skin', sliders: [
    { key: 'smooth', label: 'Smooth skin', min: 0, max: 100 },
    { key: 'texture', label: 'Keep texture', min: 0, max: 100 },
    { key: 'blemish', label: 'Remove blemishes', min: 0, max: 100 },
    { key: 'evenTone', label: 'Even skin tone', min: 0, max: 100 },
    { key: 'darkCircles', label: 'Dark circles', min: 0, max: 100 },
    { key: 'teeth', label: 'Whiten teeth', min: 0, max: 100 },
    { key: 'eyes', label: 'Brighten eyes', min: 0, max: 100 },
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
  { name: 'Natural clean-up', builtin: true, values: { smooth: 35, texture: 85, blemish: 70, evenTone: 40, darkCircles: 30, teeth: 20, eyes: 15 } },
  { name: 'Studio headshot', builtin: true, values: { smooth: 50, texture: 75, blemish: 90, evenTone: 60, darkCircles: 45, teeth: 35, eyes: 30, contrast: 8, sharpen: 20, slim: 8 } },
  { name: 'Wedding glow', builtin: true, values: { smooth: 60, texture: 65, blemish: 90, evenTone: 70, darkCircles: 50, teeth: 40, eyes: 35, exposure: 6, temp: 10, vibrance: 15, shadows: 12, highlights: -10 } },
  { name: 'Soft matte', builtin: true, values: { smooth: 45, texture: 70, blemish: 80, evenTone: 50, darkCircles: 40, contrast: -12, shadows: 20, saturation: -10, temp: 4 } },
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
  return { ...DEFAULTS, ...keep, ...p.values };
}

export function isEdited(s: Settings): boolean {
  return (Object.keys(DEFAULTS) as (keyof Settings)[]).some(k => s[k] !== DEFAULTS[k]);
}

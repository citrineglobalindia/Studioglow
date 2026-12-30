export type Marks = 'off' | 'normal' | 'medium' | 'deep';
export type BgMode = 'none' | 'remove' | 'color' | 'blur' | 'image';

export interface Settings {
  // per person
  master: number; marksAmt: number; marks: Marks; freckles: number; acne: number; moles: boolean; beardProtect: boolean;
  shine: number; darkCircles: number; eyeBags: number; nostril: number; lipLines: number; doubleChin: number;
  foreheadWrinkles: number; elevenLines: number; crowsFeet: number; nasalWrinkles: number; smileLines: number; cheekWrinkles: number; marionette: number; perioral: number;
  smooth: number; texture: number; evenTone: number; teeth: number; eyes: number; glare: number; lipColour: number; blush: number; neckWrinkles: number;
  soften: number; faceSize: number; vShape: number; cheekbones: number; teethFlaws: number; eyeWhite: number; redEye: boolean;
  slim: number; jaw: number; chin: number; nose: number; eyeSize: number; lips: number; smile: number;
  // whole photo: colour
  exposure: number; contrast: number; highlights: number; shadows: number;
  temp: number; tint: number; saturation: number; vibrance: number; sharpen: number;
  // whole photo: background
  bgMode: BgMode; bgColor: string; bgBlur: number;
}

export const DEFAULTS: Settings = {
  master: 100, marksAmt: 0, marks: 'off', freckles: 100, acne: 100, moles: false, beardProtect: true,
  shine: 0, darkCircles: 0, eyeBags: 0, nostril: 0, lipLines: 0, doubleChin: 0,
  foreheadWrinkles: 0, elevenLines: 0, crowsFeet: 0, nasalWrinkles: 0, smileLines: 0, cheekWrinkles: 0, marionette: 0, perioral: 0,
  smooth: 0, texture: 70, evenTone: 0, teeth: 0, eyes: 0, glare: 0, lipColour: 0, blush: 0, neckWrinkles: 0,
  soften: 0, faceSize: 0, vShape: 0, cheekbones: 0, teethFlaws: 0, eyeWhite: 0, redEye: false,
  slim: 0, jaw: 0, chin: 0, nose: 0, eyeSize: 0, lips: 0, smile: 0,
  exposure: 0, contrast: 0, highlights: 0, shadows: 0,
  temp: 0, tint: 0, saturation: 0, vibrance: 0, sharpen: 0,
  bgMode: 'none', bgColor: '#ffffff', bgBlur: 50,
};

/** Settings that apply to the whole photo; every other setting can differ from person to person. */
export const PHOTO_KEYS: (keyof Settings)[] = ['exposure', 'contrast', 'highlights', 'shadows', 'temp', 'tint', 'saturation', 'vibrance', 'sharpen', 'bgMode', 'bgColor', 'bgBlur'];

/** The mark-removal slider runs through the three levels: up to 35 Normal, up to 70 Medium, above that Deep. */
export const marksOf = (amt: number): Marks => amt <= 0 ? 'off' : amt <= 35 ? 'normal' : amt <= 70 ? 'medium' : 'deep';
export const MARK_AMOUNT: Record<Marks, number> = { off: 0, normal: 35, medium: 70, deep: 100 };

export interface SliderDef { key: keyof Settings; label: string; min: number; max: number; sub?: boolean; }
export interface ToggleDef { toggle: 'moles' | 'beardProtect' | 'redEye'; label: string; }
/** A control Evoto has that StudioShark cannot do yet: shown switched off so the panel reads the same. */
export interface SoonDef { soon: string; }
export interface Section { title?: string; items: (SliderDef | ToggleDef | SoonDef)[]; }
export interface Group { id: string; title: string; open?: boolean; sections: Section[]; }
const S = (key: keyof Settings, label: string, min = 0, sub = false): SliderDef => ({ key, label, min, max: 100, sub });

const N = (...names: string[]): SoonDef[] => names.map(soon => ({ soon }));

// Sections, order and control names follow Evoto's Portrait Retouching panel (see docs/EVOTO_REFERENCE.md).
export const GROUPS: Group[] = [
  { id: 'blemish', title: 'Blemish removal', open: true, sections: [
    { title: 'Face refinement', items: [
      S('marksAmt', 'Freckles and acne'), S('freckles', 'Freckles', 0, true), S('acne', 'Acne', 0, true),
      { toggle: 'moles', label: 'Face mole removal' },
      S('shine', 'Reduce face shine'), S('darkCircles', 'Dark circles'), S('eyeBags', 'Eye bags'), ...N('Remove glasses glare'), S('nostril', 'Nostril clean-up'),
      S('lipLines', 'Lip wrinkles and flakes'), S('doubleChin', 'Double chin'),
      { toggle: 'beardProtect', label: 'Beard protection' },
    ]},
    { title: 'Facial wrinkles', items: [
      S('foreheadWrinkles', 'Forehead wrinkles'), S('elevenLines', 'Eleven lines'), S('crowsFeet', 'Eye wrinkles'), S('nasalWrinkles', 'Nasal wrinkles'),
      S('smileLines', 'Smile line'), S('cheekWrinkles', 'Cheek wrinkles'), S('marionette', 'Marionette lines'), S('perioral', 'Perioral wrinkles'),
    ]},
    { title: 'Body refinement', items: [...N('Body blemishes'), S('neckWrinkles', 'Neck wrinkles'), ...N('Armpit touch-up', 'Stretch marks', 'Tattoos')] },
  ]},
  { id: 'skin', title: 'Skin retouching', sections: [
    { title: 'Facial skin', items: [S('evenTone', 'Even (dodge and burn)'), ...N('Sculpt (dodge and burn)'), S('smooth', 'Textured smoothing'), S('texture', 'Keep texture', 0, true), ...N('Frequency separation'), S('soften', 'Skin softening')] },
    { title: 'Body skin', items: N('Even (dodge and burn)', 'Frequency separation') },
  ]},
  { id: 'face', title: 'Facial reshape', sections: [
    { title: 'Head pose', items: N('Up / down') },
    { title: 'Face shape', items: [...N('Face', 'Temple'), S('cheekbones', 'Cheekbones', -100), S('jaw', 'Jaw', -100), S('faceSize', 'Face size', -100), S('vShape', 'V-shape', -100), ...N('Jaw length'), S('slim', 'Face width', -100), ...N('Chin taper'), S('chin', 'Chin length', -100), ...N('Chin shape', 'Symmetrize')] },
    { title: 'Eyes', items: [S('eyeSize', 'Eye size', -100)] },
    { title: 'Nose', items: [S('nose', 'Nose width', -100)] },
    { title: 'Mouth', items: [S('lips', 'Lip fullness', -100)] },
  ]},
  { id: 'expression', title: 'Facial expression', sections: [{ items: [...N('Gummy smile'), S('smile', 'Gentle smile', -100), ...N('Smile generation')] }] },
  { id: 'teeth', title: 'Teeth', sections: [{ items: [S('teethFlaws', 'Teeth flaws removal'), S('teeth', 'Teeth whitening'), ...N('Teeth alignment', 'Pretty teeth')] }] },
  { id: 'eyes', title: 'Eyes', sections: [
    { items: [S('eyes', 'Brightness'), ...N('Remove glasses glare'), S('eyeWhite', 'Eye white enhance'), { toggle: 'redEye', label: 'Red eye removal' }, ...N('Eye symmetry')] },
    { title: 'Iris correction', items: N('AI iris correction') },
    { title: 'Catchlights', items: N('Catchlight styles') },
  ]},
  { id: 'makeup', title: 'Makeup', sections: [
    { items: N('Highlights', 'Contour intensity', 'Eyebrow makeup') },
    { title: 'Eye makeup', items: N('Amount') },
    { title: 'Lip makeup', items: [S('lipColour', 'Amount')] },
    { title: 'Styles', items: [S('blush', 'Blush'), ...N('Makeup suite', 'Eyebrows', 'Eyeshadow', 'Eyelashes', 'Eyeliner', 'Contacts', 'Lipstick', 'Contour', 'Face decorations')] },
  ]},
  { id: 'hair', title: 'Hair', sections: [
    { title: 'Hair reshape', items: N('Hair part line', 'Top hair volume', 'Side hair volume', 'Hairline') },
    { title: 'Hair perfection', items: N('Stray hairs removal', 'Smooth hair', 'Hair shine enhancement') },
  ]},
  { id: 'hands', title: 'Hands', sections: [{ items: N('Nail touch-up', 'Even (dodge and burn)', 'Hand vein', 'Hand reshape') }] },
  { id: 'body', title: 'Full body reshape', sections: [
    { title: 'Full body', items: N('AI reshape', 'Head', 'Body', 'Height') },
    { title: 'Upper body', items: N('Upper body length', 'Neck width') },
  ]},
  { id: 'feet', title: 'Feet', sections: [{ items: N('Foot veins') }] },
  { id: 'ailab', title: 'AI Lab', sections: [{ items: N('Belly slimming', 'Strong glare removal', 'Face shadow removal', 'Golden blonde hair', 'Nail touch-up', 'Liquify background repair') }] },
  { id: 'colour', title: 'Colour', sections: [{ items: [
    S('exposure', 'Exposure', -100), S('contrast', 'Contrast', -100), S('highlights', 'Highlights', -100), S('shadows', 'Shadows', -100),
    S('temp', 'Warmth', -100), S('tint', 'Tint', -100), S('saturation', 'Saturation', -100), S('vibrance', 'Vibrance', -100), S('sharpen', 'Sharpen'),
  ]}]},
];

export interface Preset { name: string; builtin?: boolean; values: Partial<Settings>; }

export const BUILTIN_PRESETS: Preset[] = [
  { name: 'Natural clean-up', builtin: true, values: { marks: 'normal', smooth: 35, texture: 85, evenTone: 40, darkCircles: 30, teeth: 20, eyes: 15 } },
  { name: 'Studio headshot', builtin: true, values: { marks: 'medium', shine: 30, eyeBags: 25, foreheadWrinkles: 30, smooth: 50, texture: 75, evenTone: 60, darkCircles: 45, teeth: 35, eyes: 30, contrast: 8, sharpen: 20, slim: 8 } },
  { name: 'Wedding glow', builtin: true, values: { marks: 'medium', shine: 40, eyeBags: 35, foreheadWrinkles: 40, elevenLines: 40, crowsFeet: 30, smileLines: 25, lipLines: 30, smooth: 60, texture: 65, evenTone: 70, darkCircles: 50, teeth: 40, eyes: 35, exposure: 6, temp: 10, vibrance: 15, shadows: 12, highlights: -10 } },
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
  if (p.values.marksAmt === undefined) s.marksAmt = MARK_AMOUNT[s.marks]; else s.marks = marksOf(s.marksAmt);
  return s;
}

export function isEdited(s: Settings): boolean {
  return (Object.keys(DEFAULTS) as (keyof Settings)[]).some(k => s[k] !== DEFAULTS[k]);
}

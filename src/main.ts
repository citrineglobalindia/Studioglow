import './style.css';
import { Zip, ZipPassThrough } from 'fflate';
import { Renderer } from './engine/renderer';
import { analyze, computeMatte, type Analysis } from './ai/analyze';
import { buildRegionMask, buildWarps, faceScale, maskToBytes } from './ai/masks';
import { computeHeal, healStroke, undoStroke, combineHeal, newManual, cleanAmount, type MarkLevel, type Manual } from './ai/heal';
import { DEFAULTS, GROUPS, BUILTIN_PRESETS, loadUserPresets, saveUserPresets, applyPreset, isEdited, type Settings, type Preset, type BgMode, type Marks } from './settings';

const PREVIEW_EDGE = 2000;   // long edge of the working preview
const EXPORT_EDGE = 6000;    // long edge cap for exports

interface Photo { id: number; file: File; name: string; thumb: string; settings: Settings; analysis?: Analysis; w?: number; h?: number; manual?: Manual; }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); Object.assign(e, props); e.append(...kids); return e;
}

const photos: Photo[] = [];
let current: Photo | null = null;
let renderer: Renderer | null = null;
let preview: HTMLCanvasElement | null = null;
let bgImage: ImageBitmap | null = null;
let userPresets = loadUserPresets();
let nextId = 1, selectSeq = 0, showBefore = false, exporting = false;
let region: ReturnType<typeof buildRegionMask> | null = null; // region mask of the current photo
let compare = false, splitPos = 0.5, healing = false;
let picking = false, brushPx = 26; // hand-picked mark removal: on/off and brush diameter in screen pixels

const canvas = $<HTMLCanvasElement>('canvas'), view = $('view'), stage = $('stage'), empty = $('empty');
const sheet = $('sheet'), splitEl = $('split'), btnCompare = $<HTMLButtonElement>('btnCompare');
const paint = $<HTMLCanvasElement>('paint'), brushEl = $('brush');
const statusEl = $('status'), busyEl = $('busy'), busyText = $('busyText');
const fileInput = $<HTMLInputElement>('file');
const btnBefore = $<HTMLButtonElement>('btnBefore'), btnZoom = $<HTMLButtonElement>('btnZoom');
const btnExport = $<HTMLButtonElement>('btnExport'), btnExportAll = $<HTMLButtonElement>('btnExportAll');

function busy(text: string | null) { busyEl.hidden = !text; busyText.textContent = text ?? ''; }
function fail(what: string, e: unknown) { console.error(e); statusEl.textContent = `${what}: ${e instanceof Error ? e.message : String(e)}`; }

function toCanvas(src: ImageBitmap | HTMLCanvasElement, maxEdge: number): HTMLCanvasElement {
  const k = Math.min(1, maxEdge / Math.max(src.width, src.height));
  const c = el('canvas'); c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k));
  const ctx = c.getContext('2d')!; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

// ---------- view: fit, zoom, pan ----------
const vt = { s: 1, x: 0, y: 0, fit: true };
function applyView() { sheet.style.transform = `translate(${vt.x}px, ${vt.y}px) scale(${vt.s})`; sheet.style.setProperty('--z', String(vt.s)); btnZoom.textContent = vt.fit ? '100%' : 'Fit'; }
function fitView() {
  const r = view.getBoundingClientRect(); if (!canvas.width || !r.width) return;
  vt.s = Math.min(r.width / canvas.width, r.height / canvas.height) * 0.96;
  vt.x = (r.width - canvas.width * vt.s) / 2; vt.y = (r.height - canvas.height * vt.s) / 2; vt.fit = true; applyView();
}
function zoomAt(cx: number, cy: number, s: number) {
  s = Math.max(0.05, Math.min(8, s));
  vt.x = cx - (cx - vt.x) * (s / vt.s); vt.y = cy - (cy - vt.y) * (s / vt.s); vt.s = s; vt.fit = false; applyView();
}
new ResizeObserver(() => { if (vt.fit) fitView(); }).observe(view);
view.addEventListener('wheel', e => { e.preventDefault(); const r = view.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, vt.s * Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
const toPhoto = (e: PointerEvent) => { const r = sheet.getBoundingClientRect(); return [(e.clientX - r.left) / vt.s, (e.clientY - r.top) / vt.s]; };
function moveBrush(e: PointerEvent) {
  const r = stage.getBoundingClientRect();
  brushEl.hidden = !picking; brushEl.style.width = brushEl.style.height = `${brushPx}px`;
  brushEl.style.left = `${e.clientX - r.left}px`; brushEl.style.top = `${e.clientY - r.top}px`;
}
view.addEventListener('pointermove', e => { if (picking) moveBrush(e); });
view.addEventListener('pointerleave', () => { brushEl.hidden = true; });
view.addEventListener('pointerdown', e => {
  if (picking && e.button === 0 && !e.altKey) { startPick(e); return; }
  view.setPointerCapture(e.pointerId); view.classList.add('panning');
  const sx = e.clientX - vt.x, sy = e.clientY - vt.y;
  const move = (m: PointerEvent) => { vt.x = m.clientX - sx; vt.y = m.clientY - sy; vt.fit = false; applyView(); };
  const up = () => { view.classList.remove('panning'); view.removeEventListener('pointermove', move); view.removeEventListener('pointerup', up); view.removeEventListener('pointercancel', up); };
  view.addEventListener('pointermove', move); view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
});
// before/after divider
function showSplit() { splitEl.hidden = !compare; splitEl.style.left = `${splitPos * 100}%`; btnCompare.classList.toggle('on', compare); }
btnCompare.onclick = () => { compare = !compare; showSplit(); schedule(); };
splitEl.addEventListener('pointerdown', e => {
  e.stopPropagation(); splitEl.setPointerCapture(e.pointerId);
  const move = (m: PointerEvent) => { const r = sheet.getBoundingClientRect(); splitPos = Math.max(0.02, Math.min(0.98, (m.clientX - r.left) / r.width)); showSplit(); schedule(); };
  const up = () => { splitEl.removeEventListener('pointermove', move); splitEl.removeEventListener('pointerup', up); splitEl.removeEventListener('pointercancel', up); };
  splitEl.addEventListener('pointermove', move); splitEl.addEventListener('pointerup', up); splitEl.addEventListener('pointercancel', up);
});
btnZoom.onclick = () => { if (vt.fit) { const r = view.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1); } else fitView(); };

// ---------- rendering ----------
let queued = false;
function schedule() {
  if (queued) return; queued = true;
  requestAnimationFrame(() => {
    queued = false;
    if (!renderer || !current || !preview) return;
    const faces = current.analysis?.faces ?? [];
    try { renderer.render({ settings: current.settings, warps: buildWarps(faces, current.settings, preview.width / preview.height), faceFrac: faceScale(faces), before: showBefore, split: compare ? splitPos : undefined, clean: cleanAmount(current.settings.marks) }); }
    catch (e) { fail('Could not draw the photo', e); }
  });
}

function describe() {
  if (!current) { statusEl.textContent = ''; return; }
  const a = current.analysis, n = a?.faces.length ?? 0;
  const size = current.w ? `${current.w} × ${current.h}` : '';
  const h = current.settings.marks === 'off' ? null : a?.heals[healKey(current.settings)];
  const picks = current.manual?.undo.length ?? 0;
  const healed = [h ? `${h.spots} mark${h.spots === 1 ? '' : 's'} removed` : '', picks ? `${picks} picked by hand` : ''].filter(Boolean).join(' + ');
  statusEl.textContent = [current.name, size, a ? (n === 0 ? 'no face found' : n === 1 ? '1 face' : `${n} faces`) : '', healed].filter(Boolean).join(', ');
}

/** Makes sure the background matte exists for the current photo when a background tool is on. */
async function ensureMatte(seq: number) {
  const p = current; if (!p || !p.analysis || !preview || !renderer || p.settings.bgMode === 'none') return;
  if (!p.analysis.matte) {
    busy('Separating the background…');
    try { p.analysis.matte = await computeMatte(preview); }
    catch (e) { console.warn('matting failed, using coarse mask', e); p.analysis.matte = p.analysis.person; }
    if (seq !== selectSeq) return;
    busy(null);
  }
  if (p.analysis.matte && current === p) renderer.setMatte(maskToBytes(p.analysis.matte));
}

/** Mark removal is computed once per combination of these choices and kept for the photo. */
const step = (v: number) => Math.round(v / 25) * 25;
const healKey = (s: Settings) => `${s.marks}|${step(s.freckles)}|${step(s.acne)}|${s.moles ? 1 : 0}|${s.beardProtect ? 1 : 0}`;
const autoHeal = (p: Photo) => p.analysis?.heals[healKey(p.settings)];

/** Sends the automatic result plus any hand-picked removals to the renderer. */
function applyHeal() {
  const p = current; if (!p || !renderer) return;
  renderer.setHeal(combineHeal(autoHeal(p), p.manual)); describe(); schedule();
}

/** One brush stroke: the user paints over a mark and only that area is refilled. */
function startPick(e: PointerEvent) {
  const p = current; if (!p || !preview || healing) return;
  view.setPointerCapture(e.pointerId);
  const radius = brushPx / 2 / vt.s, pts = [toPhoto(e)];
  if (paint.width !== preview.width || paint.height !== preview.height) { paint.width = preview.width; paint.height = preview.height; }
  const pc = paint.getContext('2d')!;
  const dot = (q: number[]) => { pc.fillStyle = 'rgba(240, 168, 58, 0.55)'; pc.beginPath(); pc.arc(q[0], q[1], radius, 0, Math.PI * 2); pc.fill(); };
  dot(pts[0]);
  const move = (m: PointerEvent) => { const q = toPhoto(m), l = pts[pts.length - 1]; if (Math.hypot(q[0] - l[0], q[1] - l[1]) > radius * 0.4) { pts.push(q); dot(q); } };
  const up = async () => {
    view.removeEventListener('pointermove', move); view.removeEventListener('pointerup', up); view.removeEventListener('pointercancel', up);
    healing = true; busy('Removing the mark…');
    try {
      await new Promise(r => setTimeout(r, 20));
      p.manual ??= newManual(preview!.width, preview!.height);
      healStroke(preview!, combineHeal(autoHeal(p), p.manual), p.manual, pts, radius);
    } catch (err) { fail('Could not remove that mark', err); }
    finally { healing = false; pc.clearRect(0, 0, paint.width, paint.height); busy(null); }
    if (current === p) { applyHeal(); syncControls(); renderFrames(); }
  };
  view.addEventListener('pointermove', move); view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
}

/** Runs face mark removal for the current photo; each combination of choices is computed once per photo. */
async function ensureHeal(seq: number) {
  const p = current; if (!p || !p.analysis || !preview || !renderer || !region || healing) return;
  const s = p.settings, key = healKey(s);
  if (p.analysis.heals[key] === undefined) {
    healing = true; if (s.marks !== 'off') busy('Removing face marks…');
    try {
      await new Promise(r => setTimeout(r, 30));
      p.analysis.heals[key] = await computeHeal(preview, p.analysis, region, s.marks as MarkLevel | 'off', { freckles: step(s.freckles) / 100, acne: step(s.acne) / 100, moles: s.moles, beard: s.beardProtect }, busy);
    } catch (e) { console.warn('mark removal failed', e); p.analysis.heals[key] = null; }
    finally { healing = false; }
    if (seq !== selectSeq) return;
    busy(null);
    if (current === p && healKey(p.settings) !== key) { void ensureHeal(seq); return; } // choices changed while working
  }
  if (current === p) applyHeal();
}

async function select(p: Photo) {
  const seq = ++selectSeq; current = p;
  renderFrames(); syncControls(); setEnabled();
  empty.hidden = true; view.hidden = false;
  try {
    busy('Opening the photo…');
    const bmp = await createImageBitmap(p.file);
    if (seq !== selectSeq) { bmp.close(); return; }
    p.w = bmp.width; p.h = bmp.height;
    preview = toCanvas(bmp, PREVIEW_EDGE); bmp.close();
    renderer ??= new Renderer(canvas);
    renderer.setImage(preview, preview.width, preview.height);
    renderer.setMask(null); renderer.setMatte(null); renderer.setHeal(null); region = null;
    fitView(); schedule(); describe();
    if (!p.analysis) {
      busy('Finding faces and skin…');
      await new Promise(r => setTimeout(r, 30)); // let the photo paint first
      const a = await analyze(preview);
      p.analysis = a;
      if (seq !== selectSeq) return;
    }
    region = buildRegionMask(p.analysis, preview.width / preview.height);
    renderer.setMask(region);
    await ensureHeal(seq);
    if (seq !== selectSeq) return;
    await ensureMatte(seq);
    if (seq !== selectSeq) return;
    busy(null); describe(); syncControls(); schedule();
  } catch (e) { if (seq === selectSeq) { busy(null); fail('Could not open this photo', e); } }
}

// ---------- photos ----------
async function makeThumb(file: File): Promise<string> {
  const bmp = await createImageBitmap(file, { resizeWidth: 240, resizeQuality: 'medium' }).catch(() => createImageBitmap(file));
  const c = toCanvas(bmp, 240); bmp.close();
  return new Promise(res => c.toBlob(b => res(URL.createObjectURL(b!)), 'image/jpeg', 0.8));
}
const isHeic = (f: File) => /\.(heic|heif)$/i.test(f.name) || /image\/hei[cf]/.test(f.type);
const isImage = (f: File) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|avif|heic|heif)$/i.test(f.name);
/** iPhone HEIC photos: Safari opens them natively, other browsers need them decoded first. */
async function readable(file: File): Promise<File> {
  if (!isHeic(file)) return file;
  try { (await createImageBitmap(file)).close(); return file; } catch { /* browser cannot decode HEIC itself */ }
  const { heicTo } = await import('heic-to');
  const blob = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.95 });
  return new File([blob], file.name, { type: 'image/jpeg' });
}
async function addFiles(list: FileList | File[]) {
  const files = [...list].filter(isImage);
  const skipped = [...list].length - files.length;
  let failed = 0;
  for (const raw of files) {
    try {
      if (isHeic(raw)) busy(`Converting ${raw.name}…`);
      const file = await readable(raw);
      if (isHeic(raw) && !current) busy(null);
      photos.push({ id: nextId++, file, name: file.name, thumb: await makeThumb(file), settings: { ...DEFAULTS } }); renderFrames();
    }
    catch { failed++; }
    if (!current && photos.length) void select(photos[0]);
  }
  setEnabled();
  if (skipped + failed) statusEl.textContent = `${skipped + failed} file${skipped + failed > 1 ? 's' : ''} could not be opened. Use JPEG, PNG, WebP or HEIC; RAW files are not supported yet.`;
}
function removePhoto(p: Photo) {
  const i = photos.indexOf(p); if (i < 0) return;
  photos.splice(i, 1); URL.revokeObjectURL(p.thumb);
  if (current === p) {
    current = null; const next = photos[Math.min(i, photos.length - 1)];
    if (next) void select(next); else { selectSeq++; view.hidden = true; empty.hidden = false; busy(null); describe(); }
  }
  renderFrames(); setEnabled();
}
const framesEl = $('frames');
function renderFrames() {
  framesEl.replaceChildren(...photos.map((p, i) => {
    const b = el('button', { className: 'frame', title: p.name });
    b.setAttribute('aria-current', String(p === current));
    b.append(el('img', { src: p.thumb, alt: p.name }), el('span', { className: 'no', textContent: String(i + 1).padStart(2, '0') }));
    if (isEdited(p.settings)) b.append(el('span', { className: 'dot', title: 'Edited' }));
    b.onclick = () => { if (p !== current) void select(p); };
    const x = el('button', { className: 'x', textContent: '✕', title: 'Remove from this session' });
    x.setAttribute('aria-label', `Remove ${p.name}`);
    x.onclick = e => { e.stopPropagation(); removePhoto(p); };
    return el('li', { className: 'cell' }, b, x);
  }));
}
function setEnabled() {
  const on = !!current && !exporting;
  btnBefore.disabled = btnZoom.disabled = btnExport.disabled = btnCompare.disabled = !on;
  btnExportAll.disabled = !photos.length || exporting;
  btnExportAll.textContent = photos.length > 1 ? `Export all ${photos.length}` : 'Export all';
}

$('btnAdd').onclick = $('btnAdd2').onclick = () => fileInput.click();
fileInput.onchange = () => { if (fileInput.files) void addFiles(fileInput.files); fileInput.value = ''; };
stage.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('drag'); });
stage.addEventListener('dragleave', () => stage.classList.remove('drag'));
stage.addEventListener('drop', e => { e.preventDefault(); stage.classList.remove('drag'); if (e.dataTransfer?.files.length) void addFiles(e.dataTransfer.files); });

const before = (on: boolean) => { if (showBefore !== on) { showBefore = on; schedule(); } };
btnBefore.addEventListener('pointerdown', () => before(true));
for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) btnBefore.addEventListener(ev, () => before(false));
btnBefore.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') before(true); });
btnBefore.addEventListener('keyup', () => before(false));

// ---------- panel ----------
const panel = $('panel');
const controls: (() => void)[] = []; // each refreshes one control from current settings

function changed() { renderFrames(); schedule(); void ensureHeal(selectSeq); }
function group(title: string, open: boolean, ...kids: Node[]) {
  const d = el('details', { className: 'group', open }); d.append(el('summary', { textContent: title }), el('div', { className: 'body' }, ...kids)); return d;
}
function slider(key: keyof Settings, label: string, min: number, max: number) {
  const id = `s-${key}`;
  const input = el('input', { type: 'range', id, min: String(min), max: String(max), step: '1' });
  const out = el('output'); out.htmlFor.add(id);
  const refresh = () => {
    const v = (current?.settings[key] ?? DEFAULTS[key]) as number;
    input.value = String(v); input.disabled = !current; out.textContent = String(v); out.classList.toggle('set', v !== DEFAULTS[key]);
  };
  input.oninput = () => { if (!current) return; (current.settings[key] as number) = Number(input.value); refresh(); changed(); };
  const row = el('div', { className: 'row', title: 'Double-click to reset' }, el('label', { htmlFor: id, textContent: label }), out, input);
  row.ondblclick = () => { if (!current) return; (current.settings[key] as number) = DEFAULTS[key] as number; refresh(); changed(); };
  controls.push(refresh); return row;
}
function syncControls() { for (const c of controls) c(); }

function buildPanel() {
  // presets
  const chips = el('div', { className: 'chips' });
  const drawChips = () => chips.replaceChildren(...[...BUILTIN_PRESETS, ...userPresets].map(p => {
    const c = el('button', { className: 'chip', textContent: p.name });
    c.onclick = () => { if (!current) return; current.settings = applyPreset(current.settings, p); syncControls(); changed(); };
    if (!p.builtin) {
      const d = el('span', { className: 'del', textContent: '✕', title: `Delete preset ${p.name}` });
      d.onclick = e => { e.stopPropagation(); userPresets = userPresets.filter(x => x !== p); saveUserPresets(userPresets); drawChips(); };
      c.append(d);
    }
    return c;
  }));
  drawChips();
  const nameIn = el('input', { type: 'text', placeholder: 'Name this look', maxLength: 40 }); nameIn.setAttribute('aria-label', 'Preset name');
  const saveBtn = el('button', { className: 'btn small', textContent: 'Save preset' });
  const save = () => {
    const name = nameIn.value.trim(); if (!current || !name) { nameIn.focus(); return; }
    const { bgMode, bgColor, bgBlur, ...values } = current.settings; void bgMode; void bgColor; void bgBlur;
    const p: Preset = { name, values };
    userPresets = [...userPresets.filter(x => x.name !== name), p]; saveUserPresets(userPresets); nameIn.value = ''; drawChips();
  };
  saveBtn.onclick = save; nameIn.onkeydown = e => { if (e.key === 'Enter') save(); };
  const copyAll = el('button', { className: 'btn small', textContent: 'Copy edits to all photos' });
  copyAll.onclick = () => {
    if (!current) return;
    for (const p of photos) if (p !== current) p.settings = { ...current.settings };
    renderFrames(); statusEl.textContent = `Copied these edits to ${photos.length - 1} other photo${photos.length === 2 ? '' : 's'}.`;
  };
  const reset = el('button', { className: 'btn small', textContent: 'Reset photo' });
  reset.onclick = () => { if (!current) return; current.settings = { ...DEFAULTS }; current.manual = undefined; syncControls(); changed(); };
  panel.append(group('Looks', true, chips, el('div', { className: 'inline' }, nameIn, saveBtn), el('div', { className: 'actions' }, copyAll, reset)));

  // slider groups
  for (const g of GROUPS) {
    const kids: Node[] = g.sliders.map(s => slider(s.key, s.label, s.min, s.max));
    if (g.id === 'skin') {
      const levels: [Marks, string][] = [['off', 'Off'], ['normal', 'Normal'], ['medium', 'Medium'], ['deep', 'Deep']];
      const segM = el('div', { className: 'seg' }); segM.setAttribute('role', 'group'); segM.setAttribute('aria-label', 'Remove face marks');
      for (const [m, label] of levels) {
        const b = el('button', { textContent: label });
        b.onclick = () => { if (!current) return; current.settings.marks = m; syncControls(); changed(); };
        controls.push(() => { b.setAttribute('aria-pressed', String((current?.settings.marks ?? 'off') === m)); b.disabled = !current; });
        segM.append(b);
      }
      const toggle = (key: 'moles' | 'beardProtect', label: string) => {
        const id = `t-${key}`, box = el('input', { type: 'checkbox', id });
        box.onchange = () => { if (!current) return; current.settings[key] = box.checked; changed(); };
        controls.push(() => { box.checked = current?.settings[key] ?? DEFAULTS[key]; box.disabled = !current; });
        return el('label', { className: 'switch', htmlFor: id }, el('span', { textContent: label }), box, el('i'));
      };
      kids.push(toggle('moles', 'Remove moles'), toggle('beardProtect', 'Protect beard and stubble'));
      // hand-picked removal
      const pickBtn = el('button', { className: 'btn small', textContent: 'Pick marks by hand' });
      const undoBtn = el('button', { className: 'btn small', textContent: 'Undo pick' });
      const clearBtn = el('button', { className: 'btn small', textContent: 'Clear picks' });
      const sizeIn = el('input', { type: 'range', id: 'brushSize', min: '8', max: '90', step: '1', value: String(brushPx) });
      const sizeOut = el('output', { textContent: String(brushPx) });
      const sizeRow = el('div', { className: 'row' }, el('label', { htmlFor: 'brushSize', textContent: 'Brush size' }), sizeOut, sizeIn);
      const pickNote = el('p', { className: 'note', textContent: 'Click a mark, or drag across it. Only the area under the brush changes. Scroll to zoom in; hold Alt and drag to move the photo.' });
      sizeIn.oninput = () => { brushPx = Number(sizeIn.value); sizeOut.textContent = sizeIn.value; };
      pickBtn.onclick = () => { if (!current) return; picking = !picking; view.classList.toggle('picking', picking); if (!picking) brushEl.hidden = true; syncControls(); };
      undoBtn.onclick = () => { if (current?.manual && undoStroke(current.manual)) { applyHeal(); syncControls(); } };
      clearBtn.onclick = () => { if (!current?.manual) return; current.manual = undefined; applyHeal(); syncControls(); };
      controls.push(() => {
        const n = current?.manual?.undo.length ?? 0;
        if (!current && picking) { picking = false; view.classList.remove('picking'); brushEl.hidden = true; }
        pickBtn.disabled = !current; pickBtn.classList.toggle('on', picking); pickBtn.textContent = picking ? 'Done picking' : 'Pick marks by hand';
        undoBtn.disabled = clearBtn.disabled = !n; sizeRow.hidden = pickNote.hidden = !picking;
      });
      kids.unshift(el('div', { className: 'field' }, el('span', { className: 'field-label', textContent: 'Remove face marks' }), segM,
        el('p', { className: 'note', textContent: 'Normal clears obvious spots, Medium adds fainter ones, Deep clears every dot it can find and evens what is left. Hairline, ears, lips, a bindi and the shape of the nose are left untouched.' }),
        el('div', { className: 'actions' }, pickBtn, undoBtn, clearBtn), sizeRow, pickNote));
    }
    if (g.id === 'face') {
      const note = el('p', { className: 'note' });
      controls.push(() => { const none = !!current?.analysis && current.analysis.faces.length === 0; note.hidden = !none; note.textContent = none ? 'No face was found in this photo, so face shape, teeth, eyes and dark circles have no effect here.' : ''; });
      kids.unshift(note);
    }
    panel.append(group(g.title, g.id === 'skin' || g.id === 'refine', ...kids));
  }

  // background
  const modes: [BgMode, string][] = [['none', 'Keep'], ['remove', 'Remove'], ['color', 'Colour'], ['blur', 'Blur'], ['image', 'Image']];
  const seg = el('div', { className: 'seg' }); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Background');
  const colourRow = el('div', { className: 'swatches' });
  const picker = el('input', { type: 'color' }); picker.setAttribute('aria-label', 'Background colour');
  const setColour = (c: string) => { if (!current) return; current.settings.bgColor = c; syncControls(); changed(); };
  for (const c of ['#ffffff', '#000000', '#e9e4dc', '#8a8f98', '#274060', '#6b1f2a']) {
    const b = el('button', { className: 'swatch', title: c }); b.style.background = c; b.onclick = () => setColour(c); colourRow.append(b);
  }
  picker.oninput = () => setColour(picker.value); colourRow.append(picker);
  const blurRow = slider('bgBlur', 'Blur amount', 0, 100);
  const imgIn = el('input', { type: 'file', accept: 'image/*', hidden: true });
  const imgBtn = el('button', { className: 'btn small', textContent: 'Choose background image' });
  const imgRow = el('div', { className: 'actions' }, imgBtn, imgIn);
  imgBtn.onclick = () => imgIn.click();
  imgIn.onchange = async () => {
    const f = imgIn.files?.[0]; if (!f) return;
    try { bgImage?.close(); bgImage = await createImageBitmap(f); renderer?.setBackgroundImage(bgImage, bgImage.width, bgImage.height); imgBtn.textContent = 'Change background image'; schedule(); }
    catch (e) { fail('Could not open that image', e); }
  };
  const bgNote = el('p', { className: 'note' });
  for (const [m, label] of modes) {
    const b = el('button', { textContent: label });
    b.onclick = async () => { if (!current) return; current.settings.bgMode = m; syncControls(); changed(); await ensureMatte(selectSeq); schedule(); };
    controls.push(() => b.setAttribute('aria-pressed', String((current?.settings.bgMode ?? 'none') === m)));
    seg.append(b);
  }
  controls.push(() => {
    const m = current?.settings.bgMode ?? 'none';
    colourRow.hidden = m !== 'color'; blurRow.hidden = m !== 'blur'; imgRow.hidden = m !== 'image';
    colourRow.style.display = m === 'color' ? '' : 'none'; imgRow.style.display = m === 'image' ? '' : 'none';
    picker.value = current?.settings.bgColor ?? '#ffffff';
    bgNote.textContent = m === 'remove' ? 'Exports as a PNG with a transparent background.' : m === 'image' && !bgImage ? 'Choose an image to place behind the subject.' : '';
    bgNote.hidden = !bgNote.textContent;
  });
  panel.append(group('Background', true, seg, colourRow, blurRow, imgRow, bgNote));
  syncControls();
}

// ---------- export ----------
let exportR: Renderer | null = null;
async function renderFull(p: Photo): Promise<{ blob: Blob; name: string }> {
  const bmp = await createImageBitmap(p.file);
  exportR ??= new Renderer(el('canvas'));
  const full = toCanvas(bmp, Math.min(EXPORT_EDGE, exportR.maxSize)); bmp.close();
  const aspect = full.width / full.height;
  let small: HTMLCanvasElement | null = null;
  const getSmall = () => small ??= toCanvas(full, PREVIEW_EDGE);
  p.analysis ??= await analyze(getSmall());
  const a = p.analysis, s = p.settings;
  if (s.bgMode !== 'none' && !a.matte) { try { a.matte = await computeMatte(getSmall()); } catch { a.matte = a.person; } }
  const reg = buildRegionMask(a, aspect);
  const hk = healKey(s);
  if (a.heals[hk] === undefined) { try { a.heals[hk] = await computeHeal(getSmall(), a, reg, s.marks as MarkLevel | 'off', { freckles: step(s.freckles) / 100, acne: step(s.acne) / 100, moles: s.moles, beard: s.beardProtect }); } catch { a.heals[hk] = null; } }
  exportR.setImage(full, full.width, full.height);
  exportR.setMask(reg);
  exportR.setHeal(combineHeal(a.heals[hk], p.manual));
  exportR.setMatte(s.bgMode !== 'none' && a.matte ? maskToBytes(a.matte) : null);
  exportR.setBackgroundImage(bgImage, bgImage?.width, bgImage?.height);
  exportR.render({ settings: s, warps: buildWarps(a.faces, s, aspect), faceFrac: faceScale(a.faces), clean: cleanAmount(s.marks) });
  const png = s.bgMode === 'remove' && !!a.matte;
  const blob = await new Promise<Blob>((res, rej) => exportR!.canvas.toBlob(b => b ? res(b) : rej(new Error('the browser could not encode the image')), png ? 'image/png' : 'image/jpeg', 0.93));
  return { blob, name: p.name.replace(/\.[^.]+$/, '') + '-retouched.' + (png ? 'png' : 'jpg') };
}
function download(blob: Blob, name: string) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function exportPhotos(list: Photo[]) {
  if (exporting || !list.length) return; exporting = true; setEnabled();
  try {
    if (list.length === 1) {
      busy('Exporting…'); await new Promise(r => setTimeout(r, 30));
      const r = await renderFull(list[0]); download(r.blob, r.name); statusEl.textContent = `Exported ${r.name}.`;
    } else {
      const chunks: Uint8Array[] = []; let done!: () => void, bad!: (e: unknown) => void;
      const finished = new Promise<void>((res, rej) => { done = res; bad = rej; });
      const zip = new Zip((err, chunk, final) => { if (err) return bad(err); chunks.push(chunk); if (final) done(); });
      const used = new Set<string>(); let failed = 0;
      for (let i = 0; i < list.length; i++) {
        busy(`Exporting ${i + 1} of ${list.length}…`); await new Promise(r => setTimeout(r, 30));
        try {
          const r = await renderFull(list[i]); let name = r.name;
          for (let k = 2; used.has(name); k++) name = r.name.replace(/(\.\w+)$/, `-${k}$1`);
          used.add(name);
          const f = new ZipPassThrough(name); zip.add(f); f.push(new Uint8Array(await r.blob.arrayBuffer()), true);
        } catch (e) { failed++; console.error(e); }
      }
      zip.end(); await finished;
      download(new Blob(chunks as BlobPart[], { type: 'application/zip' }), 'studioshark-retouched.zip');
      statusEl.textContent = `Exported ${list.length - failed} photos as a zip.` + (failed ? ` ${failed} could not be exported.` : '');
    }
  } catch (e) { fail('Export failed', e); }
  finally { exportR?.dispose(); exportR = null; exporting = false; busy(null); setEnabled(); }
}
btnExport.onclick = () => { if (current) void exportPhotos([current]); };
btnExportAll.onclick = () => void exportPhotos([...photos]);

buildPanel(); setEnabled();

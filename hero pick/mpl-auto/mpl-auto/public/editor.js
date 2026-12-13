import { mountLayer, normalizeHero } from './shared/elements.js';

const CANVAS = { width: 1920, height: 1080 };
const PHASES = ['BRB', 'DRAFT', 'LIVE', 'MVP'];
const FONT_CTX_TYPES = ['text', 'timer', 'brbLabel'];
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const stage = $('#editorStage');
const canvasWrap = $('#canvasWrap');

let layout = null;
let state = null;
let heroes = [];
let uploads = [];
const heroMap = new Map();
let selectedId = null;
let currentScale = 1;
let manualScale = null;
let gridOn = true;
let snapOn = true;
let activeTab = 'elements';
let dirty = false;
let editingSlot = null; // {side, action, index} saat mode ganti slot manual
let detectStatus = null;
let detectRegions = null;
let calibSlotId = null;
let calibDragging = false;
let regionsLoading = false;
let lastDraftSig = '';
const hiddenIds = new Set();
const mounted = new Map();

// undo / redo
let historyStack = [];
let futureStack = [];
let histTimer = null;
let suppressHist = false;

const DEFAULTS = {
  text: { rect: { x: 200, y: 200, w: 460, h: 64 }, style: { fontSize: 34, fontWeight: 600, color: '#ffffff', align: 'left' } },
  box: { rect: { x: 200, y: 200, w: 420, h: 130 }, style: { background: 'rgba(15, 23, 42, 0.85)', radius: 10 } },
  frame: { rect: { x: 28, y: 28, w: 1864, h: 1024 }, style: { frameStyle: 'border', borderWidth: 4, borderColor: '#f5c518', borderStyle: 'solid', radius: 18, cornerLength: 72, labelSize: 16 } },
  image: { rect: { x: 200, y: 200, w: 360, h: 270 }, style: { fit: 'contain', radius: 8 } },
  video: { rect: { x: 560, y: 240, w: 800, h: 450 }, style: { fit: 'cover', radius: 12 } },
  heroImage: { rect: { x: 200, y: 170, w: 300, h: 400 }, style: { fit: 'cover', radius: 14 } },
  teamPanel: { rect: { x: 200, y: 200, w: 420, h: 100 }, style: {} },
  draftBoard: { rect: { x: 40, y: 560, w: 1840, h: 470 }, style: { cardFit: 'frame', cardScale: 1, cardW: 132, cardH: 185, cardGap: 8, nameSize: 15, teamSize: 26, showPortrait: true, showRole: false } },
  killScore: { rect: { x: 760, y: 120, w: 400, h: 120 }, style: {} },
  timer: { rect: { x: 830, y: 260, w: 260, h: 64 }, style: { fontSize: 42, fontWeight: 700, color: '#e2e8f0', radius: 8, background: 'rgba(8,12,20,0.7)' } },
  brbLabel: { rect: { x: 460, y: 440, w: 1000, h: 200 }, style: { fontSize: 96, fontWeight: 700, color: '#ffffff', letterSpacing: 8, align: 'center' } },
  mvpCard: { rect: { x: 660, y: 300, w: 620, h: 460 }, style: {} },
  sponsorStrip: { rect: { x: 0, y: 1000, w: 1920, h: 80 }, style: {} },
};

const LIBRARY = [
  ['text', 'Aa', 'Text'], ['frame', '▣', 'Frame'], ['box', '⬜', 'Box'],
  ['image', '🖼️', 'Image'], ['video', '🎞️', 'Video'], ['heroImage', '🦸', 'Hero Img'],
  ['teamPanel', '👥', 'Team'], ['draftBoard', '📋', 'Draft'], ['killScore', '⚔️', 'Score'],
  ['timer', '⏱️', 'Timer'], ['brbLabel', '◉', 'BRB'], ['mvpCard', '★', 'MVP'],
  ['sponsorStrip', '🤝', 'Sponsor'],
];

const KITS = [
  { name: 'Broadcast Frame', desc: 'Frame sudut emas + strip atas berisi nama event & meta.', layers: [
    { type: 'frame', preset: { name: 'Broadcast Frame', text: 'MPL AUTO', rect: { x: 24, y: 80, w: 1872, h: 976 }, style: { frameStyle: 'corners', borderWidth: 5, borderColor: '#f5c518', cornerLength: 80 } } },
    { type: 'box', preset: { name: 'Top Strip', rect: { x: 0, y: 0, w: 1920, h: 64 }, style: { background: 'rgba(8,12,20,0.88)' }, visibility: ['DRAFT', 'LIVE', 'MVP'] } },
    { type: 'text', preset: { name: 'Event Name', bind: 'event.name', rect: { x: 40, y: 10, w: 900, h: 44 }, style: { fontSize: 30, fontWeight: 700, color: '#ffffff', letterSpacing: 2 }, visibility: ['DRAFT', 'LIVE', 'MVP'] } },
  ] },
  { name: 'Score Bug', desc: 'Skor kill + timer kecil di tengah atas.', layers: [
    { type: 'killScore', preset: { name: 'Score Bug', rect: { x: 720, y: 84, w: 480, h: 110 }, style: { numSize: 52, tagSize: 16 }, visibility: ['LIVE'] } },
    { type: 'timer', preset: { name: 'Score Timer', rect: { x: 860, y: 206, w: 200, h: 52 }, style: { fontSize: 34 }, visibility: ['LIVE'] } },
  ] },
  { name: 'Lower Third', desc: 'Bar nama bawah ala broadcast (player / caster).', layers: [
    { type: 'box', preset: { name: 'Lower Third BG', rect: { x: 60, y: 880, w: 760, h: 110 }, style: { background: 'linear-gradient(90deg, rgba(245,197,24,0.92), rgba(8,12,20,0.88))', radius: 12 } } },
    { type: 'text', preset: { name: 'Lower Third Name', text: 'PLAYER NAME', rect: { x: 90, y: 896, w: 700, h: 44 }, style: { fontSize: 36, fontWeight: 800, color: '#111111', letterSpacing: 2 } } },
    { type: 'text', preset: { name: 'Lower Third Team', bind: 'teams.blue.name', rect: { x: 90, y: 942, w: 700, h: 34 }, style: { fontSize: 22, fontWeight: 600, color: '#333333', letterSpacing: 3 } } },
  ] },
  { name: 'Chroma Stage (contoh)', desc: 'Kotak hijau + contoh foto green screen yang latarnya terhapus otomatis.', layers: [
    { type: 'box', preset: { name: 'Green Backdrop', rect: { x: 560, y: 180, w: 800, h: 620 }, style: { background: '#00ff00', radius: 16 } } },
    { type: 'image', preset: { name: 'Green Screen Cutout', src: '/assets/greenscreen-test.png', rect: { x: 660, y: 280, w: 600, h: 400 }, style: { chroma: true, chromaColor: '#00ff00', chromaTolerance: 80, chromaSoftness: 40, chromaSpill: 40, fit: 'contain' } } },
  ] },
  { name: 'BRB Screen', desc: 'Label BE RIGHT BACK besar di tengah + frame ganda.', layers: [
    { type: 'frame', preset: { name: 'BRB Frame', rect: { x: 60, y: 60, w: 1800, h: 960 }, style: { frameStyle: 'double', borderWidth: 3, borderColor: '#f5c518', radius: 24 }, visibility: ['BRB'] } },
    { type: 'brbLabel', preset: { name: 'BRB Big Label', rect: { x: 360, y: 420, w: 1200, h: 220 }, style: { fontSize: 120, letterSpacing: 10 }, visibility: ['BRB'] } },
  ] },
];

const escapeAttr = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmtSize = (n) => n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';

function toast(msg, isError = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.toggle('error', isError);
  el.classList.add('show');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('show'), 2800);
}

async function api(path, options = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...options });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || res.statusText);
  return body;
}

// ---------- undo / redo ----------
function updateUndoButtons() {
  $('#undoBtn').disabled = historyStack.length < 2;
  $('#redoBtn').disabled = futureStack.length === 0;
}

function pushHistorySoon() {
  if (suppressHist) return;
  clearTimeout(histTimer);
  histTimer = setTimeout(() => {
    const snap = JSON.stringify(layout);
    if (historyStack.at(-1) !== snap) {
      historyStack.push(snap);
      if (historyStack.length > 100) historyStack.shift();
      futureStack = [];
      updateUndoButtons();
    }
  }, 350);
}

function applyLayoutSnapshot(json) {
  suppressHist = true;
  layout = JSON.parse(json);
  if (selectedId && !layout.layers.some((l) => l.id === selectedId)) selectedId = null;
  renderLayers(); renderCanvas(); renderInspector();
  markDirty();
  suppressHist = false;
}

function undoLayout() {
  clearTimeout(histTimer);
  if (historyStack.length < 2) return;
  const cur = historyStack.pop();
  futureStack.push(cur);
  applyLayoutSnapshot(historyStack.at(-1));
  updateUndoButtons();
}

function redoLayout() {
  clearTimeout(histTimer);
  if (!futureStack.length) return;
  const next = futureStack.pop();
  historyStack.push(next);
  applyLayoutSnapshot(next);
  updateUndoButtons();
}

// ---------- dirty ----------
function markDirty() {
  dirty = true;
  const el = $('#saveState');
  el.textContent = '● Unsaved';
  el.classList.add('dirty');
  $('#sbSaved').textContent = 'Perubahan belum disimpan — Ctrl+S / Save';
  pushHistorySoon();
}

function markSaved() {
  dirty = false;
  const el = $('#saveState');
  el.textContent = 'Saved';
  el.classList.remove('dirty');
  $('#sbSaved').textContent = 'Layout tersimpan di server • ' + new Date().toLocaleTimeString('id-ID');
}

// ---------- scale / zoom ----------
function fitScale() {
  return Math.min(canvasWrap.clientWidth / CANVAS.width, canvasWrap.clientHeight / CANVAS.height);
}

function applyScale() {
  currentScale = manualScale ?? fitScale();
  stage.style.transform = `scale(${currentScale})`;
  const left = Math.max(0, (canvasWrap.clientWidth - CANVAS.width * currentScale) / 2);
  const top = Math.max(0, (canvasWrap.clientHeight - CANVAS.height * currentScale) / 2);
  stage.style.left = left + 'px';
  stage.style.top = top + 'px';
  $('#zoomLabel').textContent = manualScale == null ? 'Fit' : Math.round(currentScale * 100) + '%';
}

// ---------- selection / canvas ----------
function getSelected() {
  return layout?.layers.find((l) => l.id === selectedId) || null;
}

function updateSelInfo() {
  const layer = getSelected();
  const sb = $('#sbSel');
  if (!layer) {
    sb.textContent = 'Semua layer terlihat di editor (ghost biru = tidak tampil di fase ini) — drag file ke canvas untuk upload';
    return;
  }
  const ghost = layer.visibility?.length && state?.phase && !layer.visibility.includes(state.phase);
  sb.textContent = `${layer.name || layer.id} • ${layer.type} • X ${layer.rect.x} Y ${layer.rect.y} • ${layer.rect.w}×${layer.rect.h}${ghost ? ' • ghost: tidak tampil di fase ' + state.phase : ''}`;
}

function isGhost(layer) {
  return !!(layer.visibility?.length && state?.phase && !layer.visibility.includes(state.phase));
}

function renderCanvas() {
  stage.innerHTML = '';
  mounted.clear();
  const layers = [...layout.layers]
    .filter((l) => !hiddenIds.has(l.id))
    .sort((a, b) => (a.z || 0) - (b.z || 0));
  for (const layer of layers) {
    const m = mountLayer(layer, state, { heroMap, previewAll: true });
    m.el.classList.add('ed-el');
    if (isGhost(layer)) m.el.classList.add('ed-ghost');
    m.el.dataset.id = layer.id;
    if (layer.id === selectedId) m.el.classList.add('selected');
    m.el.addEventListener('pointerdown', (e) => startDrag(e, layer, m.el));
    stage.appendChild(m.el);
    mounted.set(layer.id, m);
  }
  renderHandles();
  updateSelInfo();
}

function renderHandles() {
  stage.querySelectorAll('.ed-handle, .sel-label').forEach((h) => h.remove());
  const layer = getSelected();
  if (!layer || hiddenIds.has(layer.id)) return;
  const { x, y, w, h } = layer.rect;
  const S = 7;
  const spots = [
    ['nw', x - S, y - S], ['ne', x + w - S, y - S],
    ['sw', x - S, y + h - S], ['se', x + w - S, y + h - S],
  ];
  for (const [mode, hx, hy] of spots) {
    const hd = document.createElement('div');
    hd.className = 'ed-handle ' + mode;
    hd.dataset.mode = mode;
    hd.style.left = hx + 'px';
    hd.style.top = hy + 'px';
    hd.addEventListener('pointerdown', (e) => startResize(e, mode));
    stage.appendChild(hd);
  }
  const label = document.createElement('div');
  label.className = 'sel-label';
  label.style.left = (x + w / 2) + 'px';
  label.style.top = (y + h + 12) + 'px';
  label.textContent = `${w} × ${h}`;
  stage.appendChild(label);
}

function select(id) {
  selectedId = id;
  renderCanvas();
  renderLayers();
  renderInspector();
}

function snapValue(v, e) {
  const active = snapOn !== e.shiftKey;
  return active ? Math.round(v / 10) * 10 : Math.round(v);
}

function beginDrag(layer, el, startX, startY) {
  const orig = { ...layer.rect };
  const onMove = (ev) => {
    layer.rect.x = snapValue(orig.x + (ev.clientX - startX) / currentScale, ev);
    layer.rect.y = snapValue(orig.y + (ev.clientY - startY) / currentScale, ev);
    el.style.left = layer.rect.x + 'px';
    el.style.top = layer.rect.y + 'px';
    renderHandles();
    syncRectInputs();
    syncContextSize();
    updateSelInfo();
    markDirty();
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

function openSlotPicker(slot) {
  editingSlot = { side: slot.side, action: slot.action, index: Number(slot.index) };
  activeTab = 'draft';
  lastDraftSig = '';
  renderSidePanel();
  const label = `${editingSlot.side.toUpperCase()} ${editingSlot.action.toUpperCase()} ${editingSlot.index + 1}`;
  toast('Mode ganti slot: ' + label + ' — klik hero pengganti di panel Draft');
}

function startDrag(e, layer, el) {
  if (e.button !== 0) return;
  // Klik kartu hero di draft board = pilih slot untuk diganti (bukan drag board),
  // kecuali digeser lebih dari 6px yang berarti memang mau drag board-nya.
  const cardEl = layer.type === 'draftBoard' ? e.target.closest?.('.db-card') : null;
  if (cardEl && cardEl.dataset.side) {
    e.preventDefault();
    if (selectedId !== layer.id) select(layer.id);
    const slot = { side: cardEl.dataset.side, action: cardEl.dataset.action, index: Number(cardEl.dataset.index) };
    const sx = e.clientX; const sy = e.clientY;
    let dragging = false;
    const onMove = (ev) => {
      if (!dragging && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 6) {
        dragging = true;
        window.removeEventListener('pointermove', onMove);
        beginDrag(layer, el, sx, sy);
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (!dragging) openSlotPicker(slot);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return;
  }
  e.preventDefault();
  if (selectedId !== layer.id) select(layer.id);
  beginDrag(layer, el, e.clientX, e.clientY);
}

function startResize(e, mode) {
  e.preventDefault();
  e.stopPropagation();
  const layer = getSelected();
  if (!layer) return;
  const el = stage.querySelector(`[data-id="${layer.id}"]`);
  const startX = e.clientX;
  const startY = e.clientY;
  const orig = { ...layer.rect };
  const onMove = (ev) => {
    const dx = (ev.clientX - startX) / currentScale;
    const dy = (ev.clientY - startY) / currentScale;
    const r = { ...orig };
    if (mode.includes('e')) r.w = orig.w + dx;
    if (mode.includes('s')) r.h = orig.h + dy;
    if (mode.includes('w')) { r.x = orig.x + dx; r.w = orig.w - dx; }
    if (mode.includes('n')) { r.y = orig.y + dy; r.h = orig.h - dy; }
    if (r.w < 16) { if (mode.includes('w')) r.x = orig.x + orig.w - 16; r.w = 16; }
    if (r.h < 16) { if (mode.includes('n')) r.y = orig.y + orig.h - 16; r.h = 16; }
    layer.rect = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) };
    if (el) {
      el.style.left = layer.rect.x + 'px';
      el.style.top = layer.rect.y + 'px';
      el.style.width = layer.rect.w + 'px';
      el.style.height = layer.rect.h + 'px';
    }
    renderHandles();
    syncRectInputs();
    syncContextSize();
    updateSelInfo();
    markDirty();
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    renderCanvas();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

function syncRectInputs() {
  const layer = getSelected();
  if (!layer) return;
  for (const k of ['x', 'y', 'w', 'h']) {
    const input = document.querySelector(`#inspector [data-prop="rect.${k}"]`);
    if (input) input.value = layer.rect[k];
  }
}

function syncContextSize() {
  const layer = getSelected();
  if (!layer) return;
  const wIn = $('#ctxW'); const hIn = $('#ctxH');
  if (wIn) wIn.value = layer.rect.w;
  if (hIn) hIn.value = layer.rect.h;
}

// ---------- property setter ----------
function setProp(layer, path, value, { renderInspectorNow = false, skipCtx = false } = {}) {
  const parts = path.split('.');
  let obj = layer;
  for (let i = 0; i < parts.length - 1; i += 1) {
    obj[parts[i]] = obj[parts[i]] || {};
    obj = obj[parts[i]];
  }
  obj[parts[parts.length - 1]] = value;
  markDirty();
  renderCanvas();
  if (path === 'name' || path === 'type') renderLayers();
  if (path === 'type' || renderInspectorNow) renderInspector();
  else if (!skipCtx) renderContextBar();
}

function alignToCanvas(layer, mode) {
  const { w, h } = layer.rect;
  if (mode === 'left') layer.rect.x = 0;
  if (mode === 'centerH') layer.rect.x = Math.round((CANVAS.width - w) / 2);
  if (mode === 'right') layer.rect.x = CANVAS.width - w;
  if (mode === 'top') layer.rect.y = 0;
  if (mode === 'centerV') layer.rect.y = Math.round((CANVAS.height - h) / 2);
  if (mode === 'bottom') layer.rect.y = CANVAS.height - h;
  markDirty();
  renderCanvas();
  syncRectInputs();
  syncContextSize();
}

// ---------- layer ops ----------
function moveLayer(id, dir) {
  const sorted = [...layout.layers].sort((a, b) => (a.z || 0) - (b.z || 0));
  const idx = sorted.findIndex((l) => l.id === id);
  const other = sorted[idx + dir];
  if (!other) return;
  const cur = sorted[idx];
  const tmp = cur.z || 0;
  cur.z = other.z || 0;
  other.z = tmp;
  markDirty();
  renderLayers();
  renderCanvas();
}

function duplicateLayer(layer) {
  const copy = JSON.parse(JSON.stringify(layer));
  copy.id = 'el_' + Math.random().toString(36).slice(2, 8);
  copy.name = (layer.name || layer.type) + ' copy';
  copy.rect = { ...copy.rect, x: copy.rect.x + 24, y: copy.rect.y + 24 };
  copy.z = Math.max(0, ...layout.layers.map((l) => l.z || 0)) + 1;
  layout.layers.push(copy);
  selectedId = copy.id;
  markDirty();
  renderLayers();
  renderCanvas();
  renderInspector();
  return copy;
}

function deleteLayer(id) {
  layout.layers = layout.layers.filter((l) => l.id !== id);
  hiddenIds.delete(id);
  if (selectedId === id) selectedId = null;
  markDirty();
  renderLayers();
  renderCanvas();
  renderInspector();
}

function addLayer(type, preset = {}) {
  const def = DEFAULTS[type] || DEFAULTS.text;
  const layer = {
    id: 'el_' + Math.random().toString(36).slice(2, 8),
    name: preset.name || `${type} ${layout.layers.length + 1}`,
    type,
    rect: { ...def.rect, ...(preset.rect || {}) },
    style: { ...def.style, ...(preset.style || {}) },
    visibility: preset.visibility || [],
    z: Math.max(-1, ...layout.layers.map((l) => l.z || 0)) + 1,
  };
  if (preset.text != null) layer.text = preset.text;
  if (preset.src != null) layer.src = preset.src;
  if (preset.bind != null) layer.bind = preset.bind;
  if (preset.template != null) layer.template = preset.template;
  if (preset.heroName != null) layer.heroName = preset.heroName;
  if (type === 'heroImage' && !layer.heroName && !layer.bind) layer.heroName = 'Fanny';
  layout.layers.push(layer);
  selectedId = layer.id;
  markDirty();
  renderLayers();
  renderCanvas();
  renderInspector();
  return layer;
}

function renderLayers() {
  const ul = $('#layers');
  if (!ul) return;
  ul.innerHTML = '';
  [...layout.layers].sort((a, b) => (b.z || 0) - (a.z || 0)).forEach((layer) => {
    const li = document.createElement('li');
    li.classList.toggle('active', layer.id === selectedId);
    li.classList.toggle('hidden-layer', hiddenIds.has(layer.id));
    li.innerHTML = `
      <div class="ly-main">
        <span class="ly-name">${escapeAttr(layer.name || layer.id)}</span>
        <span class="ly-type">${escapeAttr(layer.type)} • z ${layer.z || 0}${isGhost(layer) ? ' • ghost' : ''}</span>
      </div>
      <div class="ly-actions">
        <button data-act="eye" title="Tampilkan/sembunyikan di editor">${hiddenIds.has(layer.id) ? '🙈' : '👁'}</button>
        <button data-act="up" title="Naikkan layer">↑</button>
        <button data-act="down" title="Turunkan layer">↓</button>
        <button data-act="dup" title="Duplikat">⧉</button>
        <button data-act="del" title="Hapus" class="danger">🗑</button>
      </div>`;
    li.addEventListener('click', () => select(layer.id));
    li.querySelectorAll('[data-act]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = btn.dataset.act;
        if (act === 'eye') { hiddenIds.has(layer.id) ? hiddenIds.delete(layer.id) : hiddenIds.add(layer.id); renderLayers(); renderCanvas(); }
        if (act === 'up') moveLayer(layer.id, 1);
        if (act === 'down') moveLayer(layer.id, -1);
        if (act === 'dup') duplicateLayer(layer);
        if (act === 'del') deleteLayer(layer.id);
      });
    });
    ul.appendChild(li);
  });
}

// ---------- inspector helpers ----------
function toColor(value) {
  return /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#ffffff';
}

function rangeRow(label, prop, min, max, val, unit = '') {
  return `<div class="range-row">
    <span class="rlabel">${label}</span>
    <input type="range" data-range="${prop}" min="${min}" max="${max}" value="${val}">
    <span class="rval" data-rval="${prop}">${val}${unit}</span>
  </div>`;
}

function colorRow(label, prop, val) {
  return `<div>
    <span class="rlabel" style="font-size:11px;font-weight:600;color:var(--muted)">${label}</span>
    <div class="color-row" style="margin-top:4px">
      <input type="color" data-prop="${prop}" value="${toColor(val)}">
      <input type="text" data-color-text="${prop}" value="${escapeAttr(val || '')}" spellcheck="false">
    </div>
  </div>`;
}

function isMediaType(t) { return ['image', 'video', 'heroImage'].includes(t); }

// ---------- context bar (ala Canva) ----------
function sizePropFor(layer, st) {
  if (layer.type === 'killScore') return ['style.numSize', st.numSize ?? 64];
  if (layer.type === 'teamPanel') return ['style.nameSize', st.nameSize ?? 26];
  if (layer.type === 'mvpCard') return ['style.playerSize', st.playerSize ?? 44];
  if (layer.type === 'draftBoard') return ['style.nameSize', st.nameSize ?? 15];
  return ['style.fontSize', st.fontSize ?? 28];
}

function colorPropFor(layer) {
  if (layer.type === 'frame') return 'style.borderColor';
  if (layer.type === 'teamPanel') return 'style.nameColor';
  if (layer.type === 'killScore') return 'style.blueColor';
  return 'style.color';
}

function renderContextBar() {
  const bar = $('#contextBar');
  if (!bar || !layout) return;
  const layer = getSelected();
  const rightGroup = `
    <span class="spacer"></span>
    <span class="ctx-sep"></span>
    <button id="ctxGrid" class="ctx-btn ${gridOn ? 'active' : ''}" title="Toggle grid">▦ Grid</button>
    <button id="ctxSnap" class="ctx-btn ${snapOn ? 'active' : ''}" title="Toggle snap 10px (Shift membalik)">🧲 Snap</button>
    <button id="ctxRaw" class="ctx-btn" title="Edit layout.json">{ } JSON</button>
    <button id="ctxReload" class="ctx-btn" title="Reload layout dari server">↻</button>`;

  if (!layer) {
    bar.innerHTML = `
      <span class="ctx-type"><span class="ctx-badge">Canvas</span> 1920 × 1080</span>
      <span class="ctx-sep"></span>
      <span class="ctx-hint">Klik elemen di canvas untuk mengedit — <b>semua layer terlihat</b> (ghost biru = tidak tampil di fase ini). <b>Drag &amp; drop file</b> ke canvas untuk upload.</span>
      ${rightGroup}`;
    bindContextCommon();
    return;
  }

  const st = layer.style || {};
  const [sizePath, sizeVal] = sizePropFor(layer, st);
  const colorPath = colorPropFor(layer);
  const colorVal = st[colorPath.split('.')[1]] || (layer.type === 'frame' ? '#f5c518' : '#ffffff');
  const hasFont = FONT_CTX_TYPES.includes(layer.type);
  const weight = Number(st.fontWeight ?? 700);
  const italic = st.fontStyle === 'italic';
  const align = st.align || 'left';
  const hasShadow = !!st.shadow;
  const chromaOn = !!st.chroma;

  bar.innerHTML = `
    <input id="ctxName" class="ctx-select" value="${escapeAttr(layer.name || layer.id)}" title="Nama layer" style="font-weight:700">
    <span class="ctx-badge ctx-type" style="padding:0"><span class="ctx-badge">${escapeAttr(layer.type)}</span></span>
    ${hasFont ? `<span class="ctx-sep"></span>
      <select id="ctxFont" class="ctx-select" title="Font">
        ${['Rajdhani, sans-serif', 'Inter, sans-serif', 'Segoe UI, sans-serif', 'Arial, sans-serif'].map((f) => `<option value="${escapeAttr(f)}" ${(st.fontFamily || '').startsWith(f.split(',')[0]) ? 'selected' : ''}>${f.split(',')[0]}</option>`).join('')}
      </select>
      <label class="ctx-size">Size <input id="ctxSize" type="number" min="6" max="300" value="${sizeVal}"></label>
      <button id="ctxBold" class="ctx-btn ${weight >= 700 ? 'active' : ''}" title="Bold"><span class="ctx-ico">B</span></button>
      <button id="ctxItalic" class="ctx-btn italic ${italic ? 'active' : ''}" title="Italic"><span class="ctx-ico">I</span></button>` : `
      <span class="ctx-sep"></span>
      <label class="ctx-size">Size <input id="ctxSize" type="number" min="6" max="300" value="${sizeVal}" title="Ukuran utama elemen ini"></label>`}
    ${hasFont ? `<span class="ctx-sep"></span>
      <span class="seg-row" style="padding:2px">
        ${['left', 'center', 'right'].map((a) => `<button data-ctx-align="${a}" class="${align === a ? 'active' : ''}" title="Align ${a}">${a === 'left' ? '⬅' : a === 'center' ? '↔' : '➡'}</button>`).join('')}
      </span>` : ''}
    <span class="ctx-sep"></span>
    <label class="ctx-color" title="Warna ${escapeAttr(colorPath)}"><input type="color" id="ctxColor" value="${toColor(colorVal)}"> Color</label>
    ${['box', 'frame', 'text'].includes(layer.type) ? `<button id="ctxStroke" class="ctx-btn ${st.border ? 'active' : ''}" title="Toggle stroke/border">✏️ Stroke</button>` : ''}
    <label class="ctx-color" title="Background solid"><input type="color" id="ctxBg" value="${toColor(/^#[0-9a-f]{6}$/i.test(st.background || '') ? st.background : '#1e293b')}"> BG</label>
    <button id="ctxBgNone" class="ctx-btn" title="Hapus background">∅</button>
    <button id="ctxShadow" class="ctx-btn ${hasShadow ? 'active' : ''}" title="Toggle shadow">Shadow</button>
    ${isMediaType(layer.type) ? `<button id="ctxChroma" class="ctx-btn ${chromaOn ? 'active' : ''}" title="Hapus latar hijau/biru/merah (chroma key)">✂️ Cutout</button>` : ''}
    <span class="ctx-sep"></span>
    <label class="ctx-size ctx-wh">W <input id="ctxW" type="number" value="${layer.rect.w}"></label>
    <label class="ctx-size ctx-wh">H <input id="ctxH" type="number" value="${layer.rect.h}"></label>
    <span class="pos-wrap">
      <button id="ctxPos" class="ctx-btn" title="Position / urutan layer">Position ▾</button>
      <div class="pos-menu" id="posMenu">
        <div class="pos-title">Position</div>
        <button data-pos="front">⬆ Bawa ke depan</button>
        <button data-pos="back">⬇ Kirim ke belakang</button>
        <div class="pos-title">Align ke canvas</div>
        <button data-pos="left">⬅ Rata kiri</button>
        <button data-pos="centerH">↔ Tengah horizontal</button>
        <button data-pos="right">Rata kanan ➡</button>
        <button data-pos="top">⬆ Rata atas</button>
        <button data-pos="centerV">↕ Tengah vertikal</button>
        <button data-pos="bottom">Rata bawah ⬇</button>
        <div class="pos-title">Layer</div>
        <button data-pos="dup">⧉ Duplikat</button>
        <button data-pos="del" style="color:var(--danger)">🗑 Hapus</button>
      </div>
    </span>
    ${rightGroup}`;
  bindContextBar(layer, { sizePath, colorPath });
  bindContextCommon();
}

function bindContextCommon() {
  $('#ctxGrid')?.addEventListener('click', (e) => {
    gridOn = !gridOn;
    stage.classList.toggle('show-grid', gridOn);
    renderContextBar();
  });
  $('#ctxSnap')?.addEventListener('click', () => {
    snapOn = !snapOn;
    renderContextBar();
    toast(snapOn ? 'Snap 10px aktif (Shift = bebas)' : 'Snap nonaktif (Shift = snap)');
  });
  $('#ctxRaw')?.addEventListener('click', () => {
    $('#rawText').value = JSON.stringify(layout, null, 2);
    $('#rawDialog').showModal();
  });
  $('#ctxReload')?.addEventListener('click', async () => {
    layout = await api('/api/layout');
    selectedId = null;
    hiddenIds.clear();
    suppressHist = true; markSaved(); suppressHist = false;
    historyStack = [JSON.stringify(layout)]; futureStack = []; updateUndoButtons();
    renderLayers(); renderCanvas(); renderInspector(); renderContextBar();
    toast('Layout reloaded');
  });
}

function bindContextBar(layer, { sizePath, colorPath }) {
  const st = layer.style || {};
  $('#ctxName')?.addEventListener('change', (e) => setProp(layer, 'name', e.target.value));
  $('#ctxFont')?.addEventListener('change', (e) => setProp(layer, 'style.fontFamily', e.target.value));
  $('#ctxSize')?.addEventListener('change', (e) => setProp(layer, sizePath, Number(e.target.value)));
  $('#ctxBold')?.addEventListener('click', () => setProp(layer, 'style.fontWeight', Number(st.fontWeight ?? 700) >= 700 ? 400 : 700, { renderInspectorNow: true }));
  $('#ctxItalic')?.addEventListener('click', () => setProp(layer, 'style.fontStyle', st.fontStyle === 'italic' ? 'normal' : 'italic', { renderInspectorNow: true }));
  $$('#contextBar [data-ctx-align]').forEach((b) => b.addEventListener('click', () => setProp(layer, 'style.align', b.dataset.ctxAlign, { renderInspectorNow: true })));
  $('#ctxColor')?.addEventListener('input', (e) => setProp(layer, colorPath, e.target.value, { skipCtx: true }));
  $('#ctxColor')?.addEventListener('change', () => renderContextBar());
  $('#ctxBg')?.addEventListener('input', (e) => setProp(layer, 'style.background', e.target.value, { skipCtx: true }));
  $('#ctxBg')?.addEventListener('change', () => renderContextBar());
  $('#ctxBgNone')?.addEventListener('click', () => setProp(layer, 'style.background', '', { renderInspectorNow: true }));
  $('#ctxShadow')?.addEventListener('click', () => setProp(layer, 'style.shadow', st.shadow ? '' : '0 3px 10px rgba(0,0,0,.75)', { renderInspectorNow: true }));
  $('#ctxStroke')?.addEventListener('click', () => setProp(layer, 'style.border', st.border ? '' : '2px solid #f5c518', { renderInspectorNow: true }));
  $('#ctxChroma')?.addEventListener('click', () => {
    layer.style = layer.style || {};
    layer.style.chroma = !layer.style.chroma;
    if (layer.style.chroma && !layer.style.chromaColor) layer.style.chromaColor = '#00ff00';
    markDirty(); renderCanvas(); renderInspector();
    toast(layer.style.chroma ? 'Cutout aktif — atur hijau/biru/merah & toleransi di Inspector / tab Cutout' : 'Cutout nonaktif');
  });
  $('#ctxW')?.addEventListener('change', (e) => { layer.rect.w = Math.max(16, Number(e.target.value) || 16); markDirty(); renderCanvas(); syncRectInputs(); });
  $('#ctxH')?.addEventListener('change', (e) => { layer.rect.h = Math.max(16, Number(e.target.value) || 16); markDirty(); renderCanvas(); syncRectInputs(); });

  const posBtn = $('#ctxPos');
  const posMenu = $('#posMenu');
  posBtn?.addEventListener('click', (e) => { e.stopPropagation(); posMenu.classList.toggle('open'); });
  posMenu?.querySelectorAll('[data-pos]').forEach((b) => {
    b.addEventListener('click', () => {
      posMenu.classList.remove('open');
      const act = b.dataset.pos;
      if (act === 'front') { layer.z = Math.max(...layout.layers.map((l) => l.z || 0)) + 1; markDirty(); renderCanvas(); renderLayers(); }
      else if (act === 'back') { layer.z = Math.min(0, ...layout.layers.map((l) => l.z || 0)) - 1; markDirty(); renderCanvas(); renderLayers(); }
      else if (act === 'dup') duplicateLayer(layer);
      else if (act === 'del') deleteLayer(layer.id);
      else alignToCanvas(layer, act);
    });
  });
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('.pos-wrap')) $('#posMenu')?.classList.remove('open');
});

// ---------- inspector ----------
function renderInspector() {
  const box = $('#inspector');
  const layer = getSelected();
  renderContextBar();
  if (!layer) {
    box.innerHTML = `<div class="insp-empty">
      <h3>Inspector</h3>
      <p>Pilih elemen di canvas atau tab Layers. Semua layer tampil di editor — yang <b>ghost biru</b> berarti tidak tampil di fase saat ini (tapi tetap bisa diedit &amp; di-resize).</p>
      <ul>
        <li><b>Timer</b> &amp; score hanya muncul di fase LIVE saat siaran — di editor tetap bisa dipilih &amp; diatur kapan pun</li>
        <li>Foto hero: klik fotonya, tarik <b>handle sudut</b> atau isi W/H di toolbar atas</li>
        <li>Upload foto di tab <b>Uploads</b>, lalu <b>Cutout</b> untuk hapus green/blue/red screen</li>
      </ul>
    </div>`;
    return;
  }
  const r = layer.rect;
  const st = layer.style || {};
  const vis = layer.visibility || [];
  const checked = (phase) => (vis.length === 0 ? true : vis.includes(phase));
  const isMedia = isMediaType(layer.type);
  const fontSizes = st.fontSize ?? 28;

  let sections = '';

  sections += `
    <details class="insp-section" open>
      <summary>Layout</summary>
      <div class="insp-body">
        <label class="field">Name <input data-prop="name" value="${escapeAttr(layer.name || '')}"></label>
        <label class="field">Type
          <select data-prop="type">
            ${Object.keys(DEFAULTS).map((t) => `<option value="${t}" ${t === layer.type ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        </label>
        <div class="grid4">
          <label class="field">X<input type="number" data-prop="rect.x" value="${r.x}"></label>
          <label class="field">Y<input type="number" data-prop="rect.y" value="${r.y}"></label>
          <label class="field">W<input type="number" data-prop="rect.w" value="${r.w}"></label>
          <label class="field">H<input type="number" data-prop="rect.h" value="${r.h}"></label>
        </div>
        <label class="field">Z-Order <input type="number" data-prop="z" value="${layer.z || 0}"></label>
        <div class="align-row">
          <button data-align-canvas="left">⬅ Left</button>
          <button data-align-canvas="centerH">↔ Center</button>
          <button data-align-canvas="right">Right ➡</button>
        </div>
        <div class="align-row">
          <button data-align-canvas="top">⬆ Top</button>
          <button data-align-canvas="centerV">↕ Middle</button>
          <button data-align-canvas="bottom">Bottom ⬇</button>
        </div>
      </div>
    </details>

    <details class="insp-section" open>
      <summary>Content &amp; Data</summary>
      <div class="insp-body">
        <label class="field">Binding <input data-prop="bind" placeholder="match.timer • teams.blue.tag • mvp.hero" value="${escapeAttr(layer.bind || '')}"></label>
        <label class="field">Template <input data-prop="template" placeholder="{event.round} • {event.bo}" value="${escapeAttr(layer.template || '')}"></label>
        <label class="field">Static Text ${layer.type === 'frame' ? '(label frame)' : ''} <input data-prop="text" value="${escapeAttr(layer.text || '')}"></label>
        ${layer.type === 'heroImage' ? `<label class="field">Hero Name (statis) <input data-prop="heroName" list="heroList" placeholder="Fanny" value="${escapeAttr(layer.heroName || '')}"></label>` : ''}
        ${isMedia ? `<label class="field">${layer.type === 'video' ? 'Video URL / Path' : 'Image URL / Path'} <input data-prop="src" placeholder="/assets/uploads/foto.png atau https://…" value="${escapeAttr(layer.src || '')}"></label>` : ''}
        <div class="grid2">
          <label class="field">Prefix <input data-prop="prefix" value="${escapeAttr(layer.prefix || '')}"></label>
          <label class="field">Suffix <input data-prop="suffix" value="${escapeAttr(layer.suffix || '')}"></label>
        </div>
        ${isMedia ? `<label class="field">Fit
          <select data-prop="style.fit">
            ${['contain', 'cover', 'fill'].map((f) => `<option value="${f}" ${(st.fit || (layer.type === 'heroImage' ? 'cover' : 'contain')) === f ? 'selected' : ''}>${f}</option>`).join('')}
          </select>
        </label>` : ''}
        ${layer.type === 'timer' ? `<div class="tips">Timer membaca <b>state.match.timer</b> (atau Binding di atas). Atur font di Style / toolbar atas, jalankan dari Broadcast Control.</div>` : ''}
        ${layer.type === 'heroImage' ? `<div class="tips">Portrait otomatis dari nama hero / binding. Resize langsung pakai <b>handle sudut</b> atau W/H di toolbar atas.</div>` : ''}
      </div>
    </details>

    <details class="insp-section" open>
      <summary>Style</summary>
      <div class="insp-body">
        ${rangeRow('Font Size', 'style.fontSize', 8, 180, fontSizes, 'px')}
        <label class="field">Font Family
          <select data-prop="style.fontFamily">
            ${['Rajdhani, sans-serif', 'Inter, sans-serif', 'Segoe UI, sans-serif', 'Arial, sans-serif', 'Consolas, monospace'].map((f) => `<option value="${escapeAttr(f)}" ${(st.fontFamily || '').startsWith(f.split(',')[0]) ? 'selected' : ''}>${f.split(',')[0]}</option>`).join('')}
          </select>
        </label>
        <div class="grid2">
          <label class="field">Font Weight
            <select data-prop="style.fontWeight">
              ${[400, 500, 600, 700, 800].map((w) => `<option value="${w}" ${String(st.fontWeight ?? 700) === String(w) ? 'selected' : ''}>${w}</option>`).join('')}
            </select>
          </label>
          <label class="field">Align
            <div class="seg-row">
              ${['left', 'center', 'right'].map((a) => `<button data-align="${a}" class="${(st.align || 'left') === a ? 'active' : ''}">${a === 'left' ? '⬅' : a === 'center' ? '↔' : '➡'}</button>`).join('')}
            </div>
          </label>
        </div>
        ${colorRow('Text Color', 'style.color', toColor(st.color || '#ffffff'))}
        <label class="field">Background (CSS) <input data-prop="style.background" placeholder="rgba(8,12,20,0.8) / gradient / #0f172a" value="${escapeAttr(st.background || '')}"></label>
        <label class="field">Border (CSS) <input data-prop="style.border" placeholder="2px solid #f5c518" value="${escapeAttr(st.border || '')}"></label>
        ${rangeRow('Radius', 'style.radius', 0, 999, st.radius ?? 0, 'px')}
        ${rangeRow('Opacity', 'style.opacityPercent', 0, 100, Math.round((st.opacity ?? 1) * 100), '%')}
        ${rangeRow('Letter Spacing', 'style.letterSpacing', 0, 24, st.letterSpacing ?? 0, 'px')}
        ${rangeRow('Padding', 'style.padding', 0, 64, st.padding ?? 0, 'px')}
        <label class="field">Text Shadow <input data-prop="style.shadow" placeholder="0 2px 8px rgba(0,0,0,.8)" value="${escapeAttr(st.shadow || '')}"></label>
      </div>
    </details>`;

  if (layer.type === 'frame') {
    sections += `
    <details class="insp-section" open>
      <summary>Frame</summary>
      <div class="insp-body">
        <label class="field">Frame Style
          <select data-prop="style.frameStyle">
            ${[['border', 'Border penuh'], ['corners', 'Sudut saja (corners)'], ['double', 'Double border']].map(([v, lbl]) => `<option value="${v}" ${(st.frameStyle || 'border') === v ? 'selected' : ''}>${lbl}</option>`).join('')}
          </select>
        </label>
        ${rangeRow('Border Width', 'style.borderWidth', 1, 28, st.borderWidth ?? 4, 'px')}
        ${colorRow('Border Color', 'style.borderColor', st.borderColor || '#f5c518')}
        <label class="field">Border Style
          <select data-prop="style.borderStyle">
            ${['solid', 'dashed', 'dotted', 'double'].map((v) => `<option value="${v}" ${(st.borderStyle || 'solid') === v ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
        </label>
        ${rangeRow('Corner Length', 'style.cornerLength', 16, 220, st.cornerLength ?? 64, 'px')}
        ${rangeRow('Label Size', 'style.labelSize', 10, 48, st.labelSize ?? 16, 'px')}
      </div>
    </details>`;
  }

  if (layer.type === 'teamPanel') {
    sections += `
    <details class="insp-section" open>
      <summary>Team Panel</summary>
      <div class="insp-body">
        ${rangeRow('Logo Size', 'style.logoSize', 28, 180, st.logoSize ?? 64, 'px')}
        ${rangeRow('Name Size', 'style.nameSize', 12, 72, st.nameSize ?? 26, 'px')}
        ${rangeRow('Tag Size', 'style.tagSize', 9, 44, st.tagSize ?? 16, 'px')}
        ${colorRow('Name Color', 'style.nameColor', st.nameColor || '#ffffff')}
        ${colorRow('Tag Color', 'style.tagColor', st.tagColor || '#f5c518')}
      </div>
    </details>`;
  }

  if (layer.type === 'killScore') {
    sections += `
    <details class="insp-section" open>
      <summary>Kill Score</summary>
      <div class="insp-body">
        ${rangeRow('Number Size', 'style.numSize', 20, 160, st.numSize ?? 64, 'px')}
        ${rangeRow('Tag Size', 'style.tagSize', 9, 40, st.tagSize ?? 18, 'px')}
        ${colorRow('Blue Team Color', 'style.blueColor', st.blueColor || '#60a5fa')}
        ${colorRow('Red Team Color', 'style.redColor', st.redColor || '#f87171')}
      </div>
    </details>`;
  }

  if (layer.type === 'mvpCard') {
    sections += `
    <details class="insp-section" open>
      <summary>MVP Card</summary>
      <div class="insp-body">
        ${rangeRow('Image Size', 'style.imgSize', 50, 340, st.imgSize ?? 150, 'px')}
        ${rangeRow('Player Size', 'style.playerSize', 18, 100, st.playerSize ?? 44, 'px')}
        ${rangeRow('Hero Size', 'style.heroSize', 12, 56, st.heroSize ?? 22, 'px')}
        ${rangeRow('Title Size', 'style.titleSize', 10, 56, st.titleSize ?? 22, 'px')}
        ${rangeRow('KDA Size', 'style.kdaSize', 10, 44, st.kdaSize ?? 18, 'px')}
      </div>
    </details>`;
  }

  if (isMedia) {
    sections += `
    <details class="insp-section" open>
      <summary>Chroma Key — Hapus Green/Blue/Red</summary>
      <div class="insp-body">
        <label class="toggle-row"><input type="checkbox" data-prop="style.chroma" ${st.chroma ? 'checked' : ''}> Aktifkan chroma key (hapus latar)</label>
        <div class="chroma-presets">
          <button data-chroma="#00ff00"><span class="swatch" style="background:#00ff00"></span>Green</button>
          <button data-chroma="#0000ff"><span class="swatch" style="background:#0000ff"></span>Blue</button>
          <button data-chroma="#ff0000"><span class="swatch" style="background:#ff0000"></span>Red</button>
        </div>
        ${colorRow('Key Color', 'style.chromaColor', st.chromaColor || '#00ff00')}
        ${rangeRow('Tolerance', 'style.chromaTolerance', 0, 220, st.chromaTolerance ?? 80)}
        ${rangeRow('Softness', 'style.chromaSoftness', 1, 160, st.chromaSoftness ?? 40)}
        ${rangeRow('Spill Kill', 'style.chromaSpill', 0, 100, st.chromaSpill ?? 40, '%')}
        <div class="tips">Naikkan <b>Tolerance</b> kalau pinggiran latar masih terlihat; naikkan <b>Softness</b> untuk tepi lebih halus. Upload dari tab Uploads agar tanpa batasan CORS.</div>
      </div>
    </details>`;
  }

  if (layer.type === 'draftBoard') {
    sections += `
    <details class="insp-section" open>
      <summary>Teks Header Draft</summary>
      <div class="insp-body">
        <label class="field">Label kecil <input data-prop="style.headerKicker" value="${escapeAttr(st.headerKicker ?? 'FIELD REPORT / DRAFT')}"></label>
        <label class="field">Judul event <input data-prop="style.headerTitleOverride" placeholder="Ikuti Event Name" value="${escapeAttr(st.headerTitleOverride || '')}"></label>
        <label class="field">Detail ronde / BO <input data-prop="style.headerMetaOverride" placeholder="Ikuti Round dan BO" value="${escapeAttr(st.headerMetaOverride || '')}"></label>
        <div class="tips">Kosongkan judul atau detail untuk mengikuti pengaturan Broadcast Control.</div>
      </div>
    </details>
    <details class="insp-section" open>
      <summary>Latar Belakang Draft</summary>
      <div class="insp-body">
        <div class="tips">Pilih area yang ditandai: satu gambar bisa dipakai untuk semua area atau unggah latar berbeda per area. Latar statis sampai diganti manual. Perubahan tayang setelah menekan <b>Save</b>.</div>
        <label class="field">Area latar
          <select id="draftBgTarget">
            <option value="all">Semua area (menyatu)</option>
            <option value="top">Bagian atas (ban &amp; tim)</option>
            <option value="blue">Sisi kiri (pick biru)</option>
            <option value="center">Bagian tengah</option>
            <option value="red">Sisi kanan (pick merah)</option>
          </select>
        </label>
        <label class="field">Pilih gambar latar
          <input id="draftBgFile" type="file" accept="image/*">
        </label>
        <button id="draftBgApply" class="insp-action" type="button">Unggah &amp; Terapkan</button>
        <button id="draftBgReset" class="insp-action" type="button">Reset Latar</button>
        <div class="tips" id="draftBgStatus">${st.backgroundImage ? 'Latar kustom aktif untuk semua area.' : 'Tanpa latar kustom.'} ${['top', 'blue', 'center', 'red'].filter((key) => st[`background${key[0].toUpperCase()}${key.slice(1)}Image`]).map((key) => ({ top: 'atas', blue: 'kiri', center: 'tengah', red: 'kanan' })[key]).join(', ')}</div>
      </div>
    </details>
    <details class="insp-section" open>
      <summary>Panel Tengah</summary>
      <div class="insp-body">
        <label class="toggle-row"><input type="checkbox" data-prop="style.showCenterInfo" ${st.showCenterInfo ? 'checked' : ''}> Tampilkan isi panel tengah</label>
        <div class="tips">Matikan untuk menghilangkan tulisan, logo, timer, dan ikon di panel tengah tanpa menghapus latar panel.</div>
      </div>
    </details>
    <details class="insp-section" open>
      <summary>Hero Cards</summary>
      <div class="insp-body">
        <label class="field">Card Mode
          <select data-prop="style.cardFit">
            <option value="frame" ${(st.cardFit || 'frame') === 'frame' ? 'selected' : ''}>Ikuti Frame (otomatis memenuhi frame)</option>
            <option value="fixed" ${st.cardFit === 'fixed' ? 'selected' : ''}>Ukuran tetap (Card Width/Height)</option>
          </select>
        </label>
        ${rangeRow('Card Scale', 'style.cardScalePercent', 20, 100, Math.round((st.cardScale ?? 1) * 100), '%')}
        ${rangeRow('Card Width (fixed)', 'style.cardW', 70, 260, st.cardW ?? 132, 'px')}
        ${rangeRow('Card Height', 'style.cardH', 90, 340, st.cardH ?? 185, 'px')}
        ${rangeRow('Card Gap', 'style.cardGap', 0, 28, st.cardGap ?? 8, 'px')}
        ${rangeRow('Name Size', 'style.nameSize', 10, 36, st.nameSize ?? 15, 'px')}
        ${rangeRow('Team Size', 'style.teamSize', 14, 48, st.teamSize ?? 26, 'px')}
        <label class="toggle-row"><input type="checkbox" data-prop="style.showPortrait" ${st.showPortrait !== false ? 'checked' : ''}> Tampilkan portrait hero</label>
        <label class="toggle-row"><input type="checkbox" data-prop="style.showRole" ${st.showRole ? 'checked' : ''}> Tampilkan role hero</label>
        <div class="tips">Mode <b>Ikuti Frame</b>: besar kecilkan <b>frame Draft Board</b> (tarik handle sudutnya) — kartu hero otomatis mengikuti dan memenuhi frame, langsung berubah saat di-drag. <b>Card Scale</b> memperkecil kartu dari ukuran frame. Kartu ban otomatis grayscale + coret merah.</div>
      </div>
    </details>`;
  }

  sections += `
    <details class="insp-section" open>
      <summary>Visibility</summary>
      <div class="insp-body">
        <div class="vis-row">
          ${PHASES.map((p) => `<label class="vis-chip"><input type="checkbox" data-vis="${p}" ${checked(p) ? 'checked' : ''}> ${p}</label>`).join('')}
        </div>
        <div class="tips">Semua tercentang = tampil di semua fase. Di editor elemen di luar fase tetap terlihat sebagai <b>ghost</b> dan bisa diedit.</div>
      </div>
    </details>`;

  box.innerHTML = `
    <div class="insp-head">
      <div class="insp-type">${escapeAttr(layer.type)}</div>
      <div class="insp-head-btns">
        <button id="dupLayer">⧉ Duplicate</button>
        <button id="delLayer" class="danger">🗑 Delete</button>
      </div>
    </div>
    ${sections}`;

  box.querySelectorAll('[data-prop]').forEach((input) => {
    input.addEventListener('change', () => {
      const val = input.type === 'checkbox' ? input.checked : input.type === 'number' ? Number(input.value) : input.value;
      setProp(layer, input.dataset.prop, val);
    });
  });
  box.querySelectorAll('[data-range]').forEach((input) => {
    input.addEventListener('input', () => {
      const prop = input.dataset.range;
      const v = Number(input.value);
      const out = box.querySelector(`[data-rval="${prop}"]`);
      if (prop === 'style.opacityPercent') {
        if (out) out.textContent = v + '%';
        setProp(layer, 'style.opacity', v / 100, { skipCtx: true });
      } else if (prop === 'style.cardScalePercent') {
        if (out) out.textContent = v + '%';
        setProp(layer, 'style.cardScale', v / 100, { skipCtx: true });
      } else {
        if (out) out.textContent = v + (prop.includes('Size') || prop.includes('Width') || prop.includes('Height') || prop.includes('Length') || prop.includes('Radius') || prop.includes('Spacing') || prop.includes('Padding') || prop.includes('Gap') ? 'px' : '');
        setProp(layer, prop, v, { skipCtx: true });
      }
    });
    input.addEventListener('change', () => renderContextBar());
  });
  box.querySelectorAll('input[type="color"][data-prop]').forEach((input) => {
    input.addEventListener('input', () => {
      setProp(layer, input.dataset.prop, input.value, { skipCtx: true });
      const t = box.querySelector(`[data-color-text="${input.dataset.prop}"]`);
      if (t) t.value = input.value;
    });
    input.addEventListener('change', () => renderContextBar());
  });
  box.querySelectorAll('[data-color-text]').forEach((input) => {
    input.addEventListener('change', () => {
      setProp(layer, input.dataset.colorText, input.value);
      renderInspector();
    });
  });
  box.querySelectorAll('[data-align]').forEach((btn) => {
    btn.addEventListener('click', () => setProp(layer, 'style.align', btn.dataset.align, { renderInspectorNow: true }));
  });
  box.querySelectorAll('[data-align-canvas]').forEach((btn) => {
    btn.addEventListener('click', () => alignToCanvas(layer, btn.dataset.alignCanvas));
  });
  box.querySelectorAll('[data-chroma]').forEach((btn) => {
    btn.addEventListener('click', () => {
      layer.style = layer.style || {};
      layer.style.chromaColor = btn.dataset.chroma;
      layer.style.chroma = true;
      markDirty();
      renderCanvas();
      renderInspector();
      toast('Chroma key: ' + btn.textContent.trim());
    });
  });
  box.querySelectorAll('[data-vis]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const picked = [...box.querySelectorAll('[data-vis]')].filter((c) => c.checked).map((c) => c.dataset.vis);
      layer.visibility = picked.length === PHASES.length ? [] : picked;
      markDirty();
      renderCanvas();
    });
  });
  $('#draftBgApply')?.addEventListener('click', async () => {
    const file = $('#draftBgFile')?.files?.[0];
    if (!file) { toast('Pilih gambar latar terlebih dahulu', true); return; }
    try {
      const up = await uploadOne(file);
      layer.style = layer.style || {};
      const target = $('#draftBgTarget')?.value || 'all';
      const props = { top: 'backgroundTopImage', blue: 'backgroundBlueImage', center: 'backgroundCenterImage', red: 'backgroundRedImage' };
      if (target === 'all') {
        layer.style.backgroundImage = up.path;
        Object.values(props).forEach((prop) => delete layer.style[prop]);
      } else {
        layer.style[props[target]] = up.path;
      }
      markDirty();
      renderCanvas();
      renderInspector();
      toast('Latar diterapkan. Tekan Save untuk menayangkan.');
    } catch (e) { toast('Upload latar gagal: ' + e.message, true); }
  });
  $('#draftBgReset')?.addEventListener('click', () => {
    layer.style = layer.style || {};
    const target = $('#draftBgTarget')?.value || 'all';
    const props = { top: 'backgroundTopImage', blue: 'backgroundBlueImage', center: 'backgroundCenterImage', red: 'backgroundRedImage' };
    if (target === 'all') {
      delete layer.style.backgroundImage;
      Object.values(props).forEach((prop) => delete layer.style[prop]);
    } else delete layer.style[props[target]];
    markDirty();
    renderCanvas();
    renderInspector();
    toast('Latar tema dipulihkan. Tekan Save untuk menayangkan.');
  });
  $('#dupLayer')?.addEventListener('click', () => duplicateLayer(layer));
  $('#delLayer')?.addEventListener('click', () => deleteLayer(layer.id));
}

// ---------- draft manual picker ----------
function usedHeroMap() {
  const map = new Map();
  for (const side of ['blue', 'red']) {
    for (const action of ['ban', 'pick']) {
      const list = action === 'ban' ? state?.draft?.[side]?.bans : state?.draft?.[side]?.picks;
      (list || []).forEach((h, i) => {
        if (h) map.set(normalizeHero(h), `${action === 'ban' ? 'BAN' : 'PICK'} ${i + 1} ${side.toUpperCase()}`);
      });
    }
  }
  return map;
}

function draftSignature() {
  const d = state?.draft;
  if (!d) return '';
  return [d.step, ...(d.blue?.bans || []), '|', ...(d.blue?.picks || []), '|', ...(d.red?.bans || []), '|', ...(d.red?.picks || []), '|', editingSlot ? `${editingSlot.side}-${editingSlot.action}-${editingSlot.index}` : ''].join(',');
}

function renderDraftBanner() {
  const host = $('#draftBanner');
  if (!host) return;
  if (!editingSlot) { host.innerHTML = ''; return; }
  const cur = (editingSlot.action === 'ban' ? state?.draft?.[editingSlot.side]?.bans : state?.draft?.[editingSlot.side]?.picks)?.[editingSlot.index] || '(kosong)';
  host.innerHTML = `<div class="edit-banner">
    <div>Ganti slot <b>${editingSlot.side.toUpperCase()} ${editingSlot.action.toUpperCase()} ${editingSlot.index + 1}</b> (sekarang: ${escapeAttr(cur)})<br><span class="muted">klik hero di bawah untuk mengganti</span></div>
    <div class="edit-banner-btns">
      <button id="draftClearSlot">Kosongkan</button>
      <button id="draftCancelSlot">Batal</button>
    </div>
  </div>`;
  $('#draftClearSlot')?.addEventListener('click', async () => {
    try {
      await api('/api/draft/clear-slot', { method: 'POST', body: JSON.stringify(editingSlot) });
      editingSlot = null;
      toast('Slot dikosongkan');
    } catch (e) { toast(e.message, true); }
    lastDraftSig = '';
    refreshDraftPanel(true);
  });
  $('#draftCancelSlot')?.addEventListener('click', () => {
    editingSlot = null;
    lastDraftSig = '';
    refreshDraftPanel(true);
  });
}

function renderDraftTurn() {
  const host = $('#draftTurn');
  if (!host) return;
  const t = state?.draft?.turn;
  const tag = (side) => state?.teams?.[side]?.tag || side.toUpperCase();
  if (!t) { host.innerHTML = ''; return; }
  if (t.complete) {
    host.innerHTML = '<div class="tips">✅ Draft selesai (20/20)</div>';
    return;
  }
  const list = t.action === 'ban' ? state.draft[t.side].bans : state.draft[t.side].picks;
  const nextIdx = (list || []).filter(Boolean).length + 1;
  host.innerHTML = `<div class="tips" style="border-color:var(--gold)">Giliran: <b>${escapeAttr(tag(t.side))} — ${escapeAttr(t.phase)} • ${escAction(t.action)} ${nextIdx}</b> &nbsp;<span class="muted">Step ${t.step}/${t.total}</span></div>`;
}
function escAction(a) { return String(a || '').toUpperCase(); }

function renderDraftHeroGrid() {
  const wrap = $('#draftHeroGrid');
  if (!wrap) return;
  const q = normalizeHero($('#draftSearch')?.value || '');
  const used = usedHeroMap();
  const currentSlotHero = editingSlot
    ? (editingSlot.action === 'ban' ? state?.draft?.[editingSlot.side]?.bans : state?.draft?.[editingSlot.side]?.picks)?.[editingSlot.index]
    : null;
  const list = heroes.filter((h) => !q || normalizeHero(h.name).includes(q));
  wrap.innerHTML = list.length ? list.map((h) => {
    const usedBy = used.get(normalizeHero(h.name));
    const isCurrent = currentSlotHero && normalizeHero(h.name) === normalizeHero(currentSlotHero);
    const disabled = usedBy && !isCurrent;
    return `<button class="hero-thumb draft-hero ${disabled ? 'used' : ''}" data-hero="${escapeAttr(h.name)}" ${disabled ? 'disabled' : ''} title="${escapeAttr(h.name)}${usedBy ? ' — sudah dipakai: ' + escapeAttr(usedBy) : ''}">
      <img src="${escapeAttr(h.portrait)}" alt="${escapeAttr(h.name)}" loading="lazy">
      <span>${escapeAttr(h.name)}</span>
      ${disabled ? `<span class="used-badge">${escapeAttr(usedBy)}</span>` : `<span class="used-badge role">${escapeAttr((h.class || '').split(',')[0])}</span>`}
    </button>`;
  }).join('') : '<div class="empty-note">Hero tidak ditemukan.</div>';
  wrap.querySelectorAll('[data-hero]').forEach((b) => {
    b.addEventListener('click', () => pickDraftHero(b.dataset.hero));
  });
}

async function pickDraftHero(hero) {
  try {
    if (editingSlot) {
      await api('/api/draft/set-slot', { method: 'POST', body: JSON.stringify({ ...editingSlot, hero }) });
      toast(`${editingSlot.side.toUpperCase()} ${editingSlot.action.toUpperCase()} ${editingSlot.index + 1} = ${hero}`);
      editingSlot = null;
    } else {
      await api('/api/draft/confirm', { method: 'POST', body: JSON.stringify({ hero }) });
      toast(hero + ' masuk draft');
    }
  } catch (e) {
    toast(e.message, true);
    return;
  }
  lastDraftSig = '';
  refreshDraftPanel(true);
}

function renderDraftSlots() {
  const host = $('#draftSlots');
  if (!host) return;
  const tag = (side) => state?.teams?.[side]?.tag || side.toUpperCase();
  const row = (side, action) => {
    const list = action === 'ban' ? state?.draft?.[side]?.bans : state?.draft?.[side]?.picks;
    const chips = Array.from({ length: 5 }, (_, i) => {
      const h = list?.[i] || '';
      const active = editingSlot && editingSlot.side === side && editingSlot.action === action && editingSlot.index === i;
      return `<span class="slot-chip ${h ? 'filled' : 'empty'} ${active ? 'editing' : ''}" data-slot="${side}:${action}:${i}" title="${escapeAttr(h || 'kosong — klik untuk isi')}">
        ${h ? `<b>${escapeAttr(h)}</b><button data-clear="${side}:${action}:${i}" title="Kosongkan">✕</button>` : `#${i + 1}`}
      </span>`;
    }).join('');
    return `<div class="slot-row"><span class="slot-row-label">${action.toUpperCase()}</span>${chips}</div>`;
  };
  host.innerHTML = ['blue', 'red'].map((side) => `
    <div class="slot-team ${side}">${escapeAttr(tag(side))}</div>
    ${row(side, 'ban')}${row(side, 'pick')}`).join('');
  host.querySelectorAll('[data-slot]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const [side, action, idx] = chip.dataset.slot.split(':');
      openSlotPicker({ side, action, index: Number(idx) });
    });
  });
  host.querySelectorAll('[data-clear]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const [side, action, idx] = btn.dataset.clear.split(':');
      try {
        await api('/api/draft/clear-slot', { method: 'POST', body: JSON.stringify({ side, action, index: Number(idx) }) });
        toast('Slot dikosongkan');
      } catch (err) { toast(err.message, true); }
      lastDraftSig = '';
      refreshDraftPanel(true);
    });
  });
}

function refreshDraftPanel(force = false) {
  if (activeTab !== 'draft' || !$('#draftHeroGrid')) return;
  renderDraftTurn();
  const sig = draftSignature();
  if (force || sig !== lastDraftSig) {
    lastDraftSig = sig;
    renderDraftBanner();
    renderDraftHeroGrid();
    renderDraftSlots();
  }
}

// ---------- auto detect helpers ----------
async function saveRegions() {
  if (!detectRegions) return;
  try { detectRegions = await api('/api/detect/regions', { method: 'PUT', body: JSON.stringify(detectRegions) }); }
  catch (e) { toast('Simpan region gagal: ' + e.message, true); }
}

function renderDetectResults() {
  const host = $('#detectResults');
  if (!host) return;
  const det = detectStatus?.lastDetection;
  if (!det) {
    host.innerHTML = '<div class="empty-note">Belum ada hasil deteksi.<br>Jalankan script auto-detect dari PC kamu.</div>';
    return;
  }
  const found = (det.slots || []).filter((s) => s.hero);
  const time = new Date(det.at).toLocaleTimeString('id-ID');
  host.innerHTML = `<div class="muted small" style="margin-bottom:8px">Terakhir: ${time} • sumber: ${escapeAttr(det.source || '-')} • ${found.length} slot terdeteksi${detectStatus.mode === 'auto' ? ' (mode AUTO: langsung diterapkan)' : ''}</div>` +
    (found.length ? found.map((s) => `
      <div class="det-row">
        <span class="det-slot ${s.side}">${s.side === 'blue' ? '🔵' : '🔴'} ${s.action}${Number(s.index) + 1}</span>
        <span class="det-hero">${escapeAttr(s.hero)}</span>
        <span class="det-bar"><span class="det-fill" style="width:${Math.round((s.score || 0) * 100)}%"></span></span>
        <span class="det-score">${Math.round((s.score || 0) * 100)}%</span>
      </div>`).join('') : '<div class="empty-note">Tidak ada hero terdeteksi di frame terakhir.<br>Kalibrasi kotak slot dulu di atas, lalu jalankan ulang script-nya.</div>');
}

function updateDetectStatusLine() {
  const host = $('#detectStatusLine');
  if (!host || !detectStatus) return;
  const modeTxt = { shadow: 'Shadow — deteksi cuma dicatat, draft TIDAK berubah.', semi: 'Semi-auto — deteksi tampil di sini, klik Terapkan untuk memasukkannya ke draft.', auto: 'AUTO — hasil deteksi langsung masuk draft.' }[detectStatus.mode] || '';
  host.innerHTML = `<div class="tips" style="border-color:${detectStatus.mode === 'auto' ? 'var(--gold)' : 'var(--line)'}"><b>Mode: ${escapeAttr(detectStatus.mode.toUpperCase())}</b> — ${modeTxt}</div>`;
  const btn = $('#detectApplyBtn');
  if (btn) btn.disabled = !detectStatus.lastDetection;
}

// ---------- side panels (Tabs ala Canva) ----------
function elementGridHtml(items) {
  return `<div class="element-grid">${items.map(([type, icon, label]) => `<button class="el-btn" data-add="${type}"><span class="el-icon">${icon}</span><span class="el-name">${label}</span></button>`).join('')}</div>`;
}

async function refreshUploads() {
  uploads = await api('/api/uploads').catch(() => []);
  if (activeTab === 'uploads') renderSidePanel();
}

function uploadItemHtml(u) {
  const media = u.isVideo
    ? `<video class="thumb" src="${escapeAttr(u.path)}" muted preload="metadata"></video>`
    : `<img class="thumb" src="${escapeAttr(u.path)}" alt="" loading="lazy">`;
  return `<div class="upload-item" data-upload="${escapeAttr(u.path)}">
    ${media}
    <div class="uname" title="${escapeAttr(u.name)}">${escapeAttr(u.name)} • ${fmtSize(u.size)}</div>
    <div class="uactions">
      <button data-uact="insert" title="Tambah ke canvas">+ Insert</button>
      <button data-uact="cutout" title="Insert + hapus green screen">✂️ GS</button>
      <button data-uact="set" title="Pakai di elemen terpilih">Set</button>
      <button data-uact="del" class="danger" title="Hapus file">🗑</button>
    </div>
  </div>`;
}

function bindUploadActions() {
  $$('#sideContent [data-upload]').forEach((item) => {
    const path = item.dataset.upload;
    const u = uploads.find((x) => x.path === path);
    if (!u) return;
    item.querySelectorAll('[data-uact]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const act = btn.dataset.uact;
        const type = u.isVideo ? 'video' : 'image';
        if (act === 'insert') addLayer(type, { src: u.path, name: u.name });
        else if (act === 'cutout') {
          if (u.isVideo) addLayer('video', { src: u.path, name: u.name, style: { chroma: true, chromaColor: '#00ff00', chromaTolerance: 80, chromaSoftness: 40, chromaSpill: 40 } });
          else addLayer('image', { src: u.path, name: u.name, style: { chroma: true, chromaColor: '#00ff00', chromaTolerance: 80, chromaSoftness: 40, chromaSpill: 40 } });
          toast('Ditambah dengan chroma hijau aktif — ganti warna di Inspector bila biru/merah');
        } else if (act === 'set') {
          const layer = getSelected();
          if (!layer || !isMediaType(layer.type)) { toast('Pilih dulu elemen Image/Video/Hero di canvas', true); return; }
          if (layer.type === 'heroImage') layer.heroName = '';
          setProp(layer, 'src', u.path);
          toast('Src elemen diganti');
        } else if (act === 'del') {
          if (!confirm('Hapus file ' + u.name + '?')) return;
          await api('/api/uploads/' + encodeURIComponent(u.name), { method: 'DELETE' });
          uploads = uploads.filter((x) => x.path !== u.path);
          renderSidePanel();
          toast('File dihapus');
        }
      });
    });
  });
}

function renderHeroGallery() {
  const wrap = $('#heroGallery');
  if (!wrap) return;
  const q = normalizeHero($('#heroSearch')?.value || '');
  const list = heroes.filter((h) => !q || normalizeHero(h.name).includes(q)).slice(0, 120);
  wrap.innerHTML = list.length
    ? list.map((h) => `<button class="hero-thumb" data-hero="${escapeAttr(h.name)}" title="Tambah ${escapeAttr(h.name)}"><img src="${escapeAttr(h.portrait)}" alt="${escapeAttr(h.name)}" loading="lazy"><span>${escapeAttr(h.name)}</span></button>`).join('')
    : '<div class="empty-note">Hero tidak ditemukan. Coba kata kunci lain.</div>';
  wrap.querySelectorAll('[data-hero]').forEach((b) => {
    b.addEventListener('click', () => {
      addLayer('heroImage', { heroName: b.dataset.hero, name: b.dataset.hero });
      toast(b.dataset.hero + ' ditambah — tarik handle sudut untuk resize');
    });
  });
}

function renderSidePanel() {
  const host = $('#sideContent');
  if (!host) return;
  $$('#rail .rail-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === activeTab));

  if (activeTab === 'templates') {
    host.innerHTML = `<div class="side-title">Templates</div>
      <div class="side-desc">Kit siap pakai — klik untuk menambahkannya ke canvas. Semua elemennya tetap bisa diatur satu per satu.</div>
      ${KITS.map((k, i) => `<button class="kit-card" data-kit="${i}"><span class="kit-name">${escapeAttr(k.name)}</span><span class="kit-desc">${escapeAttr(k.desc)}</span></button>`).join('')}`;
    host.querySelectorAll('[data-kit]').forEach((b) => {
      b.addEventListener('click', () => {
        const kit = KITS[Number(b.dataset.kit)];
        for (const spec of kit.layers) addLayer(spec.type, spec.preset);
        toast('Template "' + kit.name + '" ditambahkan');
      });
    });
  } else if (activeTab === 'elements') {
    host.innerHTML = `<div class="side-title">Elements</div>
      <div class="side-desc">Klik untuk menambah ke canvas (semua bisa diatur setelah ditambah).</div>
      ${elementGridHtml(LIBRARY)}
      <div class="panel-title">Frame</div>
      ${elementGridHtml([['frame', '▣', 'Frame Border']])}
      <div class="side-desc" style="margin-top:8px">Atur gaya frame (border / corners / double) di Inspector bagian Frame.</div>`;
    host.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => addLayer(b.dataset.add)));
  } else if (activeTab === 'uploads') {
    host.innerHTML = `<div class="side-title">Uploads</div>
      <div class="side-desc">Upload foto/video dari perangkatmu. File tersimpan lokal di <b>assets/uploads</b> dan langsung bisa dipakai di overlay.</div>
      <div class="dropzone" id="dropzone"><b>⬆ Upload foto / video</b>Klik untuk memilih file,<br>atau drag &amp; drop file langsung ke canvas.</div>
      <div class="panel-title">File kamu <span class="badge">${uploads.length}</span></div>
      ${uploads.length ? `<div class="upload-grid">${uploads.map(uploadItemHtml).join('')}</div>` : '<div class="empty-note">Belum ada upload. Foto yang kamu upload akan muncul di sini.</div>'}`;
    $('#dropzone')?.addEventListener('click', () => $('#fileInput').click());
    bindUploadActions();
  } else if (activeTab === 'images') {
    host.innerHTML = `<div class="side-title">Images</div>
      <div class="side-desc">Portrait hero MLBB — klik untuk menambah foto hero ke canvas, lalu resize pakai handle sudut.</div>
      <div class="hero-search"><input id="heroSearch" placeholder="Cari hero… (mis. Fanny)" value="${escapeAttr($('#heroSearch')?.value || '')}"></div>
      <div id="heroGallery" class="hero-gallery"></div>`;
    $('#heroSearch')?.addEventListener('input', () => renderHeroGallery());
    renderHeroGallery();
  } else if (activeTab === 'draft') {
    host.innerHTML = `<div class="side-title">Draft Pick &amp; Ban</div>
      <div class="side-desc">Manual: klik kartu hero di canvas untuk mengganti slot itu, atau klik hero di sini untuk mengisi giliran aktif sekarang. Hero yang sudah terpakai otomatis terkunci.</div>
      <div id="draftBanner"></div>
      <div id="draftTurn"></div>
      <input id="draftSearch" class="hero-search" placeholder="Cari hero… (mis. Fanny)">
      <div id="draftHeroGrid" class="hero-gallery"></div>
      <div class="panel-title">Slot Draft <span class="hint">klik slot untuk mengganti</span></div>
      <div id="draftSlots"></div>
      <div class="btn-row" style="margin-top:10px">
        <button id="draftUndoBtn">↶ Undo</button>
        <button id="draftResetBtn">Reset Draft</button>
      </div>`;
    $('#draftSearch')?.addEventListener('input', () => renderDraftHeroGrid());
    $('#draftUndoBtn')?.addEventListener('click', async () => {
      editingSlot = null;
      try { await api('/api/draft/undo', { method: 'POST' }); } catch (e) { toast(e.message, true); }
      lastDraftSig = ''; refreshDraftPanel(true);
    });
    $('#draftResetBtn')?.addEventListener('click', async () => {
      if (!confirm('Reset draft? Semua ban/pick dikosongkan.')) return;
      editingSlot = null;
      try { await api('/api/draft/reset', { method: 'POST' }); toast('Draft direset'); } catch (e) { toast(e.message, true); }
      lastDraftSig = ''; refreshDraftPanel(true);
    });
    lastDraftSig = '';
    refreshDraftPanel(true);
  } else if (activeTab === 'text') {
    const presets = [
      ['Heading', { text: 'HEADING BESAR', style: { fontSize: 88, fontWeight: 800, color: '#ffffff', letterSpacing: 2 } }],
      ['Subheading', { text: 'Subheading di sini', style: { fontSize: 48, fontWeight: 700, color: '#ffffff' } }],
      ['Body', { text: 'Teks biasa untuk overlay kamu.', style: { fontSize: 28, fontWeight: 500, color: '#e2e8f0' } }],
      ['Caption Gold', { text: 'CAPTION EMAS', style: { fontSize: 22, fontWeight: 700, color: '#f5c518', letterSpacing: 4 } }],
      ['Event Name (bind)', { bind: 'event.name', style: { fontSize: 36, fontWeight: 700, color: '#ffffff' } }],
      ['Match Timer (bind)', { bind: 'match.timer', style: { fontSize: 44, fontWeight: 700, color: '#ffffff' } }],
      ['Blue Team (bind)', { bind: 'teams.blue.name', style: { fontSize: 34, fontWeight: 700, color: '#60a5fa' } }],
      ['Red Team (bind)', { bind: 'teams.red.name', style: { fontSize: 34, fontWeight: 700, color: '#f87171' } }],
    ];
    host.innerHTML = `<div class="side-title">Text</div>
      <div class="side-desc">Klik preset untuk menambah teks. Atur font, ukuran, warna, background, dan shadow seperti di Canva lewat toolbar atas.</div>
      ${presets.map(([label, preset], i) => `<button class="kit-card" data-text="${i}"><span class="kit-name" style="font-size:15px">${escapeAttr(label)}</span></button>`).join('')}`;
    host.querySelectorAll('[data-text]').forEach((b) => {
      b.addEventListener('click', () => {
        const [label, preset] = presets[Number(b.dataset.text)];
        addLayer('text', { ...preset, name: label });
      });
    });
  } else if (activeTab === 'shapes') {
    const shapes = [
      ['Rectangle', 'box', { style: { background: 'rgba(15,23,42,0.85)', radius: 0 } }],
      ['Rounded', 'box', { style: { background: 'rgba(15,23,42,0.85)', radius: 24 } }],
      ['Circle', 'box', { rect: { w: 220, h: 220 }, style: { background: 'rgba(245,197,24,0.9)', radius: 999 } }],
      ['Outline Box', 'box', { style: { background: 'transparent', border: '3px solid #f5c518', radius: 12 } }],
      ['Gold Divider', 'box', { rect: { w: 600, h: 6 }, style: { background: '#f5c518', radius: 3 } }],
      ['Frame Border', 'frame', { style: { frameStyle: 'border', borderWidth: 4, borderColor: '#f5c518', radius: 16 } }],
      ['Frame Corners', 'frame', { style: { frameStyle: 'corners', borderWidth: 5, borderColor: '#f5c518', cornerLength: 80, radius: 16 } }],
      ['Frame Double', 'frame', { style: { frameStyle: 'double', borderWidth: 3, borderColor: '#f5c518', radius: 20 } }],
    ];
    host.innerHTML = `<div class="side-title">Shapes</div>
      <div class="side-desc">Klik untuk menambah bentuk. Warna, radius, dan border diatur di Inspector.</div>
      <div class="element-grid">${shapes.map(([label, type], i) => `<button class="el-btn" data-shape="${i}"><span class="el-icon">${type === 'frame' ? '▣' : '⬜'}</span><span class="el-name">${escapeAttr(label)}</span></button>`).join('')}</div>`;
    host.querySelectorAll('[data-shape]').forEach((b) => {
      b.addEventListener('click', () => {
        const [label, type, preset] = shapes[Number(b.dataset.shape)];
        addLayer(type, { ...preset, name: label });
      });
    });
  } else if (activeTab === 'stickers') {
    const emojis = ['🔥', '🏆', '⭐', '💥', '👑', '⚔️', '🛡️', '🎯', '💎', '🚀', '❤️', '🎮', '🏅', '🥇', '💯', '✨'];
    host.innerHTML = `<div class="side-title">Stickers</div>
      <div class="side-desc">Klik emoji untuk menambah stiker besar ke canvas (bisa di-resize &amp; diwarnai shadow-nya).</div>
      <div class="sticker-grid">${emojis.map((e) => `<button class="sticker-btn" data-sticker="${e}">${e}</button>`).join('')}</div>`;
    host.querySelectorAll('[data-sticker]').forEach((b) => {
      b.addEventListener('click', () => addLayer('text', { text: b.dataset.sticker, name: 'Sticker ' + b.dataset.sticker, rect: { w: 180, h: 180 }, style: { fontSize: 140, align: 'center', color: '#ffffff' } }));
    });
  } else if (activeTab === 'cutout') {
    const sel = getSelected();
    const selMedia = sel && isMediaType(sel.type) ? sel : null;
    const st = selMedia?.style || {};
    host.innerHTML = `<div class="side-title">Cutout</div>
      <div class="side-desc">Hapus latar <b>green screen / blue screen / red screen</b> dari foto &amp; video secara real-time.</div>
      ${selMedia ? `<div class="tips" style="margin-bottom:12px">Elemen aktif: <b>${escapeAttr(selMedia.name || selMedia.type)}</b></div>` : '<div class="tips" style="margin-bottom:12px">Pilih dulu elemen <b>Image / Video / Hero Img</b> di canvas.</div>'}
      <div class="chroma-presets" style="margin-bottom:12px">
        <button data-cut="#00ff00" ${selMedia ? '' : 'disabled'}><span class="swatch" style="background:#00ff00"></span>Green</button>
        <button data-cut="#0000ff" ${selMedia ? '' : 'disabled'}><span class="swatch" style="background:#0000ff"></span>Blue</button>
        <button data-cut="#ff0000" ${selMedia ? '' : 'disabled'}><span class="swatch" style="background:#ff0000"></span>Red</button>
      </div>
      <label class="toggle-row" style="margin-bottom:12px"><input type="checkbox" id="cutToggle" ${st.chroma ? 'checked' : ''} ${selMedia ? '' : 'disabled'}> Chroma aktif</label>
      ${rangeRow('Tolerance', 'cut.tolerance', 0, 220, st.chromaTolerance ?? 80)}
      ${rangeRow('Softness', 'cut.softness', 1, 160, st.chromaSoftness ?? 40)}
      ${rangeRow('Spill Kill', 'cut.spill', 0, 100, st.chromaSpill ?? 40, '%')}
      <div class="tips" style="margin-top:12px">Cara pakai: upload foto green screen di tab <b>Uploads</b> → klik <b>✂️ GS</b> pada file, atau pilih elemennya lalu klik preset warna di sini. Naikkan <b>Tolerance</b> bila latar masih tersisa.</div>
      ${selMedia ? '' : '<button id="cutPickFirst" style="width:100%;margin-top:12px">Pilih media pertama di canvas</button>'}`;
    const applyCut = (patch) => {
      const target = getSelected();
      if (!target || !isMediaType(target.type)) return;
      target.style = target.style || {};
      Object.assign(target.style, patch);
      markDirty();
      renderCanvas();
    };
    host.querySelectorAll('[data-cut]').forEach((b) => {
      b.addEventListener('click', () => { applyCut({ chroma: true, chromaColor: b.dataset.cut }); renderInspector(); renderSidePanel(); toast('Cutout warna ' + b.dataset.cut); });
    });
    $('#cutToggle')?.addEventListener('change', (e) => { applyCut({ chroma: e.target.checked }); renderInspector(); });
    host.querySelectorAll('[data-range]').forEach((input) => {
      input.addEventListener('input', () => {
        const v = Number(input.value);
        const out = host.querySelector(`[data-rval="${input.dataset.range}"]`);
        if (out) out.textContent = v + (input.dataset.range.includes('spill') ? '%' : '');
        const key = { 'cut.tolerance': 'chromaTolerance', 'cut.softness': 'chromaSoftness', 'cut.spill': 'chromaSpill' }[input.dataset.range];
        if (key) applyCut({ [key]: v });
      });
    });
    $('#cutPickFirst')?.addEventListener('click', () => {
      const first = layout.layers.find((l) => isMediaType(l.type));
      if (first) { select(first.id); renderSidePanel(); }
      else toast('Belum ada elemen media — upload dulu di tab Uploads', true);
    });
  } else if (activeTab === 'auto') {
    if (!detectRegions || !detectStatus) {
      host.innerHTML = '<div class="empty-note">Memuat data deteksi…</div>';
      if (!regionsLoading) {
        regionsLoading = true;
        (async () => {
          detectRegions = await api('/api/detect/regions').catch(() => null);
          detectStatus = await api('/api/detect/status').catch(() => detectStatus);
          regionsLoading = false;
          if (detectRegions?.slots?.length && !calibSlotId) calibSlotId = detectRegions.slots[0].id;
          if (activeTab === 'auto') renderSidePanel();
        })();
      }
      return;
    }
    const modeNow = detectStatus.mode || 'shadow';
    const frameAt = detectStatus.frameAt;
    const slots = detectRegions.slots || [];
    if (!calibSlotId || !slots.some((s) => s.id === calibSlotId)) calibSlotId = slots[0]?.id;
    host.innerHTML = `<div class="side-title">Auto Detect (AI)</div>
      <div class="side-desc">Script Python menangkap layar ML, mencocokkan portrait hero di tiap slot (template matching), lalu mengirim hasilnya ke draft. <b>Kalibrasi dulu</b> kotak slot-nya di bawah ini.</div>
      <div class="panel-title">Mode</div>
      <div class="seg-row" style="margin-bottom:10px">
        <button data-detmode="shadow" class="${modeNow === 'shadow' ? 'active' : ''}" title="Aman: deteksi hanya dicatat">Shadow</button>
        <button data-detmode="semi" class="${modeNow === 'semi' ? 'active' : ''}" title="Deteksi tampil, kamu klik Terapkan">Semi-auto</button>
        <button data-detmode="auto" class="${modeNow === 'auto' ? 'active' : ''}" title="Langsung masuk draft">AUTO</button>
      </div>
      <div id="detectStatusLine"></div>
      <button id="detectApplyBtn" class="primary" style="width:100%;margin:10px 0 4px">✓ Terapkan Hasil Deteksi</button>
      <div class="panel-title">Kalibrasi Slot</div>
      ${frameAt ? `<div class="calib-wrap" style="pointer-events:none">
        <img src="/assets/capture-last.png?t=${frameAt}" alt="Frame terakhir">
      </div>
      <button id="calibOpenBtn" style="width:100%;margin-top:8px">🔲 Kalibrasi Kotak Slot (Perbesar)</button>` : '<div class="empty-note">Belum ada frame. Jalankan dulu di PC:<br><b>python scripts/detect_draft.py --capture</b></div>'}
      <div class="grid2" style="margin-top:10px">
        <label class="field">Slot dikalibrasi
          <select id="calibSlotSel">${slots.map((s) => `<option value="${escapeAttr(s.id)}" ${s.id === calibSlotId ? 'selected' : ''}>${escapeAttr(s.id)}</option>`).join('')}</select>
        </label>
        <label class="field">Threshold (0.30–0.95)
          <input id="calibThresh" type="number" step="0.01" min="0.3" max="0.95" value="${detectRegions.threshold ?? 0.7}">
        </label>
      </div>
      <div class="grid4" style="margin-top:8px">
        <label class="field">X %<input id="calibX" type="number" step="0.1" value="${(slots.find((s) => s.id === calibSlotId)?.x * 100 || 0).toFixed(1)}"></label>
        <label class="field">Y %<input id="calibY" type="number" step="0.1" value="${(slots.find((s) => s.id === calibSlotId)?.y * 100 || 0).toFixed(1)}"></label>
        <label class="field">W %<input id="calibW" type="number" step="0.1" value="${(slots.find((s) => s.id === calibSlotId)?.w * 100 || 0).toFixed(1)}"></label>
        <label class="field">H %<input id="calibH" type="number" step="0.1" value="${(slots.find((s) => s.id === calibSlotId)?.h * 100 || 0).toFixed(1)}"></label>
      </div>
      <button id="calibRefresh" style="width:100%;margin-top:10px">↻ Muat Frame Terakhir</button>
      <div class="panel-title">Hasil Deteksi</div>
      <div id="detectResults"></div>
      <div class="panel-title">Jalankan di PC</div>
      <div class="cmd-box"># 1) ambil 1 frame untuk kalibrasi:
python scripts/detect_draft.py --capture

# 2) auto-detect terus (tiap 1 detik):
python scripts/detect_draft.py --watch

# opsi: --interval 0.5
# ML harus tampil di layar (borderless windowed disarankan)</div>`;
    updateDetectStatusLine();
    renderDetectResults();
    host.querySelectorAll('[data-detmode]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          detectStatus = await api('/api/detect/settings', { method: 'PUT', body: JSON.stringify({ mode: b.dataset.detmode }) }).then(async (s) => {
            const st = await api('/api/detect/status');
            return st;
          });
          toast('Mode deteksi: ' + b.dataset.detmode.toUpperCase());
          renderSidePanel();
        } catch (e) { toast(e.message, true); }
      });
    });
    $('#detectApplyBtn')?.addEventListener('click', async () => {
      try {
        const r = await api('/api/detect/apply', { method: 'POST' });
        toast(`Diterapkan: ${r.applied} slot`);
        lastDraftSig = '';
        refreshDraftPanel(true);
      } catch (e) { toast(e.message, true); }
    });
    $('#calibRefresh')?.addEventListener('click', async () => {
      detectStatus = await api('/api/detect/status').catch(() => detectStatus);
      renderSidePanel();
    });
    $('#calibThresh')?.addEventListener('change', (e) => {
      detectRegions.threshold = Math.min(0.95, Math.max(0.3, Number(e.target.value) || 0.7));
      e.target.value = detectRegions.threshold;
      saveRegions();
    });
    const syncCalibInputs = () => {
      const s = detectRegions.slots.find((x) => x.id === calibSlotId);
      if (!s) return;
      const set = (id, v) => { const el = $(id); if (el) el.value = v; };
      set('#calibX', (s.x * 100).toFixed(1)); set('#calibY', (s.y * 100).toFixed(1));
      set('#calibW', (s.w * 100).toFixed(1)); set('#calibH', (s.h * 100).toFixed(1));
    };
    const applyBoxStyle = (s) => {
      const box = document.querySelector(`#calibWrapBig [data-slotbox="${CSS.escape(s.id)}"]`);
      if (!box) return;
      box.style.left = s.x * 100 + '%'; box.style.top = s.y * 100 + '%';
      box.style.width = s.w * 100 + '%'; box.style.height = s.h * 100 + '%';
    };
    $('#calibSlotSel')?.addEventListener('change', (e) => {
      calibSlotId = e.target.value;
      document.querySelectorAll('.calib-box').forEach((b) => b.classList.toggle('active', b.dataset.slotbox === calibSlotId));
      syncCalibInputs();
    });
    for (const [id, key] of [['#calibX', 'x'], ['#calibY', 'y'], ['#calibW', 'w'], ['#calibH', 'h']]) {
      $(id)?.addEventListener('change', (e) => {
        const s = detectRegions.slots.find((x) => x.id === calibSlotId);
        if (!s) return;
        s[key] = Math.min(1, Math.max(0.005, Number(e.target.value) / 100 || 0));
        applyBoxStyle(s);
        saveRegions();
      });
    }
    // Kalibrasi di dialog besar: render kotak ke #calibWrapBig lalu bind drag/resize.
    const renderCalibBoxes = () => {
      const wrapBig = $('#calibWrapBig');
      if (!wrapBig || !detectRegions) return;
      const t = detectStatus?.frameAt ? `?t=${detectStatus.frameAt}` : '';
      wrapBig.innerHTML = `<img src="/assets/capture-last.png${t}" alt="Frame kalibrasi">` +
        detectRegions.slots.map((s) => `<div class="calib-box ${s.action} ${s.id === calibSlotId ? 'active' : ''}" data-slotbox="${escapeAttr(s.id)}" style="left:${s.x * 100}%;top:${s.y * 100}%;width:${s.w * 100}%;height:${s.h * 100}%"><span class="calib-label">${escapeAttr(s.id)}</span><span class="calib-handle"></span></div>`).join('');
      wrapBig.querySelectorAll('[data-slotbox]').forEach((box) => {
        box.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          calibSlotId = box.dataset.slotbox;
          wrapBig.querySelectorAll('.calib-box').forEach((b) => b.classList.toggle('active', b.dataset.slotbox === calibSlotId));
          const sel = $('#calibSlotSel'); if (sel) sel.value = calibSlotId;
          syncCalibInputs();
          const s = detectRegions.slots.find((x) => x.id === calibSlotId);
          if (!s) return;
          const wr = wrapBig.getBoundingClientRect();
          const resizing = e.target.classList.contains('calib-handle');
          const start = { x: e.clientX, y: e.clientY, slot: { ...s } };
          calibDragging = true;
          const onMove = (ev) => {
            const dx = (ev.clientX - start.x) / wr.width;
            const dy = (ev.clientY - start.y) / wr.height;
            if (resizing) {
              s.w = Math.min(1 - s.x, Math.max(0.01, start.slot.w + dx));
              s.h = Math.min(1 - s.y, Math.max(0.01, start.slot.h + dy));
            } else {
              s.x = Math.min(1 - s.w, Math.max(0, start.slot.x + dx));
              s.y = Math.min(1 - s.h, Math.max(0, start.slot.y + dy));
            }
            applyBoxStyle(s);
            syncCalibInputs();
          };
          const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            calibDragging = false;
            saveRegions();
          };
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
        });
      });
    };
    $('#calibOpenBtn')?.addEventListener('click', () => {
      renderCalibBoxes();
      const dlg = $('#calibDialog');
      if (dlg && !dlg.open) dlg.showModal();
    });
  } else if (activeTab === 'layers') {
    host.innerHTML = `<div class="side-title">Layers</div>
      <div class="side-desc">Klik untuk memilih. 👁 sembunyikan di editor, ↑↓ atur urutan tumpuk. Elemen ghost biru tidak tampil di fase saat ini tapi tetap bisa diedit.</div>
      <ul id="layers"></ul>`;
    renderLayers();
  }
}

// ---------- upload ----------
function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

async function uploadOne(file) {
  const data = await readFileAsDataUrl(file);
  return api('/api/uploads', { method: 'POST', body: JSON.stringify({ name: file.name, data }) });
}

async function handleFiles(fileList, mode = 'insert', atPoint = null) {
  const files = [...fileList].filter((f) => f.type.startsWith('image/') || f.type.startsWith('video/'));
  if (!files.length) { toast('File harus berupa foto / video', true); return; }
  let last = null;
  for (const file of files) {
    try {
      const up = await uploadOne(file);
      const isVideo = file.type.startsWith('video/');
      const rect = {};
      if (atPoint) { rect.x = Math.round(atPoint.x - 180); rect.y = Math.round(atPoint.y - 135); }
      const style = mode === 'cutout' ? { chroma: true, chromaColor: '#00ff00', chromaTolerance: 80, chromaSoftness: 40, chromaSpill: 40 } : {};
      last = addLayer(isVideo ? 'video' : 'image', { src: up.path, name: file.name.replace(/\.[^.]+$/, ''), rect, style });
    } catch (e) {
      toast('Upload gagal: ' + e.message, true);
    }
  }
  await refreshUploads();
  if (activeTab !== 'uploads') { /* uploads list refresh silently */ }
  if (last) toast('Upload selesai & ditambahkan ke canvas');
}

// ---------- misc panels ----------
function renderPhaseButtons() {
  document.querySelectorAll('#phaseBtns button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.phase === state?.phase);
  });
  $('#sbPhase').textContent = state?.phase || '—';
}

function fillMatchForm() {
  if (!state) return;
  $('#mEvent').value = state.event?.name || '';
  $('#mRound').value = state.event?.round || '';
  $('#mBo').value = state.event?.bo || '';
  $('#mBlueTag').value = state.teams?.blue?.tag || '';
  $('#mBlueName').value = state.teams?.blue?.name || '';
  $('#mRedTag').value = state.teams?.red?.tag || '';
  $('#mRedName').value = state.teams?.red?.name || '';
}

function renderHeroList() {
  $('#heroList').innerHTML = heroes.map((h) => `<option value="${escapeAttr(h.name)}"></option>`).join('');
}

async function saveLayout() {
  try {
    await api('/api/layout', { method: 'PUT', body: JSON.stringify(layout) });
    markSaved();
    toast('Layout saved');
  } catch (e) { toast(e.message, true); }
}

// ---------- keyboard ----------
document.addEventListener('keydown', (e) => {
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = ['input', 'textarea', 'select'].includes(tag) || e.target.isContentEditable;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    saveLayout();
    return;
  }
  if (typing) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undoLayout(); return; }
  if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') || ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z')) { e.preventDefault(); redoLayout(); return; }
  const layer = getSelected();
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && layer) {
    e.preventDefault();
    duplicateLayer(layer);
    return;
  }
  if (!layer) return;
  const step = e.shiftKey ? 10 : 1;
  let used = true;
  if (e.key === 'ArrowLeft') layer.rect.x -= step;
  else if (e.key === 'ArrowRight') layer.rect.x += step;
  else if (e.key === 'ArrowUp') layer.rect.y -= step;
  else if (e.key === 'ArrowDown') layer.rect.y += step;
  else if (e.key === 'Delete' || e.key === 'Backspace') { deleteLayer(layer.id); return; }
  else used = false;
  if (used) {
    e.preventDefault();
    markDirty();
    renderCanvas();
    syncRectInputs();
    syncContextSize();
  }
});

// ---------- init ----------
async function init() {
  [layout, state, heroes] = await Promise.all([
    api('/api/layout'),
    api('/api/state'),
    api('/api/heroes').catch(() => []),
  ]);
  heroMap.clear();
  for (const h of heroes) heroMap.set(normalizeHero(h.name), h);
  uploads = await api('/api/uploads').catch(() => []);

  stage.classList.toggle('show-grid', gridOn);
  applyScale();
  renderSidePanel();
  renderCanvas();
  renderInspector();
  renderPhaseButtons();
  fillMatchForm();
  renderHeroList();
  suppressHist = true; markSaved(); suppressHist = false;
  historyStack = [JSON.stringify(layout)];
  futureStack = [];
  updateUndoButtons();

  if (!new URLSearchParams(location.search).has('nostream')) {
    const events = new EventSource('/events');
    const setConn = (on) => {
      $('#conn').classList.toggle('on', on);
      $('#conn2').classList.toggle('on', on);
      $('#connText').textContent = on ? 'Terhubung' : 'Terputus';
      $('#connText2').textContent = on ? 'Terhubung' : 'Terputus';
    };
    events.onopen = () => setConn(true);
    events.onerror = () => setConn(false);
    events.addEventListener('state', (e) => {
      const prevPhase = state?.phase;
      state = JSON.parse(e.data);
      for (const m of mounted.values()) m.update(state);
      if (state.phase !== prevPhase) renderCanvas(); // refresh ghost saat ganti fase
      renderPhaseButtons();
      refreshDraftPanel();
    });
    events.addEventListener('detect', (e) => {
      try { detectStatus = JSON.parse(e.data); } catch { return; }
      if (activeTab === 'auto' && !calibDragging) {
        updateDetectStatusLine();
        renderDetectResults();
        // frame baru tersedia? muat ulang preview + kotak
        const img = $('#calibImg');
        if (img && detectStatus.frameAt) img.src = '/assets/capture-last.png?t=' + detectStatus.frameAt;
      }
    });
    events.addEventListener('layout', (e) => {
      if (dirty) return;
      layout = JSON.parse(e.data);
      historyStack = [JSON.stringify(layout)]; futureStack = []; updateUndoButtons();
      renderLayers();
      renderCanvas();
      renderInspector();
    });
    events.addEventListener('heroes', async () => {
      heroes = await api('/api/heroes').catch(() => heroes);
      heroMap.clear();
      for (const h of heroes) heroMap.set(normalizeHero(h.name), h);
      renderHeroList();
      renderCanvas();
    });
  }

  // canvas interactions
  canvasWrap.addEventListener('pointerdown', (e) => {
    if (e.target === canvasWrap || e.target === stage) select(null);
  });
  canvasWrap.addEventListener('dragover', (e) => { e.preventDefault(); canvasWrap.classList.add('drag-over'); });
  canvasWrap.addEventListener('dragleave', () => canvasWrap.classList.remove('drag-over'));
  canvasWrap.addEventListener('drop', (e) => {
    e.preventDefault();
    canvasWrap.classList.remove('drag-over');
    const rect = stage.getBoundingClientRect();
    const point = currentScale > 0
      ? { x: (e.clientX - rect.left) / currentScale, y: (e.clientY - rect.top) / currentScale }
      : null;
    handleFiles(e.dataTransfer.files, 'insert', point);
  });
  window.addEventListener('resize', applyScale);
  if (window.ResizeObserver) new ResizeObserver(() => applyScale()).observe(canvasWrap);

  // rail tabs
  $$('#rail .rail-btn').forEach((b) => {
    b.addEventListener('click', () => {
      activeTab = b.dataset.tab;
      if (activeTab === 'uploads') refreshUploads().then(() => renderSidePanel());
      else renderSidePanel();
    });
  });

  // topbar
  $('#backBtn').addEventListener('click', () => window.open('/overlay.html', '_blank'));
  $('#saveBtn').addEventListener('click', saveLayout);
  $('#undoBtn').addEventListener('click', undoLayout);
  $('#redoBtn').addEventListener('click', redoLayout);
  $('#zoomIn').addEventListener('click', () => { manualScale = Math.min(3, currentScale * 1.25); applyScale(); });
  $('#zoomOut').addEventListener('click', () => { manualScale = Math.max(0.05, currentScale * 0.8); applyScale(); });
  $('#zoomFit').addEventListener('click', () => { manualScale = null; applyScale(); });

  // file input (upload tab)
  $('#fileInput').addEventListener('change', (e) => {
    handleFiles(e.target.files);
    e.target.value = '';
  });

  // raw JSON dialog
  $('#rawClose').addEventListener('click', () => $('#rawDialog').close());
  $('#calibClose')?.addEventListener('click', () => $('#calibDialog')?.close());
  $('#rawApply').addEventListener('click', () => {
    try {
      const parsed = JSON.parse($('#rawText').value);
      if (!Array.isArray(parsed.layers)) throw new Error('layers must be an array');
      layout = parsed;
      selectedId = null;
      markDirty();
      renderLayers();
      renderCanvas();
      renderInspector();
      $('#rawDialog').close();
      toast('JSON applied (belum disimpan)');
    } catch (err) { toast(err.message, true); }
  });

  // phases
  document.querySelectorAll('#phaseBtns button').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try { await api('/api/phase', { method: 'POST', body: JSON.stringify({ phase: btn.dataset.phase }) }); }
      catch (err) { toast(err.message, true); }
    });
  });

  // broadcast panel
  $('#applyMatch').addEventListener('click', async () => {
    const patch = {
      event: { name: $('#mEvent').value, round: $('#mRound').value, bo: $('#mBo').value },
      teams: {
        blue: { tag: $('#mBlueTag').value, name: $('#mBlueName').value },
        red: { tag: $('#mRedTag').value, name: $('#mRedName').value },
      },
    };
    try { await api('/api/state', { method: 'PATCH', body: JSON.stringify(patch) }); toast('Match info applied'); }
    catch (err) { toast(err.message, true); }
  });

  const sendHero = async () => {
    const hero = $('#heroInput').value.trim();
    if (!hero) return;
    try {
      await api('/api/draft/confirm', { method: 'POST', body: JSON.stringify({ hero }) });
      $('#heroInput').value = '';
    } catch (err) { toast(err.message, true); }
  };
  $('#confirmHero').addEventListener('click', sendHero);
  $('#heroInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendHero(); });
  $('#undoDraft').addEventListener('click', async () => {
    try { await api('/api/draft/undo', { method: 'POST' }); } catch (err) { toast(err.message, true); }
  });
  $('#resetDraft').addEventListener('click', async () => {
    try { await api('/api/draft/reset', { method: 'POST' }); } catch (err) { toast(err.message, true); }
  });

  for (const [id, action] of [['tStart', 'start'], ['tPause', 'pause'], ['tReset', 'reset']]) {
    $('#' + id).addEventListener('click', async () => {
      try { await api('/api/timer', { method: 'POST', body: JSON.stringify({ action }) }); }
      catch (err) { toast(err.message, true); }
    });
  }
}

init().catch((e) => toast(e.message, true));

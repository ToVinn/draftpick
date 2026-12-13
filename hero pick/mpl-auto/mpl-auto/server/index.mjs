import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyConfirm, applyUndo, applyReset, describeTurn, DRAFT_ORDER } from '../engine/draft.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 7000);
const DATA_DIR = path.join(ROOT, 'data');
const LAYOUT_FILE = path.join(DATA_DIR, 'layout.json');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const HEROES_FILE = path.join(DATA_DIR, 'heroes.json');
const DETECT_SETTINGS_FILE = path.join(DATA_DIR, 'detect-settings.json');
const DETECT_REGIONS_FILE = path.join(DATA_DIR, 'detect-regions.json');
const CAPTURE_FILE = path.join(ROOT, 'assets', 'capture-last.png');
const UPLOADS_DIR = path.join(ROOT, 'assets', 'uploads');
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

const readJson = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
};
const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2));

let layout = readJson(LAYOUT_FILE, { canvas: { width: 1920, height: 1080 }, layers: [] });
let state = readJson(STATE_FILE, {});
state.draft = state.draft || { step: 0, blue: { bans: [], picks: [] }, red: { bans: [], picks: [] }, history: [] };
state.draft.history = state.draft.history || [];
state.draft.turn = describeTurn(state.draft.step || 0);

const clients = new Set();

// ---- hero canonicalization + manual slot setting ----
const HERO_LIST = readJson(HEROES_FILE, []);
const heroKey = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const HERO_CANON = new Map(HERO_LIST.map((h) => [heroKey(h.name), h.name]));
function canonicalHero(name) {
  return HERO_CANON.get(heroKey(name)) || null;
}

function rebuildDraft(draft) {
  // Normalisasi: buang padding '' di ekor tiap array (lubang di tengah dipertahankan).
  for (const s of ['blue', 'red']) {
    for (const k of ['bans', 'picks']) {
      const list = draft[s]?.[k];
      if (Array.isArray(list)) while (list.length && !list[list.length - 1]) list.pop();
    }
  }
  const counters = { blue: { ban: 0, pick: 0 }, red: { ban: 0, pick: 0 } };
  const seq = DRAFT_ORDER.map(([side, action]) => {
    const i = counters[side][action]++;
    const list = action === 'ban' ? draft[side]?.bans : draft[side]?.picks;
    return { side, action, index: i, hero: list?.[i] || '' };
  });
  let firstEmpty = seq.findIndex((s) => !s.hero);
  if (firstEmpty === -1) firstEmpty = seq.length;
  draft.step = firstEmpty;
  draft.history = seq.slice(0, firstEmpty).map((s) => ({ side: s.side, action: s.action, hero: s.hero }));
  draft.turn = describeTurn(firstEmpty);
  return draft;
}

function setSlotOnDraft(draft, { side, action, index, hero }) {
  if (!['blue', 'red'].includes(side)) throw new Error('side harus blue/red');
  if (!['ban', 'pick'].includes(action)) throw new Error('action harus ban/pick');
  const idx = Number(index);
  if (!Number.isInteger(idx) || idx < 0 || idx > 4) throw new Error('index harus 0-4');
  let name = '';
  if (hero) {
    name = canonicalHero(hero);
    if (!name) throw new Error(`Hero tidak dikenal: ${hero}`);
  }
  const key = action === 'ban' ? 'bans' : 'picks';
  draft[side] = draft[side] || { bans: [], picks: [] };
  draft[side][key] = draft[side][key] || [];
  while (draft[side][key].length < 5) draft[side][key].push('');
  if (name) {
    for (const s of ['blue', 'red']) {
      for (const a of ['ban', 'pick']) {
        const k = a === 'ban' ? 'bans' : 'picks';
        (draft[s]?.[k] || []).forEach((h, i) => {
          if (h && heroKey(h) === heroKey(name) && !(s === side && a === action && i === idx)) {
            throw new Error(`${name} sudah dipakai di ${s.toUpperCase()} ${a.toUpperCase()} ${i + 1}`);
          }
        });
      }
    }
  }
  draft[side][key][idx] = name;
  return rebuildDraft(draft);
}

function applyDetectSlots(slots) {
  let applied = 0;
  for (const slot of slots || []) {
    if (!slot?.hero) continue;
    try {
      setSlotOnDraft(state.draft, slot);
      applied += 1;
    } catch { /* konflik / tidak dikenal: lewati */ }
  }
  if (applied) persistState();
  return applied;
}

// ---- auto-detect state ----
let detectSettings = readJson(DETECT_SETTINGS_FILE, { mode: 'shadow' });
if (!['shadow', 'semi', 'auto'].includes(detectSettings.mode)) detectSettings = { mode: 'shadow' };
let lastDetection = null;
let lastFrameAt = null;

function defaultRegions() {
  const slots = [];
  for (let i = 0; i < 5; i++) slots.push({ id: `blue-ban-${i + 1}`, side: 'blue', action: 'ban', index: i, x: 0.03 + i * 0.082, y: 0.09, w: 0.07, h: 0.075 });
  for (let i = 0; i < 5; i++) slots.push({ id: `red-ban-${i + 1}`, side: 'red', action: 'ban', index: i, x: 0.89 - 4 * 0.082 + i * 0.082, y: 0.09, w: 0.07, h: 0.075 });
  for (let i = 0; i < 5; i++) slots.push({ id: `blue-pick-${i + 1}`, side: 'blue', action: 'pick', index: i, x: 0.035, y: 0.24 + i * 0.145, w: 0.075, h: 0.115 });
  for (let i = 0; i < 5; i++) slots.push({ id: `red-pick-${i + 1}`, side: 'red', action: 'pick', index: i, x: 0.89, y: 0.24 + i * 0.145, w: 0.075, h: 0.115 });
  return { threshold: 0.7, slots };
}
function detectStatus() {
  return { mode: detectSettings.mode, lastDetection, frameAt: lastFrameAt };
}

function broadcast(event, payload) {
  const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) {
    try { res.write(frame); } catch { clients.delete(res); }
  }
}

function persistState() {
  writeJson(STATE_FILE, state);
  broadcast('state', state);
}

// ---- match timer (server-side ticking) ----
let timerBase = 0;
let timerStartedAt = null;
const timerElapsed = () => timerBase + (timerStartedAt ? (Date.now() - timerStartedAt) / 1000 : 0);
const fmtTimer = (secs) => {
  const s = Math.max(0, Math.floor(secs));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

setInterval(() => {
  if (!timerStartedAt) return;
  const txt = fmtTimer(timerElapsed());
  if (txt !== state.match?.timer) {
    state.match.timer = txt;
    broadcast('state', state);
  }
}, 500);

const sendJson = (res, code, value) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
};

const readBody = (req) => new Promise((resolve) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    try { resolve(body ? JSON.parse(body) : {}); } catch { resolve({}); }
  });
});

function mergeDeep(target, patch) {
  for (const [key, value] of Object.entries(patch || {})) {
    if (value && typeof value === 'object' && !Array.isArray(value) && target[key] && typeof target[key] === 'object' && !Array.isArray(target[key])) {
      mergeDeep(target[key], value);
    } else {
      target[key] = value;
    }
  }
  return target;
}

function serveStatic(res, pathname) {
  const dirs = [
    { prefix: '/assets', dir: path.join(ROOT, 'assets') },
    { prefix: '/', dir: path.join(ROOT, 'public') },
  ];
  const requested = pathname === '/' ? '/editor.html' : pathname;
  for (const { prefix, dir } of dirs) {
    if (prefix !== '/' && !requested.startsWith(prefix + '/')) continue;
    const rel = prefix === '/' ? requested : requested.slice(prefix.length);
    const file = path.normalize(path.join(dir, rel));
    if (!file.startsWith(dir)) continue;
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
      return true;
    }
  }
  return false;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const p = url.pathname;

  try {
    if (p === '/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      });
      res.write(`event: layout\ndata: ${JSON.stringify(layout)}\n\n`);
      res.write(`event: state\ndata: ${JSON.stringify(state)}\n\n`);
      res.write(`event: detect\ndata: ${JSON.stringify(detectStatus())}\n\n`);
      clients.add(res);
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* closed */ } }, 25000);
      req.on('close', () => { clearInterval(ping); clients.delete(res); });
      return;
    }

    if (p === '/api/layout') {
      if (req.method === 'GET') return sendJson(res, 200, layout);
      if (req.method === 'PUT') {
        const body = await readBody(req);
        if (!body || !Array.isArray(body.layers)) return sendJson(res, 400, { error: 'layout.layers must be an array' });
        layout = { canvas: body.canvas || layout.canvas, layers: body.layers };
        writeJson(LAYOUT_FILE, layout);
        broadcast('layout', layout);
        return sendJson(res, 200, { ok: true });
      }
    }

    if (p === '/api/state') {
      if (req.method === 'GET') return sendJson(res, 200, state);
      if (req.method === 'PATCH' || req.method === 'POST') {
        const body = await readBody(req);
        mergeDeep(state, body);
        persistState();
        return sendJson(res, 200, state);
      }
    }

    if (p === '/api/phase' && req.method === 'POST') {
      const { phase } = await readBody(req);
      if (!['BRB', 'DRAFT', 'LIVE', 'MVP'].includes(phase)) return sendJson(res, 400, { error: 'invalid phase' });
      state.phase = phase;
      persistState();
      return sendJson(res, 200, { phase });
    }

    if (p === '/api/draft/confirm' && req.method === 'POST') {
      const { hero } = await readBody(req);
      const canon = canonicalHero(hero);
      if (!canon) return sendJson(res, 400, { error: `Hero tidak dikenal: ${hero}` });
      try {
        applyConfirm(state.draft, canon);
        persistState();
        return sendJson(res, 200, state.draft);
      } catch (e) {
        return sendJson(res, 400, { error: e.message });
      }
    }

    if (p === '/api/draft/undo' && req.method === 'POST') {
      try {
        applyUndo(state.draft);
        persistState();
        return sendJson(res, 200, state.draft);
      } catch (e) {
        return sendJson(res, 400, { error: e.message });
      }
    }

    if (p === '/api/draft/reset' && req.method === 'POST') {
      applyReset(state.draft);
      persistState();
      return sendJson(res, 200, state.draft);
    }

    if (p === '/api/draft/set-slot' && req.method === 'POST') {
      const body = await readBody(req);
      try {
        setSlotOnDraft(state.draft, body);
        persistState();
        return sendJson(res, 200, state.draft);
      } catch (e) {
        return sendJson(res, 400, { error: e.message });
      }
    }

    if (p === '/api/draft/clear-slot' && req.method === 'POST') {
      const body = await readBody(req);
      try {
        setSlotOnDraft(state.draft, { ...body, hero: '' });
        persistState();
        return sendJson(res, 200, state.draft);
      } catch (e) {
        return sendJson(res, 400, { error: e.message });
      }
    }

    // ---- auto-detect (AI vision dari scripts/detect_draft.py) ----
    if (p === '/api/detect/status') {
      return sendJson(res, 200, detectStatus());
    }

    if (p === '/api/detect/settings') {
      if (req.method === 'GET') return sendJson(res, 200, detectSettings);
      if (req.method === 'PUT' || req.method === 'POST') {
        const { mode } = await readBody(req);
        if (!['shadow', 'semi', 'auto'].includes(mode)) return sendJson(res, 400, { error: 'mode harus shadow/semi/auto' });
        detectSettings = { mode };
        writeJson(DETECT_SETTINGS_FILE, detectSettings);
        broadcast('detect', detectStatus());
        return sendJson(res, 200, detectSettings);
      }
    }

    if (p === '/api/detect/regions') {
      if (req.method === 'GET') {
        return sendJson(res, 200, readJson(DETECT_REGIONS_FILE, defaultRegions()));
      }
      if (req.method === 'PUT' || req.method === 'POST') {
        const body = await readBody(req);
        if (!body || !Array.isArray(body.slots) || !body.slots.length || body.slots.length > 40) {
          return sendJson(res, 400, { error: 'slots harus array (1-40)' });
        }
        const clamp01 = (v, d) => Math.min(1, Math.max(0, Number.isFinite(Number(v)) ? Number(v) : d));
        const slots = body.slots.map((s, i) => ({
          id: String(s.id || `slot-${i + 1}`),
          side: s.side === 'red' ? 'red' : 'blue',
          action: s.action === 'pick' ? 'pick' : 'ban',
          index: Math.min(4, Math.max(0, Number(s.index) || 0)),
          x: clamp01(s.x, 0), y: clamp01(s.y, 0),
          w: Math.max(0.01, clamp01(s.w, 0.07)), h: Math.max(0.01, clamp01(s.h, 0.07)),
        }));
        const regions = { threshold: Math.min(0.95, Math.max(0.3, Number(body.threshold) || 0.7)), slots };
        writeJson(DETECT_REGIONS_FILE, regions);
        return sendJson(res, 200, regions);
      }
    }

    if (p === '/api/detect/frame' && req.method === 'POST') {
      const { data } = await readBody(req);
      if (!data || typeof data !== 'string') return sendJson(res, 400, { error: 'data (base64/data URL) is required' });
      const base64 = data.includes(',') ? data.slice(data.indexOf(',') + 1) : data;
      const buffer = Buffer.from(base64, 'base64');
      if (!buffer.length) return sendJson(res, 400, { error: 'empty frame' });
      if (buffer.length > MAX_UPLOAD_BYTES) return sendJson(res, 413, { error: 'frame too large (max 25MB)' });
      fs.mkdirSync(path.dirname(CAPTURE_FILE), { recursive: true });
      fs.writeFileSync(CAPTURE_FILE, buffer);
      lastFrameAt = Date.now();
      broadcast('detect', detectStatus());
      return sendJson(res, 200, { ok: true, frameAt: lastFrameAt });
    }

    if (p === '/api/detect/result' && req.method === 'POST') {
      const { slots, source } = await readBody(req);
      if (!Array.isArray(slots)) return sendJson(res, 400, { error: 'slots harus array' });
      lastDetection = { at: Date.now(), source: source || 'python', slots };
      let applied = 0;
      if (detectSettings.mode === 'auto') applied = applyDetectSlots(slots);
      broadcast('detect', detectStatus());
      return sendJson(res, 200, { ok: true, mode: detectSettings.mode, applied });
    }

    if (p === '/api/detect/apply' && req.method === 'POST') {
      if (!lastDetection) return sendJson(res, 400, { error: 'belum ada hasil deteksi' });
      const applied = applyDetectSlots(lastDetection.slots);
      broadcast('detect', detectStatus());
      return sendJson(res, 200, { ok: true, applied });
    }

    if (p === '/api/timer' && req.method === 'POST') {
      const { action } = await readBody(req);
      if (action === 'start') {
        if (!timerStartedAt) timerStartedAt = Date.now();
      } else if (action === 'pause') {
        if (timerStartedAt) { timerBase = timerElapsed(); timerStartedAt = null; }
      } else if (action === 'reset') {
        timerBase = 0;
        timerStartedAt = null;
      } else {
        return sendJson(res, 400, { error: 'action must be start, pause or reset' });
      }
      state.match = state.match || {};
      state.match.timer = fmtTimer(timerElapsed());
      persistState();
      return sendJson(res, 200, { timer: state.match.timer });
    }

    if (p === '/api/heroes') {
      return sendJson(res, 200, readJson(HEROES_FILE, []));
    }

    if (p === '/api/uploads') {
      if (req.method === 'GET') {
        fs.mkdirSync(UPLOADS_DIR, { recursive: true });
        const files = fs.readdirSync(UPLOADS_DIR)
          .filter((name) => fs.statSync(path.join(UPLOADS_DIR, name)).isFile())
          .sort()
          .map((name) => {
            const ext = path.extname(name).toLowerCase();
            return {
              name,
              path: '/assets/uploads/' + encodeURIComponent(name),
              size: fs.statSync(path.join(UPLOADS_DIR, name)).size,
              isVideo: ['.mp4', '.webm', '.mov'].includes(ext),
            };
          });
        return sendJson(res, 200, files);
      }
      if (req.method === 'POST') {
        const { name, data } = await readBody(req);
        if (!data || typeof data !== 'string') return sendJson(res, 400, { error: 'data (base64/data URL) is required' });
        const base64 = data.includes(',') ? data.slice(data.indexOf(',') + 1) : data;
        const buffer = Buffer.from(base64, 'base64');
        if (!buffer.length) return sendJson(res, 400, { error: 'empty upload' });
        if (buffer.length > MAX_UPLOAD_BYTES) return sendJson(res, 413, { error: 'file too large (max 25MB)' });
        const safeBase = String(name || 'upload.png').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'upload.png';
        const ext = path.extname(safeBase) || '.png';
        const stem = safeBase.slice(0, safeBase.length - ext.length) || 'upload';
        fs.mkdirSync(UPLOADS_DIR, { recursive: true });
        let filename = safeBase;
        let n = 1;
        while (fs.existsSync(path.join(UPLOADS_DIR, filename))) {
          filename = `${stem}-${Date.now().toString(36)}${n > 1 ? '-' + n : ''}${ext}`;
          n += 1;
        }
        fs.writeFileSync(path.join(UPLOADS_DIR, filename), buffer);
        return sendJson(res, 200, { ok: true, name: filename, path: '/assets/uploads/' + encodeURIComponent(filename), size: buffer.length });
      }
    }

    if (p.startsWith('/api/uploads/') && req.method === 'DELETE') {
      const name = path.basename(decodeURIComponent(p.slice('/api/uploads/'.length)));
      const file = path.join(UPLOADS_DIR, name);
      if (!file.startsWith(UPLOADS_DIR) || !fs.existsSync(file)) return sendJson(res, 404, { error: 'not found' });
      fs.unlinkSync(file);
      return sendJson(res, 200, { ok: true });
    }

    if (serveStatic(res, p)) return;

    sendJson(res, 404, { error: 'not found' });
  } catch (e) {
    sendJson(res, 500, { error: e.message });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`mpl-auto running at http://127.0.0.1:${PORT}`);
  console.log(`  overlay : http://127.0.0.1:${PORT}/overlay.html`);
  console.log(`  editor  : http://127.0.0.1:${PORT}/editor.html`);
});

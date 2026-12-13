// Shared element renderer used by both overlay.html and editor.html.
// Every layer is a plain JSON object; the renderer knows nothing about layout.
// mountLayer(layer, state, opts) — opts: { heroMap: Map<normalizedName, hero> }

export function resolvePath(obj, pathStr) {
  if (!pathStr) return undefined;
  return pathStr.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

export function fmtVal(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

export function normalizeHero(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function heroEntry(heroMap, hero) {
  if (!heroMap || !hero) return null;
  return heroMap.get(normalizeHero(typeof hero === 'string' ? hero : hero.name || hero.hero)) || null;
}

function isVisible(layer, state) {
  const vis = layer.visibility || [];
  return vis.length === 0 || vis.includes(state.phase);
}

function applyStyle(el, style = {}) {
  const s = el.style;
  if (style.fontSize != null) s.fontSize = style.fontSize + 'px';
  if (style.fontFamily) s.fontFamily = style.fontFamily;
  if (style.fontWeight) s.fontWeight = style.fontWeight;
  if (style.fontStyle) s.fontStyle = style.fontStyle;
  if (style.color) s.color = style.color;
  if (style.background) s.background = style.background;
  if (style.radius != null) s.borderRadius = style.radius + 'px';
  if (style.align) s.textAlign = style.align;
  if (style.opacity != null) s.opacity = style.opacity;
  if (style.letterSpacing != null) s.letterSpacing = style.letterSpacing + 'px';
  if (style.padding != null) s.padding = style.padding + 'px';
  if (style.border) s.border = style.border;
  if (style.shadow) s.textShadow = style.shadow;
  if (style.lineHeight != null) s.lineHeight = style.lineHeight;
  if (style.transform) s.transform = style.transform;
}

function baseStyle(layer) {
  const r = layer.rect || { x: 0, y: 0, w: 100, h: 50 };
  return {
    position: 'absolute',
    left: r.x + 'px',
    top: r.y + 'px',
    width: r.w + 'px',
    height: r.h + 'px',
    boxSizing: 'border-box',
  };
}

function setVisible(el, layer, state, displayWhenVisible = '', previewAll = false) {
  el.style.display = (previewAll || isVisible(layer, state)) ? displayWhenVisible : 'none';
}

const esc = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------- chroma key ----------
function hexToRgb(hex) {
  const h = String(hex || '#00ff00').replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
  return {
    r: parseInt(full.slice(0, 2), 16) || 0,
    g: parseInt(full.slice(2, 4), 16) || 0,
    b: parseInt(full.slice(4, 6), 16) || 0,
  };
}

// st: { chromaColor, chromaTolerance (0-200), chromaSoftness (0-150), chromaSpill (0-100) }
function processChroma(ctx, w, h, st) {
  const key = hexToRgb(st.chromaColor || '#00ff00');
  const tol = Number(st.chromaTolerance ?? 80);
  const soft = Math.max(1, Number(st.chromaSoftness ?? 40));
  const spill = Number(st.chromaSpill ?? 40) / 100;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const dominant = key.g >= key.r && key.g >= key.b ? 'g' : key.b >= key.r && key.b >= key.g ? 'b' : 'r';
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i]; const g = d[i + 1]; const b = d[i + 2];
    const dr = r - key.r; const dg = g - key.g; const db = b - key.b;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db);
    let a = 255;
    if (dist <= tol) a = 0;
    else if (dist < tol + soft) a = Math.round(255 * (dist - tol) / soft);
    d[i + 3] = Math.min(d[i + 3], a);
    // despill: pull dominant key channel toward the other two on edge pixels
    if (spill > 0 && a > 0 && a < 255) {
      if (dominant === 'g') d[i + 1] = Math.round(g * (1 - spill) + Math.max(r, b) * spill);
      else if (dominant === 'b') d[i + 2] = Math.round(b * (1 - spill) + Math.max(r, g) * spill);
      else d[i] = Math.round(r * (1 - spill) + Math.max(g, b) * spill);
    }
  }
  ctx.putImageData(img, 0, 0);
}

function mountImage(layer, st, previewAll = false) {
  const wrap = document.createElement('div');
  Object.assign(wrap.style, baseStyle(layer), { overflow: 'hidden' });
  if (layer.style?.radius != null) wrap.style.borderRadius = layer.style.radius + 'px';

  const ph = document.createElement('div');
  ph.className = 'media-placeholder';
  ph.textContent = '🖼️ No image — upload / isi URL';
  if (!previewAll) ph.style.display = 'none';

  if (!st.chroma) {
    const el = document.createElement('img');
    Object.assign(el.style, { width: '100%', height: '100%', display: 'block' });
    el.style.objectFit = st.fit || 'contain';
    wrap.append(el, ph);
    return {
      el: wrap,
      setSrc(src) {
        if (!src) return;
        ph.style.display = 'none';
        if (el.getAttribute('src') !== src) el.src = src;
      },
    };
  }

  // chroma: canvas-processed image
  const canvas = document.createElement('canvas');
  Object.assign(canvas.style, { width: '100%', height: '100%', display: 'block' });
  canvas.style.objectFit = st.fit || 'contain';
  const fallback = document.createElement('img');
  Object.assign(fallback.style, { width: '100%', height: '100%', display: 'none' });
  fallback.style.objectFit = st.fit || 'contain';
  wrap.append(canvas, fallback, ph);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  let failed = false;
  img.onload = () => {
    if (failed) return;
    ph.style.display = 'none';
    try {
      const scale = Math.min(1, 1920 / img.naturalWidth);
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      processChroma(ctx, w, h, st);
    } catch {
      failed = true;
      canvas.style.display = 'none';
      fallback.style.display = 'block';
    }
  };
  img.onerror = () => { failed = true; };
  return {
    el: wrap,
    setSrc(src) {
      if (!src) return;
      ph.style.display = 'none';
      if (fallback.getAttribute('src') !== src) fallback.src = src;
      if (img.getAttribute('src') !== src) img.src = src;
    },
  };
}

function mountVideo(layer, st, previewAll = false) {
  const wrap = document.createElement('div');
  Object.assign(wrap.style, baseStyle(layer), { overflow: 'hidden' });
  if (layer.style?.radius != null) wrap.style.borderRadius = layer.style.radius + 'px';

  const ph = document.createElement('div');
  ph.className = 'media-placeholder';
  ph.textContent = '🎞️ No video — upload / isi URL';
  if (!previewAll || layer.src || layer.bind) ph.style.display = 'none';

  const video = document.createElement('video');
  video.muted = true;
  video.loop = true;
  video.autoplay = true;
  video.playsInline = true;
  if (layer.src) video.src = layer.src;

  if (!st.chroma) {
    Object.assign(video.style, { width: '100%', height: '100%', display: 'block' });
    video.style.objectFit = st.fit || 'cover';
    wrap.append(video, ph);
    return { el: wrap, setSrc(src) { if (src) { ph.style.display = 'none'; if (video.getAttribute('src') !== src) video.src = src; } }, video };
  }

  const canvas = document.createElement('canvas');
  Object.assign(canvas.style, { width: '100%', height: '100%', display: 'block' });
  canvas.style.objectFit = st.fit || 'contain';
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  wrap.append(canvas, video, ph);
  video.style.display = 'none';
  let lastW = 0;
  let lastH = 0;
  let failed = false;
  function tick() {
    if (!wrap.isConnected) return;
    requestAnimationFrame(tick);
    if (failed || wrap.style.display === 'none' || video.readyState < 2) return;
    const scale = Math.min(1, 1280 / (video.videoWidth || 1280));
    const w = Math.max(1, Math.round(video.videoWidth * scale));
    const h = Math.max(1, Math.round(video.videoHeight * scale));
    if (w !== lastW || h !== lastH) { canvas.width = w; canvas.height = h; lastW = w; lastH = h; }
    try {
      ctx.drawImage(video, 0, 0, w, h);
      processChroma(ctx, w, h, st);
    } catch {
      failed = true;
      canvas.style.display = 'none';
      video.style.display = 'block';
      Object.assign(video.style, { width: '100%', height: '100%' });
    }
  }
  requestAnimationFrame(tick);
  return { el: wrap, setSrc(src) { if (src) { ph.style.display = 'none'; if (video.getAttribute('src') !== src) video.src = src; } }, video };
}

// ---------- main ----------
export function mountLayer(layer, state, opts = {}) {
  let el;
  let update;
  const st = layer.style || {};
  const heroMap = opts.heroMap || null;
  const previewAll = opts.previewAll || false;
  const show = (target, s, display = '') => setVisible(target, layer, s, display, previewAll);

  switch (layer.type || 'text') {
    case 'box': {
      el = document.createElement('div');
      Object.assign(el.style, baseStyle(layer));
      applyStyle(el, st);
      update = (s) => show(el, s);
      break;
    }

    case 'frame': {
      el = document.createElement('div');
      Object.assign(el.style, baseStyle(layer), { pointerEvents: 'none' });
      const bw = Number(st.borderWidth ?? 4);
      const bc = st.borderColor || '#f5c518';
      const bs = st.borderStyle || 'solid';
      const cornerLen = Number(st.cornerLength ?? 56);
      const frameStyle = st.frameStyle || 'border';
      if (frameStyle === 'corners') {
        const mk = (pos) => {
          const c = document.createElement('span');
          c.style.position = 'absolute';
          c.style.width = cornerLen + 'px';
          c.style.height = cornerLen + 'px';
          Object.assign(c.style, pos);
          return c;
        };
        const solid = `${bw}px solid ${bc}`;
        el.append(
          mk({ top: 0, left: 0, borderTop: solid, borderLeft: solid }),
          mk({ top: 0, right: 0, borderTop: solid, borderRight: solid }),
          mk({ bottom: 0, left: 0, borderBottom: solid, borderLeft: solid }),
          mk({ bottom: 0, right: 0, borderBottom: solid, borderRight: solid }),
        );
      } else {
        el.style.border = `${bw}px ${bs} ${bc}`;
        if (st.radius != null) el.style.borderRadius = st.radius + 'px';
        if (frameStyle === 'double') {
          const inner = document.createElement('div');
          inner.style.position = 'absolute';
          inner.style.inset = '8px';
          inner.style.border = `1px ${bs} ${bc}`;
          inner.style.opacity = '0.7';
          if (st.radius != null) inner.style.borderRadius = Math.max(0, st.radius - 8) + 'px';
          el.appendChild(inner);
        }
      }
      if (st.background) el.style.background = st.background;
      if (layer.text) {
        const label = document.createElement('span');
        label.className = 'frame-label';
        label.textContent = layer.text;
        Object.assign(label.style, {
          position: 'absolute', left: '50%', bottom: '-14px', transform: 'translateX(-50%)',
          background: '#0a0e17', color: bc, padding: '2px 14px',
          fontSize: (st.labelSize || 16) + 'px', fontWeight: 700, letterSpacing: '3px', whiteSpace: 'nowrap',
        });
        el.appendChild(label);
      }
      update = (s) => show(el, s);
      break;
    }

    case 'image': {
      const m = mountImage(layer, st, previewAll);
      el = m.el;
      applyStyle(el, st);
      update = (s) => {
        show(el, s);
        const src = layer.bind ? resolvePath(s, layer.bind) : layer.src;
        if (src) m.setSrc(src);
      };
      break;
    }

    case 'heroImage': {
      const m = mountImage(layer, { ...st, fit: st.fit || 'cover' }, previewAll);
      el = m.el;
      applyStyle(el, st);
      update = (s) => {
        show(el, s);
        let src = layer.src;
        const heroName = layer.bind ? resolvePath(s, layer.bind) : layer.heroName;
        const entry = heroEntry(heroMap, heroName);
        if (entry?.portrait) src = entry.portrait;
        if (!src && layer.bind) {
          const v = resolvePath(s, layer.bind);
          if (typeof v === 'string' && /^https?:|^\/|^data:/.test(v)) src = v;
        }
        if (src) m.setSrc(src);
      };
      break;
    }

    case 'teamPanel': {
      el = document.createElement('div');
      Object.assign(el.style, baseStyle(layer), { display: 'flex', alignItems: 'center', gap: '14px' });
      applyStyle(el, st);
      el.style.setProperty('--tp-logo-size', (st.logoSize ?? 64) + 'px');
      el.style.setProperty('--tp-name-size', (st.nameSize ?? 26) + 'px');
      el.style.setProperty('--tp-tag-size', (st.tagSize ?? 16) + 'px');
      if (st.nameColor) el.style.setProperty('--tp-name-color', st.nameColor);
      if (st.tagColor) el.style.setProperty('--tp-tag-color', st.tagColor);
      el.innerHTML = '<div class="tp-logo"></div><div class="tp-meta"><div class="tp-name"></div><div class="tp-tag"></div></div>';
      update = (s) => {
        show(el, s, 'flex');
        const team = resolvePath(s, layer.bind || 'teams.blue') || {};
        const logo = el.querySelector('.tp-logo');
        if (team.logo) logo.innerHTML = `<img src="${esc(team.logo)}" alt="">`;
        else logo.textContent = (team.tag || '').slice(0, 4);
        el.querySelector('.tp-name').textContent = team.name || '';
        el.querySelector('.tp-tag').textContent = team.tag || '';
      };
      break;
    }

    case 'draftBoard': {
      el = document.createElement('div');
      let previousDraftSlots = null;
      let previousDraftEntries = null;
      let previousDraftTurn = null;
      let previousAppPhase = null;
      Object.assign(el.style, baseStyle(layer));
      applyStyle(el, st);
      const cardW = Number(st.cardW ?? 140);
      const cardH = Number(st.cardH ?? 190);
      const cardGap = Number(st.cardGap ?? 8);
      const nameSize = Number(st.nameSize ?? 15);
      el.style.setProperty('--card-w', cardW + 'px');
      el.style.setProperty('--card-h', cardH + 'px');
      el.style.setProperty('--card-gap', cardGap + 'px');
      el.style.setProperty('--card-name-size', nameSize + 'px');
      el.style.setProperty('--db-team-size', (Number(st.teamSize ?? 26)) + 'px');
      // Mode "frame": ukuran kartu mengikuti frame draft board (container units di CSS).
      // Mode "fixed": pakai cardW/cardH tetap seperti sebelumnya.
      if (st.cardFit !== 'fixed') {
        el.classList.add('db-fit');
        el.style.setProperty('--card-scale', String(Number(st.cardScale ?? 1)));
        el.style.setProperty('--db-overhead', Math.round(Number(st.teamSize ?? 26) * 1.2 + 84) + 'px');
      }
      update = (s) => {
        show(el, s);
        const d = s.draft || {};
        const t = d.turn || {};
        const slotSnapshot = new Map();
        const entrySnapshot = new Map();
        for (const side of ['blue', 'red']) {
          for (const action of ['ban', 'pick']) {
            const list = action === 'ban' ? (d[side]?.bans || []) : (d[side]?.picks || []);
            for (let i = 0; i < 5; i++) {
              const value = list[i];
              const key = `${side}-${action}-${i}`;
              slotSnapshot.set(key, typeof value === 'string' ? value : value?.name || value?.hero || '');
              entrySnapshot.set(key, value || null);
            }
          }
        }
        const turnKey = t.complete ? 'complete' : `${d.step || 0}-${t.side || ''}-${t.action || ''}-${t.phase || ''}`;
        const turnChanged = previousDraftTurn !== null && previousDraftTurn !== turnKey;
        const draftEntering = s.phase === 'DRAFT' && previousAppPhase !== null && previousAppPhase !== 'DRAFT';
        const teamTag = (side) => s.teams?.[side]?.tag || side.toUpperCase();
        const team = (side) => s.teams?.[side] || {};
        const heroName = (entry) => typeof entry === 'string' ? entry : entry?.name || entry?.hero || '';
        const heroPortrait = (entry) => {
          const name = heroName(entry);
          return name ? `/assets/draft-theme/heroes/${normalizeHero(name)}.png` : (typeof entry === 'object' && entry?.portrait) || heroEntry(heroMap, entry)?.portrait || '';
        };
        const card = (entry, action, side, idx) => {
          const list = action === 'ban' ? (d[side]?.bans || []) : (d[side]?.picks || []);
          const current = !t.complete && t.side === side && t.action === action && idx === list.length;
          const key = `${side}-${action}-${idx}`;
          const wasHero = previousDraftSlots?.get(key) || '';
          if (!entry) {
            const exiting = previousDraftSlots && wasHero && previousDraftEntries?.get(key);
            const oldName = heroName(exiting);
            const oldPortrait = heroPortrait(exiting);
            return `<div class="db-card empty ${action} ${current ? 'current' : ''}" data-side="${side}" data-action="${action}" data-index="${idx}"><span>${current ? '?' : ''}</span>${exiting ? `<div class="db-exit-hero" aria-hidden="true">${oldPortrait ? `<img src="${esc(oldPortrait)}" alt="">` : `<span>${esc(oldName.slice(0, 2).toUpperCase())}</span>`}<b>${esc(oldName)}</b></div>` : ''}</div>`;
          }
          const name = heroName(entry);
          const info = heroEntry(heroMap, entry);
          const portrait = heroPortrait(entry);
          const role = info?.class || '';
          const initial = esc(name.trim().slice(0, 2).toUpperCase());
          const reveal = previousDraftSlots && wasHero !== name ? ' reveal' : '';
          const imgHtml = st.showPortrait === false
            ? `<div class="db-card-initial">${initial}</div>`
            : portrait
              ? `<img class="db-card-img" src="${esc(portrait)}" data-fallback="${esc(info?.portrait || (typeof entry === 'object' ? entry?.portrait : '') || '')}" alt="${esc(name)}" loading="lazy" onerror="if(this.dataset.fallback){this.src=this.dataset.fallback;this.dataset.fallback=''}else{this.outerHTML='<div class=db-card-initial>${initial}</div>'}">`
              : `<div class="db-card-initial">${initial}</div>`;
          return `<div class="db-card filled ${action}${reveal}" data-side="${side}" data-action="${action}" data-index="${idx}" title="${esc(name)}">
            ${imgHtml}
            ${action === 'ban' ? '<div class="db-ban-slash"></div>' : ''}
            ${action === 'pick' ? `<div class="db-card-name">${esc(name)}</div>${st.showRole && role ? `<div class="db-card-role">${esc(role.split(',')[0])}</div>` : ''}` : ''}
          </div>`;
        };
        const sideTag = (side) => `<div class="db-team-tag ${side}"><span class="db-team-emblem">${team(side).logo ? `<img src="${esc(team(side).logo)}" alt="" onerror="this.remove()">` : esc(teamTag(side).slice(0, 3))}</span><span class="db-team-copy"><b>${esc(teamTag(side))}</b><small>${esc(team(side).name || '')}</small></span></div>`;
        const bans = (side) => `<div class="db-ban-row ${side}">${Array.from({ length: 5 }, (_, i) => card(d[side]?.bans?.[i], 'ban', side, i)).join('')}</div>`;
        const picks = (side) => `<section class="db-pick-side ${side}"><div class="db-pick-row">${Array.from({ length: 5 }, (_, i) => card(d[side]?.picks?.[i], 'pick', side, i)).join('')}</div></section>`;
        const turnSide = t.side || 'blue';
        const nextSlot = t.complete ? '' : (d[turnSide]?.[t.action === 'ban' ? 'bans' : 'picks']?.length || 0) + 1;
        const eventName = s.event?.name || 'TOURNAMENT';
        const headerKicker = st.headerKicker ?? 'FIELD REPORT / DRAFT';
        const headerTitle = st.headerTitleOverride?.trim() || eventName;
        const headerMeta = st.headerMetaOverride?.trim() || [s.event?.round, s.event?.bo].filter(Boolean).join(' • ');
        const centerInfo = st.showCenterInfo ? `
          <div class="db-monitor-head"><span>BATTLEFIELD INTELLIGENCE</span><i></i></div>
          <div class="db-phase">${t.complete ? 'DRAFT COMPLETE' : esc(t.phase || '')}</div>
          <div class="db-step">STEP ${Math.min(d.step || 0, 20)} / ${t.total || 20}</div>
          <div class="db-versus">
            <span class="db-logo blue">${team('blue').logo ? `<img src="${esc(team('blue').logo)}" alt="">` : esc(teamTag('blue').slice(0, 3))}</span>
            <div class="db-vs-stack"><span class="db-vs-label">VS</span><strong>${esc(s.match?.timer || '00:00')}</strong><span class="db-direction" aria-hidden="true">${turnSide === 'red' ? '›' : '‹'}</span></div>
            <span class="db-logo red">${team('red').logo ? `<img src="${esc(team('red').logo)}" alt="">` : esc(teamTag('red').slice(0, 3))}</span>
          </div>
          <div class="db-turn">${t.complete ? 'ALL PICKS LOCKED' : `${esc(teamTag(turnSide))} &bull; ${esc((t.action || '').toUpperCase())} ${nextSlot}`}</div>` : '';
        el.innerHTML = `<div class="db-wrap ${turnChanged ? 'turn-shift' : ''} ${draftEntering ? 'draft-intro' : ''}">
          <div class="db-top">
            ${sideTag('blue')}${bans('blue')}
            <div class="db-event-plaque"><span class="db-event-kicker">${esc(headerKicker)}</span><b>${esc(headerTitle)}</b><small>${esc(headerMeta)}</small></div>
            ${bans('red')}${sideTag('red')}
          </div>
          <div class="db-main">
            ${picks('blue')}
            <div class="db-center ${turnSide} ${t.action || ''}">
              ${centerInfo}
            </div>
            ${picks('red')}
          </div>
        </div>`;
        const draftWrap = el.querySelector('.db-wrap');
        if (draftWrap) {
          const setDraftBackground = (nodes, source) => {
            if (!source) return;
            const bgPath = String(source).replace(/["\\\n\r]/g, '');
            for (const node of nodes) {
              node.style.backgroundImage = `linear-gradient(110deg,rgba(8,13,24,.74),rgba(8,13,24,.58)),url("${bgPath}")`;
              node.style.backgroundSize = 'cover';
              node.style.backgroundPosition = 'center';
            }
          };
          const sharedBg = st.backgroundImage || '';
          setDraftBackground([draftWrap], sharedBg);
          const topBg = st.backgroundTopImage || sharedBg;
          setDraftBackground([draftWrap.querySelector('.db-top'), ...draftWrap.querySelectorAll('.db-top > *')], topBg);
          setDraftBackground([draftWrap.querySelector('.db-pick-side.blue')], st.backgroundBlueImage || sharedBg);
          setDraftBackground([draftWrap.querySelector('.db-center')], st.backgroundCenterImage || sharedBg);
          setDraftBackground([draftWrap.querySelector('.db-pick-side.red')], st.backgroundRedImage || sharedBg);
        }
        previousDraftSlots = slotSnapshot;
        previousDraftEntries = entrySnapshot;
        previousDraftTurn = turnKey;
        previousAppPhase = s.phase || null;
      };
      break;
    }

    case 'killScore': {
      el = document.createElement('div');
      Object.assign(el.style, baseStyle(layer));
      applyStyle(el, st);
      el.style.setProperty('--ks-num-size', (st.numSize ?? 64) + 'px');
      el.style.setProperty('--ks-tag-size', (st.tagSize ?? 18) + 'px');
      if (st.blueColor) el.style.setProperty('--ks-blue', st.blueColor);
      if (st.redColor) el.style.setProperty('--ks-red', st.redColor);
      el.innerHTML = `<div class="ks-wrap">
        <div class="ks-side blue"><div class="ks-tag"></div><div class="ks-num"></div></div>
        <div class="ks-sep">:</div>
        <div class="ks-side red"><div class="ks-tag"></div><div class="ks-num"></div></div>
      </div>`;
      update = (s) => {
        show(el, s);
        el.querySelector('.ks-side.blue .ks-tag').textContent = s.teams?.blue?.tag || '';
        el.querySelector('.ks-side.red .ks-tag').textContent = s.teams?.red?.tag || '';
        el.querySelector('.ks-side.blue .ks-num').textContent = s.match?.kills?.blue ?? 0;
        el.querySelector('.ks-side.red .ks-num').textContent = s.match?.kills?.red ?? 0;
      };
      break;
    }

    case 'timer': {
      el = document.createElement('div');
      Object.assign(el.style, baseStyle(layer), { display: 'flex', alignItems: 'center', justifyContent: 'center' });
      applyStyle(el, st);
      update = (s) => {
        show(el, s, 'flex');
        const v = layer.bind ? resolvePath(s, layer.bind) : s.match?.timer;
        el.textContent = (layer.prefix || '') + fmtVal(v ?? '00:00') + (layer.suffix || '');
      };
      break;
    }

    case 'brbLabel': {
      el = document.createElement('div');
      Object.assign(el.style, baseStyle(layer), { display: 'flex', alignItems: 'center', justifyContent: 'center' });
      applyStyle(el, st);
      update = (s) => {
        show(el, s, 'flex');
        el.textContent = s.brb?.text || '';
      };
      break;
    }

    case 'mvpCard': {
      el = document.createElement('div');
      Object.assign(el.style, baseStyle(layer));
      applyStyle(el, st);
      el.style.setProperty('--mvp-img-size', (st.imgSize ?? 150) + 'px');
      el.style.setProperty('--mvp-title-size', (st.titleSize ?? 22) + 'px');
      el.style.setProperty('--mvp-player-size', (st.playerSize ?? 44) + 'px');
      el.style.setProperty('--mvp-hero-size', (st.heroSize ?? 22) + 'px');
      el.style.setProperty('--mvp-kda-size', (st.kdaSize ?? 18) + 'px');
      update = (s) => {
        show(el, s);
        const m = s.mvp || {};
        const team = s.teams?.[m.team] || {};
        const info = heroEntry(heroMap, m.hero);
        const portrait = info?.portrait || '';
        el.innerHTML = `<div class="mvp-card">
          ${portrait ? `<img class="mvp-img" src="${esc(portrait)}" alt="">` : ''}
          <div class="mvp-title">MVP</div>
          <div class="mvp-player">${esc(m.player || '')}</div>
          <div class="mvp-hero">${esc(m.hero || '')}</div>
          <div class="mvp-team">${esc(team.tag || '')}</div>
          <div class="mvp-kda">
            <span><b>${m.kills ?? 0}</b>K</span>
            <span><b>${m.deaths ?? 0}</b>D</span>
            <span><b>${m.assists ?? 0}</b>A</span>
          </div>
        </div>`;
      };
      break;
    }

    case 'sponsorStrip': {
      el = document.createElement('div');
      Object.assign(el.style, baseStyle(layer), { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '24px' });
      applyStyle(el, st);
      el.style.setProperty('--sp-size', (st.fontSize ?? 16) + 'px');
      update = (s) => {
        show(el, s, 'flex');
        el.innerHTML = (s.sponsors || []).map((name) => `<span class="sp-chip">${esc(name)}</span>`).join('');
      };
      break;
    }

    case 'video': {
      const m = mountVideo(layer, st, previewAll);
      el = m.el;
      applyStyle(el, st);
      update = (s) => {
        show(el, s);
        const src = layer.bind ? resolvePath(s, layer.bind) : layer.src;
        if (src && m.video.getAttribute('src') !== src) m.video.src = src;
      };
      break;
    }

    case 'text':
    default: {
      el = document.createElement('div');
      Object.assign(el.style, baseStyle(layer), { display: 'flex', alignItems: 'center' });
      applyStyle(el, st);
      if (st.align === 'center') el.style.justifyContent = 'center';
      else if (st.align === 'right') el.style.justifyContent = 'flex-end';
      el.style.whiteSpace = st.wrap ? 'normal' : 'nowrap';
      update = (s) => {
        show(el, s, 'flex');
        let txt;
        if (layer.template) {
          txt = layer.template.replace(/\{([^}]+)\}/g, (_, pathExpr) => fmtVal(resolvePath(s, pathExpr.trim())));
        } else if (layer.bind) {
          txt = fmtVal(resolvePath(s, layer.bind));
        } else {
          txt = layer.text || '';
        }
        el.textContent = (layer.prefix || '') + txt + (layer.suffix || '');
      };
      break;
    }
  }

  update(state);
  return { el, update, layer };
}

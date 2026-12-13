const $ = (selector) => document.querySelector(selector);
const heroGrid = $('#heroGrid');
let heroes = [];
let state = null;
let toastTimer = null;
let resetConfirmOpen = false;

const normalizeHero = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const heroArt = (hero) => `/assets/draft-theme/heroes/${normalizeHero(hero.name)}.png`;

function announce(message, isError = false) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.toggle('error', isError);
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2200);
}

function draftCounts() {
  const d = state?.draft || {};
  return {
    bans: ['blue', 'red'].reduce((sum, side) => sum + (d[side]?.bans || []).filter(Boolean).length, 0),
    picks: ['blue', 'red'].reduce((sum, side) => sum + (d[side]?.picks || []).filter(Boolean).length, 0),
  };
}

function usedHeroMap() {
  const used = new Map();
  const d = state?.draft || {};
  for (const side of ['blue', 'red']) {
    for (const action of ['ban', 'pick']) {
      const list = action === 'ban' ? d[side]?.bans : d[side]?.picks;
      (list || []).forEach((entry, index) => {
        const name = typeof entry === 'string' ? entry : entry?.name || entry?.hero || '';
        if (name) used.set(normalizeHero(name), `${action.toUpperCase()} ${index + 1} ${side.toUpperCase()}`);
      });
    }
  }
  return used;
}

function renderTurn() {
  const turn = state?.draft?.turn || {};
  const banner = $('#turnBanner');
  const counts = draftCounts();
  $('#draftCount').textContent = `BAN ${counts.bans}/10 · PICK ${counts.picks}/10`;
  if (turn.complete) {
    banner.textContent = 'DRAFT SELESAI · 20 / 20';
    banner.className = 'turn-banner complete';
    heroGrid.classList.add('draft-complete');
    return;
  }
  heroGrid.classList.remove('draft-complete');
  const side = turn.side || 'blue';
  const action = turn.action || 'ban';
  const team = state?.teams?.[side]?.tag || side.toUpperCase();
  const list = action === 'ban' ? state?.draft?.[side]?.bans : state?.draft?.[side]?.picks;
  const slot = (list || []).filter(Boolean).length + 1;
  banner.textContent = `${team} · ${action.toUpperCase()} ${slot} · ${turn.phase || ''} · PILIH HERO`;
  banner.className = `turn-banner ${action === 'pick' ? 'pick' : ''}`;
}

function renderHeroes() {
  if (!state || !heroes.length) return;
  const query = normalizeHero($('#search').value);
  const used = usedHeroMap();
  const matches = heroes.filter((hero) => !query || normalizeHero(hero.name).includes(query));
  $('#empty').hidden = matches.length > 0;
  heroGrid.innerHTML = matches.map((hero) => {
    const usedBy = used.get(normalizeHero(hero.name));
    const role = String(hero.class || '').split(',')[0];
    return `<button class="hero-card ${usedBy ? 'used' : ''}" type="button" data-hero="${escapeHtml(hero.name)}" ${usedBy ? 'disabled' : ''} title="${escapeHtml(hero.name + (usedBy ? ` — sudah dipakai: ${usedBy}` : ` — ${role}`))}">
      <img src="${escapeHtml(heroArt(hero))}" data-fallback="${escapeHtml(hero.portrait || '')}" alt="${escapeHtml(hero.name)}" loading="lazy" onerror="if(this.dataset.fallback){this.src=this.dataset.fallback;this.dataset.fallback=''}else{this.style.visibility='hidden'}">
      <b>${escapeHtml(hero.name)}</b><small>${escapeHtml(role || 'HERO')}</small>
      ${usedBy ? `<span class="used-badge">${escapeHtml(usedBy)}</span>` : ''}
    </button>`;
  }).join('');
  heroGrid.querySelectorAll('[data-hero]').forEach((button) => button.addEventListener('click', () => confirmHero(button.dataset.hero)));
}

function render() {
  renderTurn();
  renderHeroes();
  $('#undoBtn').disabled = !(state?.draft?.history || []).length;
}

async function request(path, body = {}) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
  return result;
}

async function confirmHero(name) {
  try {
    await request('/api/draft/confirm', { hero: name });
    announce(`${name} masuk draft`);
  } catch (error) { announce(error.message, true); }
}

$('#search').addEventListener('input', renderHeroes);
$('#undoBtn').addEventListener('click', async () => {
  try { await request('/api/draft/undo'); announce('Pilihan terakhir dibatalkan'); }
  catch (error) { announce(error.message, true); }
});
$('#resetBtn').addEventListener('click', () => {
  resetConfirmOpen = !resetConfirmOpen;
  $('#resetConfirm').hidden = !resetConfirmOpen;
});
$('#cancelReset').addEventListener('click', () => {
  resetConfirmOpen = false;
  $('#resetConfirm').hidden = true;
});
$('#confirmReset').addEventListener('click', async () => {
  try {
    await request('/api/draft/reset');
    announce('Draft dikosongkan');
    resetConfirmOpen = false;
    $('#resetConfirm').hidden = true;
  } catch (error) { announce(error.message, true); }
});
document.addEventListener('keydown', (event) => {
  if (event.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
    event.preventDefault();
    $('#search').focus();
  } else if (event.key === 'Escape') {
    $('#search').value = '';
    $('#search').blur();
    resetConfirmOpen = false;
    $('#resetConfirm').hidden = true;
    renderHeroes();
  }
});

async function init() {
  try {
    const [stateResponse, heroesResponse] = await Promise.all([fetch('/api/state'), fetch('/api/heroes')]);
    if (!stateResponse.ok || !heroesResponse.ok) throw new Error('Gagal memuat data draft');
    state = await stateResponse.json();
    heroes = await heroesResponse.json();
    $('#connection').textContent = 'TERHUBUNG';
    $('#connection').classList.add('online');
    render();
  } catch (error) { announce(error.message, true); }
}

const events = new EventSource('/events');
events.addEventListener('open', () => {
  $('#connection').textContent = 'TERHUBUNG';
  $('#connection').classList.add('online');
});
events.addEventListener('error', () => {
  $('#connection').textContent = 'MENYAMBUNG ULANG';
  $('#connection').classList.remove('online');
});
events.addEventListener('state', (event) => {
  try { state = JSON.parse(event.data); render(); } catch { /* Ignore invalid state frames. */ }
});
events.addEventListener('heroes', async () => {
  try {
    heroes = await (await fetch('/api/heroes')).json();
    renderHeroes();
  } catch { /* Keep the previous local grid. */ }
});

init();

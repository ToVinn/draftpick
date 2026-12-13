import { mountLayer, normalizeHero } from './shared/elements.js';

const CANVAS = { width: 1920, height: 1080 };
const stage = document.getElementById('stage');
const mounted = new Map();
const heroMap = new Map();
let layout = null;
let state = { phase: 'BRB' };

function fit() {
  const scale = Math.min(window.innerWidth / CANVAS.width, window.innerHeight / CANVAS.height);
  stage.style.transform = `scale(${scale})`;
}
window.addEventListener('resize', fit);
fit();

function renderAll() {
  stage.innerHTML = '';
  mounted.clear();
  const layers = [...(layout?.layers || [])].sort((a, b) => (a.z || 0) - (b.z || 0));
  for (const layer of layers) {
    const m = mountLayer(layer, state, { heroMap });
    m.el.dataset.id = layer.id;
    stage.appendChild(m.el);
    mounted.set(layer.id, m);
  }
}

function updateAll() {
  for (const m of mounted.values()) m.update(state);
}

async function loadHeroes() {
  try {
    const heroes = await (await fetch('/api/heroes')).json();
    heroMap.clear();
    for (const h of heroes) heroMap.set(normalizeHero(h.name), h);
  } catch { /* portraits optional */ }
}

async function init() {
  const [layoutRes, stateRes] = await Promise.all([
    fetch('/api/layout'),
    fetch('/api/state'),
    loadHeroes(),
  ]);
  layout = await layoutRes.json();
  state = await stateRes.json();
  renderAll();
}

if (!new URLSearchParams(location.search).has('nostream')) {
  const events = new EventSource('/events');
  events.addEventListener('state', (e) => {
    state = JSON.parse(e.data);
    updateAll();
  });
  events.addEventListener('layout', (e) => {
    layout = JSON.parse(e.data);
    renderAll();
  });
  events.addEventListener('heroes', () => loadHeroes().then(renderAll));
}

init();

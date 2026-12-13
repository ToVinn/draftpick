// MLBB draft state machine.
// A = blue side (left), B = red side (right).
// 5 bans per team, 20 steps: BAN 1 (6) -> PICK 1 (6) -> BAN 2 (4) -> PICK 2 (4).

export const DRAFT_ORDER = [
  ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'],
  ['blue', 'pick'], ['red', 'pick'], ['red', 'pick'], ['blue', 'pick'], ['blue', 'pick'], ['red', 'pick'],
  ['blue', 'ban'], ['red', 'ban'], ['blue', 'ban'], ['red', 'ban'],
  ['blue', 'pick'], ['red', 'pick'], ['red', 'pick'], ['blue', 'pick'],
];

export const TOTAL_STEPS = DRAFT_ORDER.length;

export function describeTurn(step) {
  if (step >= TOTAL_STEPS) return { complete: true, phase: 'DRAFT COMPLETE' };
  const [side, action] = DRAFT_ORDER[step];
  let phase;
  if (step < 6) phase = 'BAN PHASE 1';
  else if (step < 12) phase = 'PICK PHASE 1';
  else if (step < 16) phase = 'BAN PHASE 2';
  else phase = 'PICK PHASE 2';
  return { complete: false, side, action, phase, step: step + 1, total: TOTAL_STEPS };
}

function usedHeroes(draft) {
  const all = [];
  for (const side of ['blue', 'red']) {
    all.push(...(draft[side]?.bans || []), ...(draft[side]?.picks || []));
  }
  return all;
}

export function applyConfirm(draft, hero) {
  const name = String(hero || '').trim();
  if (!name) throw new Error('hero is required');
  if (draft.step >= TOTAL_STEPS) throw new Error('draft is complete');
  if (usedHeroes(draft).some((h) => h.toLowerCase() === name.toLowerCase())) {
    throw new Error(`${name} already used in this draft`);
  }
  const [side, action] = DRAFT_ORDER[draft.step];
  const list = action === 'ban' ? draft[side].bans : draft[side].picks;
  // Isi slot kosong pertama (mendukung array yang di-padding slot manual/auto).
  const emptyIdx = list.findIndex((h) => !h);
  if (emptyIdx === -1) list.push(name);
  else list[emptyIdx] = name;
  draft.history.push({ side, action, hero: name });
  draft.step += 1;
  draft.turn = describeTurn(draft.step);
  return draft;
}

export function applyUndo(draft) {
  if (!draft.history?.length) throw new Error('nothing to undo');
  const last = draft.history.pop();
  const list = last.action === 'ban' ? draft[last.side].bans : draft[last.side].picks;
  const idx = list.lastIndexOf(last.hero);
  if (idx >= 0) {
    list[idx] = '';
    while (list.length && !list[list.length - 1]) list.pop();
  }
  draft.step -= 1;
  draft.turn = describeTurn(draft.step);
  return draft;
}

export function applyReset(draft) {
  draft.step = 0;
  draft.blue = { bans: [], picks: [] };
  draft.red = { bans: [], picks: [] };
  draft.history = [];
  draft.turn = describeTurn(0);
  return draft;
}

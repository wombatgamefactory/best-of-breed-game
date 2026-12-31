// playout.js - imagined shows for Hard: a guess at every card it can't see, and the rest of the show with everyone choosing as Medium
// does, by the game's own engine. The players in it know only what they could: their hand and what the table has shown.

import { applyAction, breedOf, cloneState, determinise, faceInfo, rngNext, rngPick, CONSTANTS } from '../engine/index.js';
import { K, choices, countHand, giveFrom, pick, toAction, truth } from './brain.js';

const MAX_TURNS = 60; // an imagined show that goes on longer is scored as it stands

/** What the cards hidden in somebody else's entry may be, as faces: true or a lie as likely as the player to act believes. */
function guessHidden(p, know, rng) {
  const e = p.entry;
  const left = { ...know.unseen };
  const down = [];
  const face = `dog-${e.breed}`;
  const put = (f) => { left[f]--; down.push(f); };
  let wrong = 0;
  if (rngNext(rng) >= truth(p)) { wrong = 1; while (wrong < e.hidden && rngNext(rng) < 0.35) wrong++; }
  wrong = Math.max(wrong, e.hidden - (left[face] || 0));
  for (let i = 0; i < e.hidden - wrong; i++) put(face);
  for (let i = 0; i < wrong; i++) {
    const all = Object.keys(left).filter((f) => left[f] > 0 && f !== face);
    const cats = all.filter((f) => faceInfo(f).cat);
    const dogs = all.filter((f) => !faceInfo(f).cat);
    const from = cats.length && (!dogs.length || rngNext(rng) < (p.knownCat ? 0.85 : K.catInLie)) ? cats : dogs.length ? dogs : all;
    if (!from.length) { put(face); continue; }
    put(rngPick(rng, from));
  }
  return down;
}

/** A guess at the whole game, from the view and its position. */
export function imagine(view, p, know, rng) {
  const opts = view.entry && !view.entry.down && view.entry.hidden ? { down: guessHidden(p, know, rng) } : {};
  return determinise(view, rng, opts);
}

/** The position of the player to act in an imagined game. `table` is what everyone has seen: { seen, first, doubt, shown }. */
function glance(state, table) {
  const { toAct: me, n, params, entry: v } = state;
  const c = countHand(state.hands[me]);
  const counts = state.hands.map((h) => h.length);
  let rivals = 0;
  let after = 0;
  for (let s = 0; s < n; s++) if (s !== me && !state.out[s] && counts[s]) rivals++;
  if (v) for (let s = (me + 1) % n; s !== v.seat; s = (s + 1) % n) if (!state.out[s]) after++;
  const seen = table.seen.slice();
  let total = params.deck - state.hands[me].length;
  if (v) { seen[v.breed] += v.up.length; }
  for (const k of seen) total -= k;
  const cats = params.cats - c[0];
  return {
    me, n, params, counts, c, seen, after, rivals, total, cats, cardCost: 1 + ((params.catPoints - 1) * cats) / Math.max(1, total),
    entry: v ? { seat: v.seat, breed: v.breed, count: v.up.length + v.down.length, up: v.up.length, hidden: v.down.length, first: table.first, left: counts[v.seat] } : null,
    r: v ? CONSTANTS.COPIES - seen[v.breed] - c[v.breed] : 0, shown: table.shown[me], myDoubt: table.doubt[me], knownDogs: v ? Math.min(v.down.length, Math.max(0, table.shown[v.seat][v.breed])) : 0,
    knownCat: v && table.shown[v.seat][0] ? 1 : 0, doubt: v ? table.doubt[v.seat] : 1, tookWrong: false, tookRight: 0, turns: 0,
  };
}

/** The table after an action, before the engine makes it. */
function watch(state, table, action) {
  const { entry: v, toAct: me } = state;
  if (action.type === 'enter') {
    if (v) table.seen[v.breed] += v.up.length;
    table.first = action.down.length;
    // nobody can tell what went in hidden, so only what is certain stays known
    const own = table.shown[me].slice();
    own[breedOf(action.up[0])] = Math.max(0, own[breedOf(action.up[0])] - action.up.length);
    table.shown[me] = own;
  } else if (action.type === 'call') {
    const lie = v.down.some((c) => breedOf(c) !== v.breed);
    const loser = lie ? v.seat : me;
    const own = countHand([...v.up, ...v.down]);
    table.shown[loser] = table.shown[loser].map((k, b) => k + own[b]);
    table.doubt[v.seat] = Math.min(2.2, Math.max(0.5, table.doubt[v.seat] * (lie ? 1.3 : 0.75)));
  }
}

/** What the table has seen, as an imagined game starts from it. */
export function tableOf(p, trust, held) {
  const seen = p.seen.slice();
  if (p.entry) seen[p.entry.breed] -= p.entry.up;
  const shown = held.map((list, s) => {
    if (s === p.me) return p.shown.slice();
    const c = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const x of list) { const f = faceInfo(x.face); c[f.cat ? 0 : f.breed]++; }
    return c;
  });
  return { seen, first: p.entry ? p.entry.first : 0, doubt: trust, shown };
}

/** Plays `first` and then the rest of this show on a copy of `world`; gives { totals, over } at its end. */
export function playOut(world, table0, first, rng0) {
  const state = cloneState(world);
  const table = { seen: table0.seen.slice(), first: table0.first, doubt: table0.doubt.slice(), shown: table0.shown.slice() };
  const rng = { s: rng0.s };
  const show = state.handNo;
  let action = first;
  for (let turn = 0; ; turn++) {
    watch(state, table, action);
    applyAction(state, action, { silent: true, trusted: true });
    if (state.phase === 'over' || state.handNo !== show) return state.totals;
    if (turn >= MAX_TURNS) return state.totals.map((t, s) => t + state.hands[s].length * 0.7);
    const hand = state.hands[state.toAct];
    if (state.phase === 'give') action = giveFrom(hand);
    else {
      const list = choices(glance(state, table));
      action = list.length ? toAction(pick(list, rngNext(rng)), hand) : { type: 'take', from: 'centre' };
    }
  }
}

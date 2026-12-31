// lib.mjs - this game's test helpers. The check harness (suite, roundTrip, same, throws) is the kit's, re-exported.

import { startGame, fullDeck, sortCards, cardInfo, cardFace, breedOf, viewFor, shuffle } from '../src/engine/index.js';

export { suite, roundTrip, same, throws } from './kit/lib.mjs';

/** A short name to an id: 'P', 'P2' ... the first, second ... poodle; 'K', 'K3' the first, third cat. */
const LETTERS = { C: 1, W: 2, S: 3, B: 4, P: 5, D: 6, O: 7, G: 8 }; // Chihuahua, Westie, Shiba, Blue heeler, Poodle, Dalmatian, Old English, Great Dane
export function id(short) {
  if (cardInfo(short)) return short;
  const m = /^([CWSBPDOGK])([1-8]?)$/.exec(short);
  if (!m) throw new Error(`no such card: ${short}`);
  const k = Number(m[2] || 1);
  return m[1] === 'K' ? `c-${k}` : `d-${LETTERS[m[1]]}-${'abcde'[k - 1]}`;
}
/** 'P P2 K' -> ids. */
export const ids = (text) => (Array.isArray(text) ? text : text.split(/\s+/).filter(Boolean)).map(id);
export const enter = (up, down = '') => ({ type: 'enter', up: ids(up), down: ids(down) });
export const TAKE = { type: 'take', from: 'entry' };
export const CENTRE = { type: 'take', from: 'centre' };
export const CALL = { type: 'call' };
export const give = (card) => ({ type: 'give', card: id(card) });

/**
 * A position in the middle of a show. `hands` as short card lists by seat; `entry` = { seat, up, down } on the table; `centre` in
 * the order the cards come up (first = next); `discard`; `out` as a list of seats. Cards placed nowhere go under the given centre
 * cards, or into the discard pile with rest: 'discard', so conservation holds.
 */
export function position({ hands, toAct = 0, entry = null, centre = null, discard = '', out = [], rules = {}, totals = null, manual = [], rest = 'centre', seed = 1 }) {
  const n = hands.length;
  const g = startGame({ seed, players: n, rules, manualSeats: manual }).state;
  g.hands = hands.map((h) => sortCards(ids(h)));
  g.entry = entry ? { seat: entry.seat, breed: breedOf(ids(entry.up)[0]), up: sortCards(ids(entry.up)), down: sortCards(ids(entry.down || '')) } : null;
  g.trick = entry ? { n: 1, leader: entry.seat, plays: [entry.seat] } : null;
  g.discard = ids(discard);
  const top = ids(centre || '').reverse();
  const used = new Set([...g.hands.flat(), ...g.discard, ...top, ...(g.entry ? [...g.entry.up, ...g.entry.down] : [])]);
  const left = fullDeck(g.params.cats).filter((c) => !used.has(c));
  g.centre = rest === 'centre' ? [...left, ...top] : top;
  if (rest === 'discard') g.discard.push(...left);
  if (rest === 'none') { // both piles really empty: whoever is not to act holds the rest
    g.discard = [];
    g.centre = [];
    g.hands[(toAct + n - 1) % n] = sortCards([...g.hands[(toAct + n - 1) % n], ...left]);
  }
  g.out = g.out.map((_, s) => out.includes(s));
  g.toAct = toAct;
  g.leader = entry ? entry.seat : toAct;
  if (totals) g.totals = totals;
  return g;
}

/** Every card of the game is in exactly one place (R17): a hand, the build, the entry, the rescue centre, the discard pile. */
export function conservation(state) {
  const deck = fullDeck(state.params.cats);
  const seen = new Map();
  const places = [
    ...state.hands.flatMap((h, s) => h.map((c) => [c, `hand ${s}`])), ...state.build.map((b) => [b.card, 'build']),
    ...(state.entry ? [...state.entry.up, ...state.entry.down].map((c) => [c, 'entry']) : []),
    ...state.centre.map((c) => [c, 'rescue centre']), ...state.discard.map((c) => [c, 'discard pile']),
  ];
  for (const [c, w] of places) {
    if (!deck.includes(c)) return { ok: false, problem: `${c} is not in the deck (${w})` };
    if (seen.has(c)) return { ok: false, problem: `${c} in ${seen.get(c)} and ${w}` };
    seen.set(c, w);
  }
  return seen.size === deck.length ? { ok: true, problem: '' } : { ok: false, problem: `${seen.size} cards placed of ${deck.length}` };
}

/** Every card id `seat` may not see: all but its hand, its build and its own hidden cards. Even the cards on show are only faces in a view. */
export function idsNotFor(state, seat) {
  const mine = new Set([...(state.hands[seat] || []), ...(seat === state.toAct ? state.build.map((b) => b.card) : []), ...(state.entry && state.entry.seat === seat ? state.entry.down : [])]);
  return fullDeck(state.params.cats).filter((c) => !mine.has(c));
}

/**
 * The same game with the cards `seat` can't see dealt differently: everything in the other hands, somebody else's build and hidden
 * cards, the rescue centre and the discard pile is gathered, shuffled and put back in the same numbers. What `seat` may know is
 * unchanged, so its view must be too, whatever the engine keeps inside. (The seat's own notes are what it saw at the time.)
 */
export function reshuffleUnseen(state, seat, rng) {
  const s = JSON.parse(JSON.stringify(state));
  const own = s.entry && s.entry.seat === seat;
  const pool = shuffle(rng, [...s.hands.flatMap((h, i) => (i === seat ? [] : h)), ...(s.toAct === seat ? [] : s.build.map((b) => b.card)), ...(s.entry && !own ? s.entry.down : []), ...s.centre, ...s.discard]);
  const deal = (k) => pool.splice(0, k);
  s.hands = s.hands.map((h, i) => (i === seat ? h : sortCards(deal(h.length))));
  if (s.toAct !== seat) s.build = s.build.map((b) => ({ card: deal(1)[0], up: b.up }));
  if (s.entry && !own) s.entry.down = deal(s.entry.down.length);
  s.centre = deal(s.centre.length);
  s.discard = deal(s.discard.length);
  // what others wrote down, and what they did, may be anything
  s.notes = s.notes.map((x, i) => (i === seat ? x : []));
  s.secrets = s.secrets.filter((x) => x.seat === seat);
  s.stats = s.stats.map((x) => Object.fromEntries(Object.keys(x).map((k) => [k, 99])));
  s.handLog = s.handLog.map((h) => ({ ...h, stats: h.stats.map(() => ({ lies: 99 })) }));
  return s;
}

/** A leak in the view of `seat`, in words, or null: a card id it may not see, or anything that changes with the cards it can't see. */
export function viewLeak(state, seat, rng, view = viewFor) {
  const text = JSON.stringify(view(state, seat));
  const bad = idsNotFor(state, seat).find((c) => text.includes(`"${c}"`));
  if (bad) return `card ${bad} is in the view of seat ${seat}`;
  const other = JSON.stringify(view(reshuffleUnseen(state, seat, rng), seat));
  if (other === text) return null;
  let i = 0;
  while (text[i] === other[i]) i++;
  return `the view of seat ${seat} depends on a card it can't see, at ...${text.slice(Math.max(0, i - 60), i + 20)}...`;
}

/** Any card id in the text of an event or a log line. */
export const idIn = (x) => (JSON.stringify(x).match(/\b(?:d-[1-8]-[a-e]|c-[1-8])\b/) || [null])[0];
export { cardFace };

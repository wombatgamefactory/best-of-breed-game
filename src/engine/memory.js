// memory.js - what a player who paid attention can work out, and a whole game that fits it. For bots (and the page, if it wants to
// remind somebody). Everything here is worked out from a VIEW alone, so it can't know more than the player does.

import { fullDeck, cardFace, sortCards, faceInfo } from './cards.js';
import { emptyStats } from './state.js';
import { forkRng, rngNext, shuffle } from './rng.js';

/** Takes one of `face` out of a list of { face, sure }, a sure one first. */
function drop(list, face) {
  let i = list.findIndex((x) => x.face === face && x.sure);
  if (i < 0) i = list.findIndex((x) => x.face === face);
  return i < 0 ? list : [...list.slice(0, i), ...list.slice(i + 1)];
}
const dogFace = (breed) => `dog-${breed}`;
const unsure = (list) => list.map((x) => ({ face: x.face, sure: false }));

/**
 * What the viewer knows about where the cards are:
 *   held     by seat, [{ face, sure }]: cards it has seen go into that hand and not seen leave. `sure` turns false once that player
 *            has hidden or given away cards the viewer didn't see, which may have been these. Empty for the viewer's own seat.
 *   discard  faces it knows to be in the discard pile: cards shown face up, and its own hidden ones. Forgotten at a shuffle (R16)
 *   unseen   { face: count } of every card it can't place: not its own, not on show, not in `discard`, not `sure` in a hand
 *   places   where those unseen cards are, by number: { hands: [by seat], entry, centre, discard }
 *   total    how many unseen cards there are
 */
export function recall(view) {
  const me = view.seat;
  const held = Array.from({ length: view.n }, () => []);
  let discard = [];
  const note = new Map(); // by seq and type
  for (const x of view.notes) note.set(`${x.seq}:${x.type}`, x);
  let before = null; // the owner's list before it hid the cards of the entry on the table, while nobody unseen has taken one
  let onTable = null; // { seat, breed, up }
  const toDiscard = (seq) => {
    if (!onTable) return;
    for (let k = 0; k < onTable.up; k++) discard.push(dogFace(onTable.breed));
    const mine = note.get(`${seq}:discarded`);
    if (mine) discard.push(...mine.faces);
    onTable = null;
  };
  for (const ev of view.history) {
    switch (ev.type) {
      case 'entry-made': {
        toDiscard(ev.seq);
        onTable = { seat: ev.seat, breed: ev.breed, up: ev.up };
        before = null;
        if (ev.seat === me) break;
        for (let k = 0; k < ev.up; k++) held[ev.seat] = drop(held[ev.seat], dogFace(ev.breed));
        if (ev.hidden) { before = held[ev.seat]; held[ev.seat] = unsure(held[ev.seat]); }
        break;
      }
      case 'card-taken': {
        const took = note.get(`${ev.seq}:took`);
        const lost = note.get(`${ev.seq}:lost`);
        if (ev.from === 'entry') {
          if (lost) held[ev.seat].push({ face: lost.faces[0], sure: true });
          else if (took) { held[ev.owner] = drop(held[ev.owner], took.faces[0]); before = before && drop(before, took.faces[0]); } else before = null;
        }
        break;
      }
      case 'pile-shuffled': discard = []; break;
      case 'card-revealed':
        if (ev.owner !== me) { held[ev.owner] = drop(held[ev.owner], ev.face); before = before && drop(before, ev.face); }
        break;
      case 'entry-collected':
        if (before && ev.owner !== me) held[ev.owner] = before; // every card it had hidden has now been seen
        before = null;
        onTable = null;
        if (ev.seat !== me) held[ev.seat].push(...ev.faces.map((face) => ({ face, sure: true })));
        break;
      case 'card-given': {
        const gave = note.get(`${ev.seq}:gave`);
        const got = note.get(`${ev.seq}:got`);
        if (gave) held[ev.to].push({ face: gave.faces[0], sure: true });
        else held[ev.seat] = got ? drop(held[ev.seat], got.faces[0]) : unsure(held[ev.seat]);
        break;
      }
      case 'round-ended': if (ev.how !== 'beaten') toDiscard(ev.seq); break; // the entry that beat it stays on the table
      default: break;
    }
  }
  // `before` is what the owner surely had when it made this entry; what it has left is only as sure as `held` says
  const unseen = {};
  for (const id of fullDeck(view.params.cats)) unseen[cardFace(id)] = (unseen[cardFace(id)] || 0) + 1;
  const known = [...view.hand, ...view.build.map((b) => b.card), ...((view.entry && view.entry.down) || [])].map(cardFace);
  if (view.entry) for (let k = 0; k < view.entry.up; k++) known.push(dogFace(view.entry.breed));
  known.push(...discard, ...held.flatMap((list) => list.filter((x) => x.sure).map((x) => x.face)));
  for (const f of known) unseen[f]--;
  const places = {
    hands: view.counts.map((c, s) => (s === me ? 0 : c - held[s].filter((x) => x.sure).length)),
    entry: view.entry && !view.entry.down ? view.entry.hidden : 0,
    centre: view.centre,
    discard: view.discard - discard.length,
  };
  return { held, discard, unseen, places, total: Object.values(unseen).reduce((a, x) => a + x, 0) };
}

/**
 * A complete game state that fits the view, for a search bot: the cards the viewer can place go where they are, the rest at random.
 * Play on it with applyAction(state, action, { silent: true }); it is the caller's own. `rng` is advanced.
 * @param {{ down?: string[], keep?: number }} [opts]
 *   down  faces for the hidden cards of somebody else's entry (as many as there are, each unseen): how a bot says what it believes.
 *         Without it they are drawn at random like the rest, which makes far more entries lies than players do
 *   keep  how likely a card that went into a hand and may have been hidden since is still there (default 0.5)
 * The state has an empty history and no notes, so a bot that reads those must be played on the real view only.
 */
export function determinise(view, rng, opts = {}) {
  const know = recall(view);
  const me = view.seat;
  const used = new Set([...view.hand, ...view.build.map((b) => b.card), ...((view.entry && view.entry.down) || [])]);
  const ids = {}; // the free ids of each face
  for (const id of fullDeck(view.params.cats)) if (!used.has(id)) (ids[cardFace(id)] ||= []).push(id);
  const unseen = { ...know.unseen };
  const idOf = (face) => ids[face].pop();
  const place = (face) => { unseen[face]--; return idOf(face); };
  const up = view.entry ? Array.from({ length: view.entry.up }, () => idOf(dogFace(view.entry.breed))) : [];
  const discard = know.discard.map(idOf);
  const hands = know.held.map((list, s) => (s === me ? [...view.hand] : list.filter((x) => x.sure).map((x) => idOf(x.face))));
  let down = view.entry && view.entry.down ? [...view.entry.down] : [];
  if (opts.down && know.places.entry) {
    if (opts.down.length !== know.places.entry || opts.down.some((f, i) => !faceInfo(f) || !(unseen[f] >= opts.down.filter((g, j) => g === f && j <= i).length))) throw new Error('determinise: those can’t be the hidden cards');
    down = opts.down.map(place);
  }
  const keep = opts.keep === undefined ? 0.5 : opts.keep;
  know.held.forEach((list, s) => {
    for (const x of list) if (!x.sure && hands[s].length < view.counts[s] && unseen[x.face] > 0 && rngNext(rng) < keep) hands[s].push(place(x.face));
  });
  const pool = shuffle(rng, Object.entries(unseen).flatMap(([f, k]) => Array.from({ length: k }, () => idOf(f))));
  if (know.places.entry && !down.length) down = pool.splice(0, know.places.entry);
  for (let s = 0; s < view.n; s++) if (s !== me) hands[s].push(...pool.splice(0, view.counts[s] - hands[s].length));
  discard.push(...pool.splice(0, view.discard - discard.length));
  const none = () => Array.from({ length: view.n }, () => []);
  return {
    kind: 'game', schema: 1, seed: 'imagined', n: view.n, rules: view.rules, params: view.params, rulesCode: view.rulesCode, rng: forkRng(rng), deals: null, manualSeats: [],
    handNo: view.handNo, trickNo: view.trickNo, phase: view.phase, toAct: view.toAct, leader: view.leader, hands: hands.map(sortCards), build: view.build.map((b) => ({ ...b })),
    entry: view.entry ? { seat: view.entry.seat, breed: view.entry.breed, up: sortCards(up), down: sortCards(down) } : null,
    giving: view.giving ? { ...view.giving } : null, out: [...view.out], centre: pool, discard, trick: view.entry ? { n: view.trickNo + 1, leader: view.leader, plays: [view.entry.seat] } : null,
    totals: [...view.totals], showsFinished: [...view.showsFinished], handLog: view.handLog.map((h) => ({ ...h, stats: [] })), stats: view.counts.map(emptyStats),
    measures: { shows: view.handLog.length, tricks: 0, turns: 0 }, result: view.result, history: [], rounds: [], notes: none(), seq: 0, secrets: [],
  };
}

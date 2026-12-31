// legality.js - what the seat to act may do, and why not. Every function takes a state or that seat's own view and reads only what
// the seat may know, so the engine, the page and the bots share one set of rules.
//
//   getValidActions(state) / legalActionsFromView(view)   a SHORT list: every kind of decision, and every build step
//   wholeActions(x)                                       everything a bot may send: take, call, give and every whole entry
//
// The short list holds only the one-card leads of all the whole entries, because a hand of thirteen has over a thousand. Any
// other legal `enter` is accepted all the same: getActionBlockReason is the judge of an action, not the list. Its first action is
// always a whole one that ends the turn, so whoever falls back on it can't loop.

import { CONSTANTS } from './rules.js';
import { isCat, breedOf, sortCards } from './cards.js';
import { entryProblem, claimOf, beats, claimText, entryText, needText, wrongCards } from './entries.js';

/** The decision in one shape, from a state (its seat to act) or a view (its own seat): `mine` is false when it is not that seat's turn. */
function read(x) {
  const isView = x.kind === 'view';
  const seat = isView ? x.seat : x.toAct;
  const mine = x.toAct !== null && x.toAct === seat && x.phase !== 'over';
  const e = x.entry;
  return {
    mine,
    phase: x.phase,
    hand: isView ? x.hand : (seat === null ? [] : x.hands[seat]),
    build: mine ? x.build : [],
    table: !e ? null : (isView ? { count: e.count, breed: e.breed, up: e.up, hidden: e.hidden } : { count: e.up.length + e.down.length, breed: e.breed, up: e.up.length, hidden: e.down.length }),
  };
}
const buildCards = (p) => p.build.map((b) => b.card);
const upOf = (p) => p.build.filter((b) => b.up).map((b) => b.card);
const downOf = (p) => p.build.filter((b) => !b.up).map((b) => b.card);
const onlyCats = (p) => !p.table && p.phase === 'play' && [...p.hand, ...buildCards(p)].every(isCat);

/**
 * An entry for this turn that holds every card of `need` and otherwise cards of `rest`, or null when there is none. It shows as
 * many dogs as it can, because if that can't beat the table nothing can (R6.4).
 */
function entryWith(p, need, rest) {
  for (let k = Math.max(1, need.length); k <= Math.min(CONSTANTS.MAX_ENTRY, need.length + rest.length); k++) {
    if (p.table && k < p.table.count) continue;
    const free = k - need.length;
    for (let b = CONSTANTS.BREEDS; b >= 1; b--) {
      const dogs = [...need.filter((c) => breedOf(c) === b), ...rest.filter((c) => breedOf(c) === b).slice(0, free)];
      if (!dogs.length) continue;
      const up = dogs.slice(0, k === 1 ? 1 : k - 1);
      if (p.table && !beats({ count: k, breed: b, up: up.length }, p.table)) continue;
      const down = need.filter((c) => !up.includes(c));
      for (const c of rest) if (up.length + down.length < k && !up.includes(c)) down.push(c);
      if (entryProblem(up, down) === null) return { up, down };
    }
  }
  return null;
}
const finished = (p, build) => entryWith(p, build, p.hand.filter((c) => !build.includes(c)));

/** True when the seat could beat the entry on the table (or lead) with the cards it holds. */
export const canEnter = (x) => { const p = read(x); return entryWith(p, [], [...p.hand, ...buildCards(p)]) !== null; };

/** May a dog in the build be turned face up (R5.4)? */
function turnUpProblem(p, card) {
  if (isCat(card)) return 'A cat is always hidden.';
  if (upOf(p).some((c) => breedOf(c) !== breedOf(card))) return 'The dogs on show must all be one breed. Hide the others first.';
  if (p.build.length > 1 && downOf(p).length < 2) return 'Hide at least one card.';
  return null;
}
const turnDownProblem = (p) => (p.build.length < 2 ? 'A card on its own is always face up.' : null);

/** Why the build may not be entered as it stands, or null (R5.6). */
function commitProblem(p) {
  const problem = entryProblem(upOf(p), downOf(p));
  if (problem) return problem;
  const claim = claimOf(upOf(p), downOf(p));
  return p.table && !beats(claim, p.table) ? `That does not beat ${claimText(p.table)}. You need ${needText(p.table)}.` : null;
}

/** Why `card` may not be picked for the build, or null (R5.7). */
function pickProblem(p, card) {
  if (!p.hand.includes(card)) return 'You do not hold that card.';
  if (onlyCats(p)) return 'A cat can’t be played without a dog. Take the top card of the rescue centre.';
  if (p.build.length >= CONSTANTS.MAX_ENTRY) return 'An entry is four cards at most.';
  if (finished(p, [...buildCards(p), card])) return null;
  if (!p.table) return 'Show at least one dog.'; // three cats picked and a fourth
  if (!entryWith(p, [], [...p.hand, ...buildCards(p)])) return `Nothing you hold can beat ${entryText(p.table)}. Take one, or call the judge.`.replace(', or call the judge', p.table.hidden ? ', or call the judge' : ' instead');
  if (p.build.length) return `With the cards you have picked, this one can’t beat ${claimText(p.table)}. You need ${needText(p.table)}.`;
  return `This card can’t help you beat ${claimText(p.table)}. You need ${needText(p.table)}.`;
}

function takeProblem(p, from) {
  if (from !== 'entry' && from !== 'centre') return 'Take a card from the entry or from the rescue centre.';
  if (!p.table) return from === 'centre' && onlyCats(p) ? null : 'You lead: play an entry.'; // R7.1, R12.1
  return from === 'entry' && !p.table.hidden ? 'This entry has no hidden card to take.' : null; // R8.4
}
function callProblem(p) {
  if (!p.table) return 'There is no entry to call the judge on.';
  return p.table.hidden ? null : 'This entry has no hidden card for the judge to turn over.'; // R9.1
}

/** Why an action is refused, as a sentence; null when it is legal. Never throws. */
export function getActionBlockReason(x, action) {
  const p = read(x);
  if (x.phase === 'over') return 'The game is over.';
  if (!p.mine) return 'It is not your turn.';
  if (!action || typeof action !== 'object') return 'That is not something you can do.';
  if (p.phase === 'give') {
    if (action.type !== 'give') return 'Choose a card to give.';
    return p.hand.includes(action.card) ? null : 'You do not hold that card.';
  }
  const held = [...p.hand, ...buildCards(p)];
  const picked = () => p.build.find((b) => b.card === action.card);
  switch (action.type) {
    case 'enter': {
      if (onlyCats(p)) return 'A cat can’t be played without a dog. Take the top card of the rescue centre.';
      const problem = entryProblem(action.up, action.down);
      if (problem) return problem;
      if (![...action.up, ...action.down].every((c) => held.includes(c))) return 'You do not hold those cards.';
      return p.table && !beats(claimOf(action.up, action.down), p.table) ? `That does not beat ${claimText(p.table)}. You need ${needText(p.table)}.` : null;
    }
    case 'play': return pickProblem(p, action.card);
    case 'turn': {
      const b = picked();
      return !b ? 'You have not picked that card.' : b.up ? turnDownProblem(p) : turnUpProblem(p, action.card);
    }
    case 'putBack':
      if (!p.build.length) return 'You have not picked a card.';
      return action.card === undefined || picked() ? null : 'You have not picked that card.';
    case 'commit': return commitProblem(p);
    case 'take': return takeProblem(p, action.from);
    case 'call': return callProblem(p);
    case 'give': return 'You have no card to give now.';
    default: return 'That is not something you can do.';
  }
}

/** Why `card` can't be clicked now by `seat` (picked for an entry, or given away), or null. */
export function getPlayBlockReason(state, seat, card) {
  if (state.phase === 'over') return 'The game is over.';
  if (seat !== state.toAct) return 'It is not your turn.';
  return getActionBlockReason(state, state.phase === 'give' ? { type: 'give', card } : { type: 'play', card });
}

/** The short list (see the header), whole actions first. [] when it is not the seat's turn. */
export function actionsOf(x) {
  const p = read(x);
  if (!p.mine) return [];
  if (p.phase === 'give') return p.hand.map((card) => ({ type: 'give', card }));
  if (onlyCats(p)) return [{ type: 'take', from: 'centre' }];
  const list = [];
  if (p.table) {
    list.push({ type: 'take', from: 'centre' });
    if (p.table.hidden) list.push({ type: 'take', from: 'entry' }, { type: 'call' });
  } else {
    let last = 0;
    for (const c of sortCards([...p.hand, ...buildCards(p)])) if (breedOf(c) > last) { last = breedOf(c); list.push({ type: 'enter', up: [c], down: [] }); }
  }
  const all = [...p.build.length ? [{ type: 'commit' }] : [], ...p.build.map((b) => ({ type: 'turn', card: b.card })), ...p.build.map((b) => ({ type: 'putBack', card: b.card })),
    ...(p.build.length ? [{ type: 'putBack' }] : []), ...p.hand.map((card) => ({ type: 'play', card }))];
  return [...list, ...all.filter((a) => getActionBlockReason(x, a) === null)];
}
export const getValidActions = (state) => actionsOf(state);
export const legalActionsFromView = (view) => actionsOf(view);

/**
 * Every legal whole entry, once each: dogs of a breed are alike and so are cats, so entries that differ only in which poodle
 * or which costume they use are listed once. Entries differ when the cards face up or the cards hidden differ.
 */
export function wholeEntries(x) {
  const p = read(x);
  if (!p.mine || p.phase !== 'play' || onlyCats(p)) return [];
  const piles = Array.from({ length: CONSTANTS.BREEDS + 1 }, () => []); // 0 holds the cats
  for (const c of sortCards([...p.hand, ...buildCards(p)])) piles[breedOf(c)].push(c);
  const out = [];
  for (let b = 1; b <= CONSTANTS.BREEDS; b++) {
    for (let u = 1; u <= Math.min(piles[b].length, CONSTANTS.MAX_ENTRY - 1); u++) {
      const up = piles[b].slice(0, u);
      const down = [];
      const fill = (kind, left) => { // hides `left` more cards of kind `kind` or later
        if (!left) { out.push({ type: 'enter', up, down: [...down] }); return; }
        if (kind > CONSTANTS.BREEDS) return;
        const from = kind === b ? u : 0;
        for (let k = Math.min(left, piles[kind].length - from); k >= 0; k--) {
          down.push(...piles[kind].slice(from, from + k));
          fill(kind + 1, left - k);
          down.length -= k;
        }
      };
      for (let h = u === 1 ? 0 : 1; h <= CONSTANTS.MAX_ENTRY - u; h++) {
        if (!p.table || beats({ count: u + h, breed: b, up: u }, p.table)) fill(0, h);
      }
    }
  }
  return out;
}

/** Everything a bot may choose from: it never builds (R5.10). */
export function wholeActions(x) {
  const p = read(x);
  if (!p.mine) return [];
  if (p.phase === 'give') return actionsOf(x);
  return [...actionsOf(x).filter((a) => a.type === 'take' || a.type === 'call'), ...wholeEntries(x)];
}

/**
 * The build as its owner sees it, for the build area:
 *   up, down   the cards; claim { count, breed, up } or null while no dog is on show
 *   ready      it may be entered now; problem says why not, in words
 *   lie        the claim would be a lie; wrong lists the hidden cards that make it one
 */
export function buildStatus(x) {
  const p = read(x);
  const up = upOf(p);
  const down = downOf(p);
  const claim = up.length && up.every((c) => breedOf(c) === breedOf(up[0])) ? claimOf(up, down) : null;
  const problem = commitProblem(p);
  const wrong = claim ? wrongCards(claim.breed, down) : [];
  return { up, down, claim, ready: p.mine && p.phase === 'play' && problem === null, problem, lie: wrong.length > 0, wrong };
}

/**
 * The next step from this build to a legal entry (play, turn or commit), null when there is none. Following it always ends:
 * it only adds the cards of one entry, then turns them. For scripted players; the page may use it as a hint.
 */
export function nextBuildStep(x) {
  const p = read(x);
  if (!p.mine || p.phase !== 'play' || onlyCats(p)) return null;
  if (p.build.length && commitProblem(p) === null) return { type: 'commit' };
  const goal = finished(p, buildCards(p));
  if (!goal) return null;
  const missing = [...goal.up, ...goal.down].find((c) => !buildCards(p).includes(c));
  if (missing) return { type: 'play', card: missing };
  const turn = p.build.find((b) => b.up && goal.down.includes(b.card)) || p.build.find((b) => !b.up && goal.up.includes(b.card));
  return turn ? { type: 'turn', card: turn.card } : null;
}


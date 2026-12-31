// actions.js - applyAction: turns, calls, the end of a round and of a show.
//
// applyAction(state, action) changes `state` and RETURNS the events (report.js says what an event may hold). It throws, before
// changing anything, when getActionBlockReason refuses the action. Two decisions have only one possible answer and are taken at
// once (their event carries auto: true): a leader with only cats takes the top card of the rescue centre (R12.1), and the winner
// of a call with one card gives it (R10.3). Both are plain for all to see, so doing them at once tells nobody anything. A seat in
// state.manualSeats makes them itself. The end of a show and the next deal happen inside the same call (the kit's modal mode).
//
// THE BUILD CAN'T HANG A GAME: play, turn and putBack end no turn and can be repeated for ever, so the engine never takes one
// by itself and bots never send one.

import { breedOf, isCat, cardFace, sortCards, sortFaces } from './cards.js';
import { claimOf, beatWay, wrongCards } from './entries.js';
import { getActionBlockReason } from './legality.js';
import { handPoints, gameResult } from './scoring.js';
import { dealShow } from './state.js';
import { report, noteCards } from './report.js';
import { rngInt, rngPick, shuffle } from './rng.js';

/**
 * Applies one action by state.toAct, then any decision with one possible answer.
 * @param {{ silent?: boolean, trusted?: boolean }} [opts]
 *   silent    no events, history or notes (search and simulation)
 *   trusted   skip the legality check: only for an action that came from wholeActions(state) for this very state
 * @returns {object[]} events; the last is always 'next-turn' ([] when silent)
 */
export function applyAction(state, action, opts = {}) {
  if (!opts.trusted) {
    const reason = getActionBlockReason(state, action);
    if (reason !== null) throw new Error(reason);
  }
  const events = opts.silent ? null : [];
  state.secrets = [];
  doAction(state, action, events, false);
  while (state.toAct !== null && !state.build.length && !state.manualSeats.includes(state.toAct)) {
    const hand = state.hands[state.toAct];
    if (state.phase === 'give' && hand.length === 1) doAction(state, { type: 'give', card: hand[0] }, events, true);
    else if (state.phase === 'play' && !state.entry && hand.every(isCat)) doAction(state, { type: 'take', from: 'centre' }, events, true);
    else break;
  }
  if (!events) return [];
  events.push(report.turn(state));
  return events;
}

function doAction(state, action, events, auto) {
  switch (action.type) {
    case 'play': case 'turn': case 'putBack': buildStep(state, action); if (events) events.push({ type: 'build-changed', seat: state.toAct }); return;
    case 'commit': enter(state, state.build.filter((b) => b.up).map((b) => b.card), state.build.filter((b) => !b.up).map((b) => b.card), events); return;
    case 'enter': enter(state, action.up, action.down, events); return;
    case 'take': take(state, action.from, events, auto); return;
    case 'call': call(state, events); return;
    case 'give': give(state, action.card, events, auto); return;
    default: throw new Error(`Unknown action ${JSON.stringify(action)}`);
  }
}

// ---------- the build (R5) ----------

function buildStep(state, action) {
  const seat = state.toAct;
  if (action.type === 'play') {
    const { card } = action;
    const others = state.build;
    const fits = !isCat(card) && others.every((b) => !b.up || breedOf(b.card) === breedOf(card));
    const up = fits && (!others.length || others.some((b) => !b.up)); // R5.3
    state.hands[seat] = state.hands[seat].filter((c) => c !== card);
    state.build = [...others, { card, up }];
  } else if (action.type === 'turn') {
    state.build = state.build.map((b) => (b.card === action.card ? { card: b.card, up: !b.up } : b));
  } else {
    const back = state.build.map((b) => b.card).filter((c) => action.card === undefined || c === action.card);
    state.hands[seat] = sortCards([...state.hands[seat], ...back]);
    state.build = state.build.filter((b) => !back.includes(b.card));
    if (state.build.length === 1 && !isCat(state.build[0].card)) state.build = [{ card: state.build[0].card, up: true }]; // R5.5
  }
}

/** Puts the build back into the hand of the seat to act (R5.8). */
function gatherBuild(state) {
  if (!state.build.length) return;
  const seat = state.toAct;
  state.hands[seat] = sortCards([...state.hands[seat], ...state.build.map((b) => b.card)]);
  state.build = [];
}

// ---------- shared steps ----------

function count(state, seat, patch) {
  const next = { ...state.stats[seat] };
  for (const k of Object.keys(patch)) next[k] += patch[k];
  state.stats[seat] = next;
}
const receive = (state, seat, cards) => { state.hands[seat] = sortCards([...state.hands[seat], ...cards]); };

/** Moves the entry on the table to the discard pile, unseen (R7.4). Returns { seat, cards } for its owner's note. */
function discardEntry(state) {
  const e = state.entry;
  state.discard.push(...e.up, ...e.down);
  state.entry = null;
  return { seat: e.seat, cards: e.down };
}
const noteDiscarded = (state, ev, old) => report.secret(state, ev, old.seat, old.cards.length ? { type: 'discarded', ...noteCards(old.cards) } : null);

/** The turn passes clockwise to the next player who is in; when it comes to the entry's owner the round ends (R7.5). */
function passTurn(state, from, events) {
  for (let k = 1; k <= state.n; k++) {
    const s = (from + k) % state.n;
    if (state.entry && s === state.entry.seat) { endUncalled(state, events); return; }
    if (!state.out[s]) {
      state.toAct = s;
      if (!state.entry) state.leader = s; // R12.1
      return;
    }
  }
  // Nobody is in and nobody could lead (R12.3): a new round, led by the player after the last to take.
  endRound(state, { how: 'no-entry', leader: (from + 1) % state.n }, events);
}

/**
 * Ends the round. `leader` leads the next one; null when the show ends with it.
 * `how`: 'judge' (a call), 'all-out' (it came back to the owner), 'no-entry' (everybody held only cats), 'beaten' (somebody's
 * last entry was beaten, which ends the show).
 */
function endRound(state, { how, leader }, events, extra = {}) {
  state.rounds = [...state.rounds, { n: state.trickNo, how, leader: state.trick ? state.trick.leader : null, entries: state.trick ? state.trick.plays.length : 0 }];
  state.trickNo++;
  state.measures.tricks++;
  state.giving = null;
  if (leader !== null) {
    Object.assign(state, { trick: null, phase: 'play', leader, toAct: leader, out: state.out.map(() => false) }); // R11.3
  }
  return report(state, events, 'round-ended', { trickNo: state.trickNo - 1, how, leader, ...extra });
}

/** The round comes back to the owner with nobody having called: the entry is safe (R11.2). */
function endUncalled(state, events) {
  const owner = state.entry.seat;
  const done = state.hands[owner].length === 0; // R13.2c
  const old = discardEntry(state);
  const ev = endRound(state, { how: 'all-out', leader: done ? null : owner }, events, { owner });
  noteDiscarded(state, ev, old);
  if (done) endShow(state, owner, 'round', events);
}

// ---------- the three choices ----------

function enter(state, upIds, downIds, events) {
  const seat = state.toAct;
  gatherBuild(state);
  const up = sortCards(upIds);
  const down = sortCards(downIds); // no order means anything (R4.9)
  const claim = claimOf(up, down);
  const old = state.entry;
  const way = old ? beatWay(claim, claimOf(old.up, old.down)) : null;
  state.hands[seat] = state.hands[seat].filter((c) => !up.includes(c) && !down.includes(c));
  const gone = old ? discardEntry(state) : null;
  state.entry = { seat, breed: claim.breed, up, down };
  if (!state.trick) state.trick = { n: state.trickNo + 1, leader: seat, plays: [] };
  state.trick = { ...state.trick, plays: [...state.trick.plays, seat] };
  const wrong = wrongCards(claim.breed, down);
  state.measures.turns++;
  count(state, seat, { turns: 1, entries: 1, [old ? 'beats' : 'leads']: 1, lies: wrong.length ? 1 : 0, catsIn: down.filter(isCat).length });
  const ev = report(state, events, 'entry-made', {
    seat, breed: claim.breed, count: claim.count, up: claim.up, hidden: down.length, lead: !old, way,
    beaten: old ? { seat: old.seat, breed: old.breed, count: old.up.length + old.down.length, up: old.up.length, hidden: old.down.length } : null,
    left: state.hands[seat].length,
  });
  report.secret(state, ev, seat, down.length ? { type: 'hid', ...noteCards(down) } : null);
  if (gone) noteDiscarded(state, ev, gone);
  if (gone && state.hands[gone.seat].length === 0) { // R13.2a: the beaten player is finished
    endRound(state, { how: 'beaten', leader: null }, events, { owner: gone.seat });
    endShow(state, gone.seat, 'beaten', events);
    return;
  }
  passTurn(state, seat, events);
}

function take(state, from, events, auto) {
  const seat = state.toAct;
  gatherBuild(state);
  const onlyCats = !state.entry;
  let card = null;
  let owner = null;
  if (from === 'entry') {
    const e = state.entry;
    owner = e.seat;
    card = e.down[rngInt(state.rng, e.down.length)]; // R8.3
    state.entry = { ...e, down: e.down.filter((c) => c !== card) };
  } else {
    if (!state.centre.length && state.discard.length) { // R12.5
      state.centre = shuffle(state.rng, state.discard);
      state.discard = [];
      report(state, events, 'pile-shuffled', { count: state.centre.length });
    }
    card = state.centre.length ? state.centre.pop() : null;
  }
  if (card) receive(state, seat, [card]);
  const out = from === 'centre' || state.params.takeOut; // R8.2, RV3
  if (out) state.out[seat] = true;
  state.measures.turns++;
  count(state, seat, { turns: 1, [onlyCats ? 'forcedTakes' : from === 'entry' ? 'takesEntry' : 'takesCentre']: 1, takesWrong: from === 'entry' && breedOf(card) !== state.entry.breed ? 1 : 0, catsTaken: card && isCat(card) ? 1 : 0 });
  const ev = report(state, events, 'card-taken', { seat, from, owner, got: card !== null, out, onlyCats, auto });
  if (card) report.secret(state, ev, seat, { type: 'took', from, owner, ...noteCards([card]) });
  if (owner !== null) report.secret(state, ev, owner, { type: 'lost', to: seat, ...noteCards([card]) }); // R8.7
  passTurn(state, seat, events);
}

function call(state, events) {
  const seat = state.toAct;
  gatherBuild(state);
  const e = state.entry;
  const claim = claimOf(e.up, e.down);
  const wrong = wrongCards(e.breed, e.down);
  const lie = wrong.length > 0;
  const about = { seat, owner: e.seat, breed: e.breed, count: claim.count, up: claim.up };
  state.measures.turns++;
  count(state, seat, { turns: 1, calls: 1, callsRight: lie ? 1 : 0 });
  if (lie) count(state, e.seat, { caught: 1 });
  report(state, events, 'judge-called', { ...about, hidden: e.down.length });
  // In a random order, so that a cat is not always the last to be seen
  shuffle(state.rng, e.down).forEach((c, i) => report(state, events, 'card-revealed', { seat, owner: e.seat, breed: e.breed, i, of: e.down.length, face: cardFace(c), right: breedOf(c) === e.breed }));
  report(state, events, 'verdict', { ...about, lie, wrong: sortFaces(wrong.map(cardFace)), winner: lie ? seat : e.seat, loser: lie ? e.seat : seat });
  const winner = lie ? seat : e.seat;
  const loser = lie ? e.seat : seat;
  const cards = [...e.up, ...e.down];
  receive(state, loser, cards); // R9.3, R9.4
  state.entry = null;
  const ev = report(state, events, 'entry-collected', { seat: loser, owner: e.seat, faces: sortFaces(cards.map(cardFace)) });
  report.secret(state, ev, loser);
  state.giving = { seat: winner, to: loser, because: lie ? 'lie' : 'truth' };
  if (!state.hands[winner].length) { // R10.6: only an owner can have none
    report(state, events, 'no-gift', { seat: winner, to: loser });
    afterGift(state, events);
    return;
  }
  state.phase = 'give';
  state.toAct = winner;
}

function give(state, card, events, auto) {
  const { seat, to } = state.giving;
  state.hands[seat] = state.hands[seat].filter((c) => c !== card);
  receive(state, to, [card]);
  count(state, seat, { gifts: 1, catsGiven: isCat(card) ? 1 : 0 });
  const ev = report(state, events, 'card-given', { seat, to, left: state.hands[seat].length, auto });
  report.secret(state, ev, seat, { type: 'gave', to, ...noteCards([card]) });
  report.secret(state, ev, to, { type: 'got', from: seat, ...noteCards([card]) });
  afterGift(state, events);
}

/** After a call is settled: the winner leads, or has no cards and is finished (R9.6, R13). */
function afterGift(state, events) {
  const { seat, because } = state.giving;
  const done = state.hands[seat].length === 0;
  endRound(state, { how: 'judge', leader: done ? null : seat }, events);
  if (done) endShow(state, seat, because === 'truth' ? 'truth' : 'gave', events);
}

// ---------- the end of a show ----------

/** `how` the seat finished: 'beaten' (its last entry was), 'truth' (a call on it was wrong), 'round' (nobody called), 'gave' (its last card, after a right call). */
function endShow(state, finished, how, events) {
  const points = state.hands.map((h) => handPoints(h, state.params)); // R14.1
  const scores = points.map((x) => x.points);
  state.totals = state.totals.map((t, s) => t + scores[s]);
  state.showsFinished[finished]++;
  state.measures.shows++;
  const over = Math.max(...state.totals) >= state.params.target; // R14.4
  const most = Math.max(...scores);
  const level = scores.map((x, s) => (x === most ? s : -1)).filter((s) => s >= 0);
  const next = over ? null : (level.length > 1 ? rngPick(state.rng, level) : level[0]); // R3.2, R3.3
  const record = {
    handNo: state.handNo, finished, how, scores, dogs: points.map((x) => x.dogs), cats: points.map((x) => x.cats), totals: [...state.totals],
    hands: state.hands.map((h) => h.map(cardFace)), // R14.3
    tricks: state.rounds, turns: state.stats.reduce((a, x) => a + x.turns, 0), nextLeader: next, tied: !over && level.length > 1,
  };
  state.handLog.push({ ...record, stats: state.stats });
  report(state, events, 'show-ended', { ...record, over });
  if (over) { // the last show's cards stay where they are (R14.6)
    state.phase = 'over';
    state.toAct = null;
    state.result = gameResult(state);
    if (events) events.push({ type: 'game-over', ...JSON.parse(JSON.stringify(state.result)) });
    return;
  }
  state.handNo++;
  dealShow(state, next, level.length > 1 ? 'tie' : 'most', events);
}

// state.js - startGame, dealing a show, and cloneState.
//
// The state is plain JSON. Seats are 0 to n-1 clockwise. Who is human or a bot is the page's business and is not in the state.
// The kit calls a deal a "hand" and a round a "trick", so here handNo counts SHOWS and trickNo counts ROUNDS.
//
// THE RULE THAT KEEPS cloneState CHEAP: applyAction changes the state's own fields and the arrays directly in it; anything deeper
// (a hand, the entry, a list of notes, an event) is REPLACED, never changed in place, so copies may share it.
//
//   kind 'game', schema, seed, n, rules, params, rulesCode, rng, deals, manualSeats
//   handNo, trickNo      the show in play; rounds finished in it
//   phase                'play' | 'give' (the winner of a call chooses a card) | 'over'
//   toAct, leader        the seat to act (null when over); who leads or led this round
//   hands                cards in hand by seat, WITHOUT the build
//   build                what the seat to act has picked: [{ card, up }], in the order picked
//   entry                { seat, breed, up: [ids], down: [ids] } or null
//   giving               { seat, to, because: 'lie' | 'truth' } in the give phase, else null
//   out                  by seat: out for the round
//   centre, discard      the rescue centre (its top card is the LAST) and the discard pile
//   trick                { n, leader, plays: [seat ...] }: who has played an entry this round; null before the first
//   totals, showsFinished, handLog (one record a finished show: actions.js), stats (this show, by seat), measures, result
//   rounds               this show's finished rounds: { n, how, leader (null when nobody could lead), entries }
//   history              this show's public events, for viewFor
//   notes                by seat: what that seat alone learned this show, for viewFor
//   seq                  the number of the last event; every event but a build step has one
//   secrets              what the last action's events meant for one seat only: privateOf() reads it

import { resolveVariants, rulesCode, deriveParams } from './rules.js';
import { makeRng, shuffle, rngInt } from './rng.js';
import { fullDeck, sortCards, isCat, isCard } from './cards.js';
import { report } from './report.js';

const filled = (n, f) => Array.from({ length: n }, f);

/** What a seat did this show, for the statistics. Some of it is secret (lies), so no view holds it. */
export const emptyStats = () => ({
  turns: 0, // decisions taken, giving a card left out
  entries: 0, leads: 0, beats: 0,
  lies: 0, // entries that were lies when played
  caught: 0, // of those, found out by the judge
  catsIn: 0, // cats hidden in entries
  takesEntry: 0, takesCentre: 0, forcedTakes: 0, // forced: only cats and due to lead
  takesWrong: 0, // cards taken from an entry that were not the breed it claimed
  catsTaken: 0, // cats picked up by taking
  calls: 0, callsRight: 0, // right: it was a lie
  gifts: 0, catsGiven: 0,
});

/** Checks a fixed deal: { hands, centre?, leader? }. Cards placed nowhere are shuffled into the rescue centre. */
function checkDeal(deal, state) {
  if (!Array.isArray(deal.hands) || deal.hands.length !== state.n) throw new Error(`A fixed deal needs ${state.n} hands`);
  const all = [...deal.hands.flat(), ...(deal.centre || [])];
  if (!all.every(isCard) || new Set(all).size !== all.length) throw new Error('A fixed deal holds a wrong card, or a card twice');
}

/** Deals show `state.handNo`, led by `leader` (R2). `why` it leads: 'random', 'most' or 'tie'. */
export function dealShow(state, leader, why, events) {
  const { n, params, rng } = state;
  // the same shuffles in the same order every time, so a fixed deal never moves the shows after it
  const deck = fullDeck(params.cats);
  const cats = shuffle(rng, deck.filter(isCat)); // R2.3
  const dogs = shuffle(rng, deck.filter((c) => !isCat(c)));
  let hands = filled(n, () => [cats.pop(), ...dogs.splice(0, params.dogsEach)]);
  let centre = shuffle(rng, [...cats, ...dogs]);
  const fixed = state.deals && state.deals[state.handNo];
  if (fixed) {
    checkDeal(fixed, state);
    const used = new Set([...fixed.hands.flat(), ...(fixed.centre || [])]);
    hands = fixed.hands;
    centre = [...shuffle(rng, deck.filter((c) => !used.has(c))), ...(fixed.centre || [])]; // the given cards come up first, the last of them first
    if (Number.isInteger(fixed.leader)) leader = fixed.leader;
  }
  Object.assign(state, {
    hands: hands.map(sortCards), centre, discard: [], build: [], entry: null, giving: null, trick: null, trickNo: 0,
    out: filled(n, () => false), stats: filled(n, emptyStats), history: [], rounds: [], notes: filled(n, () => []), phase: 'play', leader, toAct: leader,
  });
  const ev = report(state, events, 'show-started', { leader, why });
  if (ev) for (let s = 0; s < n; s++) report.secret(state, ev, s);
}

/**
 * A new game, dealt and ready for the first decision, plus the events of the start.
 * @param {object} opts
 * @param {number|string} opts.seed
 * @param {number} opts.players           2 to 5
 * @param {object} [opts.rules]           Playtest switches (rules.js VARIANTS)
 * @param {number|null} [opts.firstDealer]  who leads the first show; drawn from the seed when left out (R3.1)
 * @param {({hands: string[][], centre?: string[], leader?: number}|null)[]} [opts.deals]  fixed deals by show (tests)
 * @param {number[]} [opts.manualSeats]   seats whose only possible decision is left for them to make
 * @returns {{ state: object, events: object[] }}
 */
export function startGame(opts = {}) {
  const { seed, players: n, deals = null } = opts;
  if (seed === undefined || seed === null) throw new Error('startGame needs a seed');
  const rules = resolveVariants(opts.rules);
  const params = deriveParams(rules, n);
  const manualSeats = Array.isArray(opts.manualSeats) ? [...new Set(opts.manualSeats)].sort((a, b) => a - b) : [];
  if (manualSeats.some((s) => !Number.isInteger(s) || s < 0 || s >= n)) throw new Error(`manualSeats must be seats 0..${n - 1}`);
  const state = {
    kind: 'game', schema: 1, seed: String(seed), n, rules, params, rulesCode: rulesCode(rules), rng: makeRng(seed),
    deals: deals ? JSON.parse(JSON.stringify(deals)) : null, manualSeats,
    handNo: 0, trickNo: 0, phase: 'play', toAct: null, leader: null, hands: [], build: [], entry: null, giving: null, out: [], centre: [], discard: [], trick: null,
    totals: filled(n, () => 0), showsFinished: filled(n, () => 0), handLog: [], stats: [], measures: { shows: 0, tricks: 0, turns: 0 }, result: null,
    history: [], rounds: [], notes: [], seq: 0, secrets: [],
  };
  const drawn = rngInt(state.rng, n);
  const leader = Number.isInteger(opts.firstDealer) ? ((opts.firstDealer % n) + n) % n : drawn;
  const events = [{ type: 'game-started', players: n, rules: { ...rules }, rulesCode: state.rulesCode }];
  dealShow(state, leader, 'random', events);
  events.push(report.turn(state));
  return { state, events };
}

/** A copy applyAction can change without touching the original (see the header). */
export function cloneState(s) {
  return {
    ...s,
    rng: { s: s.rng.s },
    manualSeats: s.manualSeats.slice(), hands: s.hands.slice(), out: s.out.slice(), centre: s.centre.slice(), discard: s.discard.slice(), build: s.build.slice(),
    totals: s.totals.slice(), showsFinished: s.showsFinished.slice(), handLog: s.handLog.slice(), stats: s.stats.slice(), measures: { ...s.measures },
    history: s.history.slice(), rounds: s.rounds, notes: s.notes.slice(), secrets: s.secrets.slice(),
  };
}

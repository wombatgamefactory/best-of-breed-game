// rules.mjs - the rules of the game, one numbered rule at a time, on hand-built positions; then the rule book's own examples, card by
// card. Every check carries the number of the rule it proves, and the last check fails if a rule has none.
// Cards are written short: P = a poodle, P2 = another, K = a cat (lib.mjs id()).
// Run: node tests/rules.mjs

import {
  startGame, applyAction, viewFor, getValidActions, legalActionsFromView, getActionBlockReason, getPlayBlockReason, wholeEntries, wholeActions, buildStatus, nextBuildStep, canEnter,
  entryProblem, beats, beatWay, claimOf, claimText, needText, wrongCards, fullDeck, cardInfo, cardFace, breedOf, isCat, BREED_NAMES, resolveVariants, rulesCode, deriveParams, VARIANTS, DEFAULT_RULES,
  describeEvent, noteText, recall, determinise, makeRng, rngPick, cloneState,
} from '../src/engine/index.js';
import { suite, same, throws, id, ids, enter, TAKE, CENTRE, CALL, give, position, conservation } from './lib.mjs';

const { check, done } = suite('rules');
const proved = new Set();
/** One check for one or more rules: rule('R4.1 R4.2', 'words', condition). */
const rule = (numbers, text, ok, detail = '') => { for (const r of numbers.split(' ')) proved.add(r); check(`${numbers}: ${text}`, ok, detail); };

/** One part of the file: if a broken rule makes it throw, that is a failure here and the rest still runs. */
const part = (fn) => { try { fn(); } catch (e) { check(`after ${[...proved].pop() || 'the start'}`, false, e.message); } };
const sorted = (list) => [...list].sort();
const holds = (g, seat, text) => same(sorted(g.hands[seat]), sorted(ids(text)));
const only = (evs, type) => evs.filter((e) => e.type === type);
const ev = (evs, type) => only(evs, type)[0];
const can = (g, a) => getActionBlockReason(g, a) === null;
const act = (g, ...actions) => { let evs = []; for (const a of actions) evs = applyAction(g, a); return evs; };
const build = (hand, picks, extra = {}) => { const g = position({ hands: [hand, 'W W2'], ...extra }); for (const p of picks.split(' ')) applyAction(g, { type: 'play', card: id(p) }); return g; };
const shown = (g) => g.build.map((b) => (b.up ? '+' : '-')).join('');

// ---------- R1 the cards ----------
part(() => {
  const deck = fullDeck();
  rule('R1.1', '48 cards, 40 dogs (five of each of eight breeds) and 8 cats', deck.length === 48 && deck.filter(isCat).length === 8 && [1, 2, 3, 4, 5, 6, 7, 8].every((b) => deck.filter((c) => breedOf(c) === b).length === 5));
  rule('R1.2', 'the breeds in order, a bigger number is a bigger breed', same(BREED_NAMES.slice(1), ['Chihuahua', 'Westie', 'Shiba Inu', 'Blue heeler', 'Poodle', 'Dalmatian', 'Old English sheepdog', 'Great Dane']) && beats({ count: 1, breed: 8, up: 1 }, { count: 1, breed: 7, up: 1 }));
  rule('R1.3', 'a cat is never any breed, whatever it wears', deck.filter(isCat).every((c) => breedOf(c) === 0) && wrongCards(5, ids('c-5')).length === 1);
  rule('R1.4', 'every card has its own id', new Set(deck).size === 48 && deck.every((c) => /^(d-[1-8]-[a-e]|c-[1-8])$/.test(c)));
  rule('R1.5', '2 to 5 players, and the turn goes to the next seat', throws(() => startGame({ seed: 1, players: 1 })) && throws(() => startGame({ seed: 1, players: 6 })) && (() => { const g = position({ hands: ['P', 'W', 'S', 'B'].map((x) => `${x} ${x}2`), toAct: 3 }); act(g, enter('B')); return g.toAct === 0; })());
  const g = position({ hands: ['P', 'W W2', 'S S2'] });
  act(g, enter('P'), CENTRE, CENTRE);
  rule('R1.6', 'the first to get every card in ends the show, and scores nothing', g.handNo === 1 && g.handLog[0].finished === 0 && g.handLog[0].scores[0] === 0);
});

// ---------- R2, R3 the deal and the lead ----------
part(() => {
  const table = { 2: [12, 22], 3: [10, 15], 4: [8, 12], 5: [7, 8] };
  let ok = true; let clean = true; let costumes = new Set();
  for (const n of [2, 3, 4, 5]) {
    for (let k = 0; k < 30; k++) {
      const g = startGame({ seed: `deal-${k}`, players: n }).state;
      ok &&= g.hands.every((h) => h.filter(isCat).length === 1 && h.length === table[n][0] + 1) && g.centre.length === table[n][1] && g.centre.filter(isCat).length === 8 - n && conservation(g).ok;
      clean &&= !g.discard.length && !g.entry && !g.build.length && g.out.every((x) => !x);
      costumes.add(g.hands[0].find(isCat));
    }
  }
  rule('R2.1', 'one cat and the right dogs each, the rest is the rescue centre, at every player count', ok);
  rule('R2.2', 'a show starts with nothing discarded or entered, everybody in', clean);
  rule('R2.3', 'whose cat wears what is random', costumes.size === 8, `${costumes.size}`);
  const text = (s) => JSON.stringify(startGame({ seed: s, players: 4 }));
  rule('R2.4', 'the same seed deals the same game', text(9) === text(9) && text(9) !== text(10));
  const first = new Set(Array.from({ length: 40 }, (_, k) => startGame({ seed: k, players: 5 }).state.leader));
  rule('R3.1', 'the first leader is drawn at random', first.size === 5);

  const end = (hands, seed = 1, rules = {}) => { const g = position({ hands, toAct: 0, seed, rules }); act(g, enter(hands[0]), ...hands.slice(1).map(() => CENTRE)); return g; };
  // the others take a card from the rescue centre each, and lose a point or three to it: fix that card
  const known = (hands, centre, totals, seed) => { const g = position({ hands, centre, totals, seed }); const evs = act(g, enter(hands[0]), ...hands.slice(1).map(() => CENTRE)); return { g, evs }; };
  const { g, evs } = known(['P', 'W W2 W3', 'S'], 'B B2', [0, 1, 9]);
  rule('R3.2', 'the most points in the last show leads, not the highest total', same(g.handLog[0].scores, [0, 4, 2]) && g.leader === 1 && g.toAct === 1 && ev(evs, 'show-started').why === 'most');
  const ties = new Set(Array.from({ length: 30 }, (_, k) => known(['P', 'W W2', 'S S2', 'D'], 'B B2 B3', null, k).g.leader));
  rule('R3.3', 'players level on the most are drawn between', same([...ties].sort(), [1, 2]), `${[...ties]}`);
  check('end(): a helper game ends its show', end(['P', 'W', 'S']).handNo === 1);
  const g4 = position({ hands: ['P P2 K', 'W W2', 'S S2'] });
  act(g4, enter('P', 'K'), CALL, give('W'));
  const lie = g4.leader;
  const g5 = position({ hands: ['P P2 K W3', 'W W2', 'S S2'] });
  act(g5, enter('P', 'P2'), CALL, give('K'));
  const g6 = position({ hands: ['P P2 K', 'W W2', 'S S2'] });
  act(g6, enter('P'), CENTRE, CENTRE);
  rule('R3.4', 'the caller leads after a lie, the owner after the truth and after everyone is out', lie === 1 && g5.leader === 0 && g5.toAct === 0 && g5.trickNo === 1 && g6.leader === 0 && g6.toAct === 0);
});

// ---------- R4 entries ----------
part(() => {
  const E = [
    ['E1', 'P', '', true], ['E2', '', 'P', false], ['E3', 'K', '', false], ['E4', '', 'K', false], ['E5', 'P', 'P2', true], ['E6', 'P', 'K', true], ['E7', 'P P2', '', false], ['E8', '', 'P P2', false],
    ['E9', 'P G', 'P2', false], ['E10', 'P K', 'P2', false], ['E11', 'P', 'K K2 K3', true], ['E12', 'P P2 P3', 'G', true], ['E13', 'P P2 P3 P4', '', false], ['E14', 'P P2 P3', 'P4 P5', false], ['E15', '', 'K K2', false],
  ];
  const wrong = E.filter(([, up, down, legal]) => (entryProblem(ids(up), ids(down)) === null) !== legal).map((x) => x[0]);
  rule('R4.10', 'the table of fifteen legal and illegal entries', !wrong.length, wrong.join(' '));
  const legal = (up, down = '') => entryProblem(ids(up), ids(down)) === null;
  rule('R4.1', 'one to four cards', !legal('') && legal('P', 'P2 P3 P4') && !legal('P', 'P2 P3 P4 P5'));
  rule('R4.2', 'one card is face up', legal('P') && !legal('', 'P'));
  rule('R4.3', 'two or more: at least one up and one hidden', legal('P', 'P2') && !legal('P P2') && !legal('', 'P P2') && legal('P P2 P3', 'P4'));
  rule('R4.4', 'the cards on show are one breed, and that is the claim', !legal('P G', 'P2') && same(claimOf(ids('P P2'), ids('K')), { count: 3, breed: 5, up: 2 }) && claimText({ count: 3, breed: 5 }) === 'three poodles');
  rule('R4.5', 'a cat is always hidden, so never alone', !legal('K') && !legal('', 'K') && !legal('P K', 'P2') && legal('P', 'K'));
  rule('R4.6', 'hidden cards can be anything', legal('P', 'P2 G K'));
  rule('R4.7', 'a lie is any hidden card, still there, of another breed or a cat', wrongCards(5, ids('P2')).length === 0 && wrongCards(5, ids('P2 G K')).length === 2);
  const g = position({ hands: ['P P2 K', 'W W2'] });
  rule('R4.8', 'the engine, the list and the bots’ list agree on every entry', (() => {
    for (const a of wholeEntries(g)) if (entryProblem(a.up, a.down) !== null || !can(g, a)) return false;
    return wholeEntries(g).length === 5 && !can(g, enter('K')) && !can(g, enter('P P2')); // P; P[P] P[K] P[PK]; PP[K]
  })(), `${JSON.stringify(wholeEntries(g))}`);
  const a = position({ hands: ['P P2 K G', 'W W2'] });
  const b = position({ hands: ['P P2 K G', 'W W2'] });
  act(a, enter('P', 'P2 K G'));
  act(b, enter('P', 'G K P2'));
  rule('R4.9', 'the order of the hidden cards is not kept', same(a.entry, b.entry));
});

// ---------- R5 building ----------
part(() => {
  const g = position({ hands: ['P P2 P3 K', 'G G2 W'] });
  const kinds = new Set(getValidActions(g).map((a) => a.type));
  rule('R5.1', 'every action has its place: enter, play, turn, putBack, commit, take, call, give', (() => {
    act(g, { type: 'play', card: id('P') }, { type: 'play', card: id('K') });
    const more = new Set(getValidActions(g).map((a) => a.type));
    act(g, { type: 'commit' });
    const answer = new Set(getValidActions(g).map((a) => a.type));
    act(g, CALL);
    return [...kinds].sort().join() === 'enter,play' && ['commit', 'play', 'putBack'].every((t) => more.has(t)) && ['take', 'call', 'play'].every((t) => answer.has(t)) && getValidActions(g).every((a) => a.type === 'give');
  })());
  const four = build('P P2 P3 P4 P5', 'P P2 P3 P4');
  rule('R5.2', 'a pick leaves the hand for the build, four at most', four.build.length === 4 && holds(four, 0, 'P5') && !can(four, { type: 'play', card: id('P5') }));
  rule('R5.3', 'picked in turn, three poodles lie up, down, up; a cat then a poodle down, up; another breed goes down', shown(build('P P2 P3', 'P P2 P3')) === '+-+' && shown(build('P K', 'K P')) === '-+' && shown(build('P G P2', 'P G P2')) === '+-+');
  const t = build('P P2 P3 K', 'P P2 P3'); // + - +
  const turn = (c) => ({ type: 'turn', card: id(c) });
  rule('R5.4', 'a card turns down in a build of two or more; a dog turns up if it matches and another stays hidden; never a cat', (() => {
    if (can(t, turn('P2')) || !can(t, turn('P'))) return false; // P2 is the only hidden one
    act(t, turn('P'));
    if (!can(t, turn('P2'))) return false;
    const k = build('P P2 K G', 'P K G'); // + - -
    if (can(k, turn('K')) || can(k, turn('G')) || !can(k, turn('P'))) return false;
    act(k, turn('P'));
    return can(k, turn('G')) && !can(build('P K', 'P'), turn('P'));
  })());
  const back = build('P P2 K G', 'P G K');
  act(back, { type: 'putBack', card: id('P') });
  const lone = (() => { act(back, { type: 'putBack', card: id('K') }); return shown(back) === '+' && holds(back, 0, 'P P2 K'); })();
  rule('R5.5', 'one card or all go back; a dog left alone is turned face up; nothing else turns itself', lone && (() => {
    const x = build('P P2 K G', 'P G K');
    act(x, { type: 'putBack', card: id('P') });
    const none = shown(x) === '--' && !can(x, { type: 'commit' });
    act(x, { type: 'putBack' });
    return none && !x.build.length && holds(x, 0, 'P P2 K G');
  })());
  const need = position({ hands: ['P P2 K', 'W W2'], entry: { seat: 1, up: 'D', down: 'D2' } });
  act(need, { type: 'play', card: id('P') });
  const short = getActionBlockReason(need, { type: 'commit' });
  act(need, { type: 'play', card: id('P2') });
  const equal = getActionBlockReason(need, { type: 'commit' });
  act(need, { type: 'play', card: id('K') });
  rule('R5.6', 'the build is entered only when it is legal and beats the entry, and the reason is given', /does not beat two Dalmatians/.test(short) && /does not beat/.test(equal) && can(need, { type: 'commit' }) && buildStatus(need).ready && buildStatus(need).lie);
  const four8 = position({ hands: ['P P2 K C G G2', 'W W2'], entry: { seat: 1, up: 'O O2 O3', down: 'O4' } });
  rule('R5.7', 'a card is blocked only when no entry could hold it with those picked, and says why', getPlayBlockReason(four8, 0, id('C')) === null && (() => {
    act(four8, { type: 'play', card: id('P') }, { type: 'play', card: id('P2') }, { type: 'play', card: id('K') });
    return /With the cards you have picked/.test(getPlayBlockReason(four8, 0, id('C'))) && getPlayBlockReason(four8, 0, id('G')) === null
      && /Nothing you hold can beat/.test(getPlayBlockReason(position({ hands: ['P P2 K', 'W W2'], entry: { seat: 1, up: 'G G2 G3', down: 'G4' } }), 0, id('P')));
  })());
  // the picker's rule against a brute search through every entry
  rule('R5.7', 'the blocked cards are exactly those in no whole entry (300 random hands)', (() => {
    const rng = makeRng('pick');
    for (let k = 0; k < 300; k++) {
      const s = startGame({ seed: `pick-${k}`, players: 2 + (k % 4) }).state;
      const leads = wholeEntries(s);
      applyAction(s, rngPick(rng, leads));
      if (s.phase !== 'play' || !s.entry) continue;
      const all = wholeEntries(s);
      const faces = new Set(all.flatMap((a) => [...a.up, ...a.down]).map((c) => breedOf(c)));
      for (const c of s.hands[s.toAct]) if ((getPlayBlockReason(s, s.toAct, c) === null) !== faces.has(breedOf(c))) return false;
      if (canEnter(s) !== all.length > 0) return false;
    }
    return true;
  })());
  const quiet = position({ hands: ['P P2', 'W W2'], entry: { seat: 1, up: 'D' } });
  const evs = act(quiet, { type: 'play', card: id('P') });
  const before = viewFor(quiet, 1);
  const says = evs.map((e) => describeEvent(e, ['You', 'B'])).filter(Boolean);
  act(quiet, CENTRE);
  rule('R5.8', 'building ends no turn and says nothing; the build goes back before a take or a call', !says.length && quiet.build.length === 0 && quiet.hands[0].includes(id('P')) && quiet.hands[0].length === 3);
  rule('R5.9', 'picked cards still count as held', before.counts[0] === 2 && before.build.length === 0);
  rule('R5.10', 'the bots’ list holds no build step', wholeActions(build('P P2 K', 'P')).every((a) => ['enter', 'take', 'call', 'give'].includes(a.type)));
  // the hint always reaches a legal entry, from any cards picked in any order
  check('nextBuildStep leads every pickable build to an entry', (() => {
    for (let k = 0; k < 200; k++) {
      const s = startGame({ seed: `next-${k}`, players: 3 }).state;
      applyAction(s, enter(s.hands[s.toAct][k % 8]));
      let guard = 0;
      const order = s.hands[s.toAct].slice(k % 5);
      for (const c of order) if (s.build.length < 1 + (k % 3) && getPlayBlockReason(s, s.toAct, c) === null) applyAction(s, { type: 'play', card: c });
      while (s.build.length && guard++ < 12) applyAction(s, nextBuildStep(s));
      if (guard > 12 || s.build.length) return false;
    }
    return true;
  })());
});

// ---------- R6 beating ----------
part(() => {
  const c = (text) => { const [up, down] = text.split('|'); return claimOf(ids(up), ids(down || '')); };
  const B = [
    ['B1', 'G', 'C|K', true], ['B2', 'C|K', 'G', false], ['B3', 'P|K', 'D|K2', true], ['B4', 'D|K', 'P|K2', false], ['B5', 'P|K K2', 'P2 P3|K3', true], ['B6', 'P P2|K', 'P3|K2 K3', false],
    ['B7', 'P P2|K', 'P3 P4|K2', false], ['B8', 'P P2|K', 'D|K2 K3', true], ['B10', 'P P2', 'P3|K', false], ['B11', 'P P2', 'D|K', true], ['B12', 'P P2', 'C|K K2', true],
    ['B13', 'P', 'P2', false], ['B14', 'P', 'D', true], ['B15', 'P', 'C|K', true],
  ];
  const bad = B.filter(([, table, entry, want]) => beats(c(entry), c(table)) !== want).map((x) => x[0]);
  const top = position({ hands: ['G5 P P2 P3 P4 K', 'W W2'], entry: { seat: 1, up: 'G G2 G3', down: 'G4' } });
  rule('R6.7', 'the fifteen worked cases', !bad.length && wholeEntries(top).length === 0 && !canEnter(top) && /nothing/.test(needText({ count: 4, breed: 8, up: 3 })), bad.join(' '));
  rule('R6.1', 'more cards beat fewer, of any breed', beatWay(c('C|K'), c('G')) === 'cards' && beatWay(c('G'), c('C|K')) === null);
  rule('R6.2', 'as many cards of a bigger breed', beatWay(c('D|K K2'), c('P P2|K3')) === 'breed');
  rule('R6.3', 'as many of the same breed, more face up', beatWay(c('P P2|K'), c('P3|K2 K3')) === 'up');
  rule('R6.4', 'nothing else: an equal entry does not beat', beatWay(c('P P2|K'), c('P3 P4|K2')) === null && beatWay(c('P'), c('P2')) === null);
  const g = position({ hands: ['D K2', 'P P2 K W', 'S S2'], toAct: 2, entry: { seat: 1, up: 'P P2', down: 'K' } });
  const was = position({ hands: ['D K2', 'W', 'S S2'], toAct: 0, entry: { seat: 1, up: 'P P2', down: 'K' } });
  act(g, TAKE);
  rule('R6.5', 'the entry is judged as it is now, after a card has gone', can(g, enter('D', 'K2')) && !can(was, enter('D', 'K2')));
  const lie = position({ hands: ['D W', 'S S2'], entry: { seat: 1, up: 'P', down: 'K' } });
  const truth = position({ hands: ['D W', 'S S2'], entry: { seat: 1, up: 'P', down: 'P2' } });
  rule('R6.6', 'what is hidden makes no difference', can(lie, enter('D', 'W')) && can(truth, enter('D', 'W')) && same(getValidActions(lie), getValidActions(truth)));
});

// ---------- R7 turns ----------
part(() => {
  const g = position({ hands: ['P P2 K', 'W W2 D', 'S S2'] });
  rule('R7.1', 'the leader enters: no taking, no calling', !can(g, CENTRE) && !can(g, TAKE) && !can(g, CALL) && can(g, enter('P', 'K')));
  act(g, enter('P', 'K'));
  rule('R7.2', 'then beat it, take one, or call: no pass', can(g, enter('D', 'W')) && can(g, CENTRE) && can(g, TAKE) && can(g, CALL) && !can(g, { type: 'pass' }));
  rule('R7.3', 'nobody must beat, even if they can', canEnter(g) && can(g, CENTRE));
  const evs = act(g, enter('D', 'W'));
  rule('R7.4', 'the beaten entry is discarded unseen, and one entry is on the table', same(sorted(g.discard), sorted(ids('P K'))) && g.entry.seat === 1 && !JSON.stringify(evs).includes('cat-') && ev(evs, 'entry-made').way === 'breed');
  act(g, CENTRE); // seat 2 out
  act(g, CENTRE); // seat 0 out: back to the owner
  const skip = position({ hands: ['P P2', 'W W2', 'S S2', 'B D'], toAct: 0, entry: { seat: 3, up: 'B' }, out: [1] });
  act(skip, enter('P'));
  rule('R7.5', 'the turn skips players who are out, and coming to the owner ends the round', g.trickNo === 1 && g.toAct === 1 && !g.entry && skip.toAct === 2);
});

// ---------- R8 taking ----------
part(() => {
  const base = () => position({ hands: ['W W2', 'P3 B', 'S S2'], entry: { seat: 1, up: 'P', down: 'P2 K' }, toAct: 2, centre: 'G' });
  const a = base();
  act(a, CENTRE);
  const b = base();
  const evs = act(b, TAKE);
  rule('R8.1', 'take the top of the rescue centre, or a hidden card', a.hands[2].includes(id('G')) && b.hands[2].length === 3 && b.hands[2].some((c) => ids('P2 K').includes(c)));
  rule('R8.2', 'either way you are out for the round', a.out[2] && b.out[2] && a.toAct === 0 && ev(evs, 'card-taken').out);
  const got = new Set(Array.from({ length: 30 }, (_, k) => { const g = position({ hands: ['W W2', 'P3 B', 'S S2'], entry: { seat: 1, up: 'P', down: 'P2 K' }, toAct: 2, seed: k }); act(g, TAKE); return g.hands[2].find((c) => ids('P2 K').includes(c)); }));
  rule('R8.3', 'which hidden card is random', got.size === 2);
  const bare = position({ hands: ['W W2', 'P3 B'], entry: { seat: 1, up: 'P P2' } });
  rule('R8.4', 'no hidden card, nothing to take from the entry', !can(bare, TAKE) && can(bare, CENTRE));
  rule('R8.5', 'the rest stays, one smaller, same owner and breed, its shown cards untouched', b.entry.seat === 1 && b.entry.breed === 5 && same(b.entry.up, ids('P')) && b.entry.down.length === 1 && viewFor(b, 0).entry.count === 2);
  const none = position({ hands: ['W W2', 'P3 B', 'S S2'], entry: { seat: 1, up: 'P' }, toAct: 2, rest: 'none' });
  rule('R8.6', 'the rescue centre may always be tried, even with no cards left', can(none, CENTRE));
  const notes = [0, 1, 2].map((s) => viewFor(b, s).notes);
  rule('R8.7', 'only the taker and the owner know the card; everybody sees where it came from', notes[0].length === 0 && notes[1][0].type === 'lost' && notes[2][0].type === 'took' && notes[1][0].faces[0] === notes[2][0].faces[0] && viewFor(b, 0).history.at(-1).from === 'entry' && !/dog|cat/.test(JSON.stringify(ev(evs, 'card-taken'))));
  const last = position({ hands: ['W W2', 'P3 B', 'S S2'], entry: { seat: 1, up: 'P', down: 'P2' }, toAct: 0, out: [2] });
  act(last, TAKE);
  rule('R8.8', 'after a take the turn passes on, or the round ends', last.trickNo === 1 && last.toAct === 1);
});

// ---------- R9, R10 the judge and the card given ----------
part(() => {
  const lie = () => position({ hands: ['W W2', 'B', 'S S2 K2'], entry: { seat: 1, up: 'P', down: 'P2 K' }, toAct: 2, manual: [] });
  const truth = () => position({ hands: ['W W2', 'B B2 K', 'S S2'], entry: { seat: 1, up: 'P', down: 'P2 P3' }, toAct: 2 });
  const bare = position({ hands: ['W W2', 'P3 B'], entry: { seat: 1, up: 'P P2' } });
  rule('R9.1', 'the judge needs a hidden card', !can(bare, CALL) && can(lie(), CALL));
  const g = lie();
  const evs = act(g, CALL);
  rule('R9.2', 'every hidden card still there is turned over', same(sorted(only(evs, 'card-revealed').map((e) => e.face)), sorted(['dog-5', 'cat-1'])));
  const evs2 = act(g, give('K2'));
  rule('R9.3', 'a lie: the owner takes it all back and a card from the caller, who leads', ev(evs, 'verdict').lie && holds(g, 1, 'B P P2 K K2') && holds(g, 2, 'S S2') && g.toAct === 2 && g.leader === 2 && !g.entry);
  const h = truth();
  const evs3 = act(h, CALL);
  const asked = h.toAct;
  act(h, give('K'));
  rule('R9.4', 'the truth: the caller takes it all and a card from the owner, who leads', !ev(evs3, 'verdict').lie && asked === 1 && holds(h, 2, 'S S2 P P2 P3 K') && holds(h, 1, 'B B2') && h.toAct === 1);
  const cleaned = position({ hands: ['W W2', 'B B2', 'S S2'], entry: { seat: 1, up: 'P P2', down: 'K P3' }, toAct: 2, seed: 3 });
  for (let k = 0; k < 40; k++) { const t = position({ hands: ['W W2', 'B B2', 'S S2'], entry: { seat: 1, up: 'P P2', down: 'K P3' }, toAct: 2, seed: k }); act(t, TAKE); if (t.hands[2].includes(id('K'))) { act(t, CALL); cleaned.ok = t.phase === 'give' && t.toAct === 1; break; } }
  rule('R9.4', 'even a lie whose bad card has been taken', cleaned.ok === true);
  rule('R9.5', 'a call ends the round', only(evs2, 'round-ended').length === 1 && g.trickNo === 1 && g.out.every((x) => !x));
  const order = [...evs, ...evs2].map((e) => e.type).filter((t) => t !== 'next-turn').join();
  rule('R9.6', 'called, turned over, judged, collected, given, and only then the next round', order === 'judge-called,card-revealed,card-revealed,verdict,entry-collected,card-given,round-ended', order);
  const p = position({ hands: ['W W2', 'B', 'G S2 K2'], entry: { seat: 1, up: 'P', down: 'P2 K' }, toAct: 2 });
  act(p, { type: 'play', card: id('G') }, CALL);
  rule('R9.6', 'a build goes back to the hand before the judge is called', p.hands[2].length === 3 && !p.build.length);
  const w = lie();
  act(w, CALL);
  rule('R10.1', 'the winner chooses any card it holds, a cat included', same(getValidActions(w), ids('S S2 K2').map((card) => ({ type: 'give', card }))) && !can(w, give('W')) && !can(w, CENTRE));
  const e = act(w, give('S'));
  rule('R10.2', 'only the giver and the receiver see it', viewFor(w, 0).notes.length === 0 && viewFor(w, 1).notes.at(-1).faces[0] === 'dog-3' && viewFor(w, 2).notes.at(-1).type === 'gave' && !/dog-3/.test(JSON.stringify(ev(e, 'card-given'))));
  const one = position({ hands: ['W W2', 'B', 'S'], entry: { seat: 1, up: 'P', down: 'K' }, toAct: 2 });
  const manual = position({ hands: ['W W2', 'B', 'S'], entry: { seat: 1, up: 'P', down: 'K' }, toAct: 2, manual: [2] });
  const auto = act(one, CALL);
  act(manual, CALL);
  rule('R10.3', 'giving is the winner’s own decision, made for it when it has one card (unless it asked to do it)', asked === 1 && ev(auto, 'card-given').auto && one.handNo === 1 && manual.phase === 'give' && manual.toAct === 2 && getValidActions(manual).length === 1);
  rule('R10.4', 'a caller who gives its last card after a lie is finished', one.handLog[0].finished === 2 && one.handLog[0].how === 'gave' && one.handLog[0].scores[2] === 0);
  const own = position({ hands: ['W W2', 'B', 'S S2'], entry: { seat: 1, up: 'P', down: 'P2' }, toAct: 2 });
  act(own, CALL);
  rule('R10.5', 'an owner who gives its last card after the truth is finished', own.handNo === 1 && own.handLog[0].finished === 1 && own.handLog[0].how === 'truth' && own.handLog[0].scores[2] === 5);
  const empty = position({ hands: ['W W2', '', 'S S2'], entry: { seat: 1, up: 'P', down: 'P2' }, toAct: 2 });
  const evs4 = act(empty, CALL);
  rule('R10.6', 'an owner with none gives nothing, the caller scores the entry, and the show ends', !!ev(evs4, 'no-gift') && !ev(evs4, 'card-given') && empty.handLog[0].finished === 1 && empty.handLog[0].scores[2] === 4);
});

// ---------- R11, R12 rounds and special cases ----------
part(() => {
  const g = position({ hands: ['P P2 P3', 'W W2', 'S S2'] });
  act(g, enter('P', 'P2'), CALL);
  check('a call by seat 1 on a true entry with one card left ends the show', g.handNo === 1 && g.handLog[0].how === 'truth');
  const h = position({ hands: ['P P2 P3 P4', 'W W2', 'S S2'] });
  act(h, enter('P', 'P2'), CALL);
  act(h, give('P3'));
  rule('R11.1', 'after a call the winner leads', h.toAct === 0 && h.trickNo === 1);
  const r = position({ hands: ['P P2 P3', 'W W2', 'S S2'] });
  const evs = act(r, enter('P', 'P2'), CENTRE, CENTRE);
  rule('R11.2', 'everybody else out: discarded unseen, and the owner leads', ev(evs, 'round-ended').how === 'all-out' && r.discard.length === 2 && r.toAct === 0 && !/dog|cat/.test(JSON.stringify(evs)));
  rule('R11.3', 'everybody is back in', r.out.every((x) => !x) && r.trickNo === 1);
  const cats = () => position({ hands: ['K K2', 'W W2', 'S S2'], centre: 'P', manual: [0] });
  const c = cats();
  rule('R12.1', 'a leader with only cats can only take the top card, and is out', same(getValidActions(c), [CENTRE]) && /without a dog/.test(getPlayBlockReason(c, 0, id('K'))) && (() => {
    const e = ev(act(c, CENTRE), 'card-taken');
    return e.onlyCats && c.hands[0].includes(id('P')) && c.out[0] && c.toAct === 1 && c.leader === 1;
  })());
  const autoCats = position({ hands: ['P P2 K', 'W', 'S S2'], centre: 'B B2 G' });
  act(autoCats, enter('P', 'P2'), CENTRE, CENTRE); // seat 0 now leads with only its cat
  rule('R12.1', 'the engine does it at once, and says so', autoCats.out[0] && autoCats.hands[0].includes(id('G')) && autoCats.toAct === 1 && /only cats/.test(describeEvent(autoCats.history.at(-1), null)));
  const two = position({ hands: ['P P2 K', 'K2 K3', 'S S2'], entry: { seat: 0, up: 'P3' }, toAct: 2, out: [1], centre: 'B B2 B3' });
  two.hands[0] = ids('K');
  act(two, CENTRE);
  rule('R12.2', 'the next player with only cats takes one too', two.out[0] && two.out[1] && two.toAct === 2 && two.leader === 2);
  const all = position({ hands: ['K', 'K2 K3', 'K4 K5'], entry: { seat: 0, up: 'P3' }, toAct: 2, out: [1], centre: 'B W S G' });
  act(all, CENTRE); // seat 2 gets a blue heeler; seat 0 and 1 have only cats; seat 2 has a dog and is in again
  const every = position({ hands: ['K', 'K2 K3', 'K4 K5'], entry: { seat: 0, up: 'P3' }, toAct: 2, out: [1], centre: 'K6 K7 K8 P P2' });
  const evs2 = act(every, CENTRE); // 2 takes a cat, round over; 0 and 1 get cats and 2 a dog, all out; a new round: 0 gets a dog, 1 a card, and 2 can lead
  rule('R12.3', 'when nobody can lead, a new round starts with the player after the last to take', all.toAct === 2 && only(evs2, 'round-ended').map((e) => e.how).join() === 'all-out,no-entry' && only(evs2, 'round-ended')[1].leader === 0 && only(evs2, 'card-taken').map((e) => e.seat).join() === '2,0,1,2,0,1' && every.trickNo === 2 && every.toAct === 2, `${every.leader} ${every.toAct} ${only(evs2, 'round-ended').map((e) => e.how)}`);
  const alone = position({ hands: ['K K2', 'S S2 S3', 'W W2'], toAct: 1, out: [0, 2] });
  act(alone, enter('S', 'S2'));
  rule('R12.4', 'the only player left leads, the entry stands, and it leads again', alone.trickNo === 1 && alone.toAct === 1 && alone.discard.length === 2 && alone.out.every((x) => !x));
  const dry = position({ hands: ['P P2 P3', 'W W2', 'S S2'], entry: { seat: 0, up: 'P4' }, toAct: 1, centre: '', rest: 'discard' });
  const n = dry.discard.length;
  const evs3 = act(dry, CENTRE);
  const none = position({ hands: ['P P2 P3', 'W W2', 'S S2'], entry: { seat: 2, up: 'P4' }, toAct: 0, rest: 'none' });
  const had = none.hands[0].length;
  const e = ev(act(none, CENTRE), 'card-taken');
  rule('R12.5', 'the discard pile is shuffled when the rescue centre is empty; with both empty you take nothing and are out', ev(evs3, 'pile-shuffled').count === n && dry.centre.length === n - 1 && !dry.discard.length && !e.got && none.out[0] && none.hands[0].length === had);
  const stay = position({ hands: ['K K2', 'W W2', 'S S2'], centre: 'P', manual: [0], rules: { TAKE_OUT: 'no' } });
  act(stay, CENTRE);
  rule('R12.6', 'with "You stay in", those takes still put you out', stay.out[0] && stay.toAct === 1);
});

// ---------- R13 the end of a show ----------
part(() => {
  const last = (extra = {}) => position({ hands: ['', 'W W2 D', 'S S2'], entry: { seat: 0, up: 'P', down: 'K' }, toAct: 1, ...extra });
  const g = last();
  rule('R13.1', 'no cards is not enough: the last entry must be safe', g.handNo === 0 && (() => { act(g, CENTRE); return g.handNo === 0 && g.phase === 'play'; })());
  const beaten = last();
  const evs = act(beaten, enter('D', 'W'));
  const called = position({ hands: ['', 'W W2 D', 'S S2'], entry: { seat: 0, up: 'P', down: 'P2' }, toAct: 1 });
  act(called, CALL);
  act(g, CENTRE);
  rule('R13.2', 'safe when beaten, when called and true, or still there when the round ends', beaten.handLog[0].how === 'beaten' && called.handLog[0].how === 'truth' && g.handLog[0].how === 'round' && [beaten, called, g].every((x) => x.handLog[0].finished === 0));
  const gave = position({ hands: ['P2 P3', 'W', 'S S2'], entry: { seat: 0, up: 'P', down: 'K' }, toAct: 1 });
  act(gave, CALL);
  rule('R13.3', 'giving the last card after a right call finishes too', gave.handLog[0].finished === 1 && gave.handLog[0].how === 'gave');
  rule('R13.4', 'the show ends at once: nobody else acts', beaten.handNo === 1 && beaten.handLog[0].turns === 1 && ev(evs, 'show-ended').finished === 0);
  const shrunk = last();
  act(shrunk, TAKE);
  const caught = last();
  act(caught, CALL, give('W'));
  rule('R13.5', 'a hidden card taken, even the last, does not finish you; a lie caught gives you cards again', shrunk.handNo === 0 && shrunk.entry.down.length === 0 && shrunk.toAct === 2 && caught.handNo === 0 && caught.hands[0].length === 3 && caught.toAct === 1);
  rule('R13.6', 'whoever is to act has a card (100 random games in tests/secrets.mjs hold it too)', [shrunk, caught].every((x) => x.hands[x.toAct].length > 0));
  const steps = (e) => e.map((x) => x.type).filter((t) => ['entry-made', 'entry-collected', 'card-given', 'no-gift', 'card-taken', 'round-ended', 'show-ended', 'show-started'].includes(t)).join();
  const o1 = steps(act(last(), enter('D', 'W')));
  const o2 = steps(act(position({ hands: ['P3', 'W W2 D', 'S S2'], entry: { seat: 0, up: 'P', down: 'P2' }, toAct: 1 }), CALL));
  const o3 = steps(act(position({ hands: ['P2 P3', 'W', 'S S2'], entry: { seat: 0, up: 'P', down: 'K' }, toAct: 1 }), CALL));
  const o4 = steps(act(last({ out: [2] }), TAKE));
  rule('R13.7', 'the action is finished before the show ends', o1 === 'entry-made,round-ended,show-ended,show-started' && o2 === 'entry-collected,card-given,round-ended,show-ended,show-started' && o3 === o2 && o4 === 'card-taken,round-ended,show-ended,show-started', [o1, o2, o3, o4].join(' | '));
  const both = position({ hands: ['', 'D W'], entry: { seat: 0, up: 'P', down: 'K' }, toAct: 1 });
  act(both, enter('D', 'W'));
  rule('R13.8', 'beaten with somebody’s last cards: the earlier owner is finished, and both score nothing', both.handLog[0].finished === 0 && same(both.handLog[0].scores, [0, 0]));
});

// ---------- R14, R15 scoring and two players ----------
part(() => {
  const g = position({ hands: ['P', 'W W2 K', 'S S2'], centre: 'B K2', totals: [3, 2, 1] });
  const evs = act(g, enter('P'), CENTRE, CENTRE);
  const e = ev(evs, 'show-ended');
  rule('R14.1', '1 for a dog, 3 for a cat', same(g.handLog[0].scores, [0, 6, 5]) && same(g.totals, [3, 8, 6]) && same(e.cats, [0, 1, 1]) && same(e.dogs, [0, 3, 2]));
  rule('R14.2', 'only cards in hand count', g.handLog[0].scores.reduce((a, b) => a + b, 0) === 11);
  rule('R14.3', 'the hands are shown; hidden and discarded cards are not', same(e.hands[1], ['dog-2', 'dog-2', 'dog-4', 'cat-1']) && !JSON.stringify(e).includes('dog-5'));
  const near = position({ hands: ['P', 'W W2', 'S S2'], centre: 'B B2', totals: [0, 16, 0] });
  act(near, enter('P'), CENTRE, CENTRE);
  const over = position({ hands: ['P', 'W W2', 'S S2'], centre: 'B B2', totals: [0, 17, 0] });
  const end = act(over, enter('P'), CENTRE, CENTRE);
  rule('R14.4', 'three or more players: 20 or more ends the game, 19 does not', near.phase === 'play' && over.phase === 'over' && over.toAct === null && ev(end, 'show-ended').over);
  const duel = (total) => { const s = position({ hands: ['P', 'W W2'], centre: 'B B2', totals: [0, total] }); act(s, enter('P'), CENTRE); return s; };
  rule('R14.4', 'two players: 15 or more ends the game, 14 does not', duel(11).phase === 'play' && duel(12).phase === 'over' && duel(12).totals[1] === 15);
  const shared = position({ hands: ['P', 'W W2', 'S S2'], centre: 'B B2', totals: [3, 17, 0] });
  act(shared, enter('P'), CENTRE, CENTRE);
  rule('R14.5', 'the lowest total wins, and a tie is shared', same(over.result.winners, [0]) && over.result.margin === 3 && same(shared.result.winners, [0, 2]) && shared.result.shared && shared.result.ranking[1].rank === 1 && shared.result.ranking[2].rank === 3);
  rule('R14.6', 'otherwise a new show is dealt at once; a finished game keeps its last cards', near.handNo === 1 && near.hands[0].length === 11 && over.hands[1].length === 3 && conservation(over).ok);

  const two = position({ hands: ['P P2 P3', 'W W2'], toAct: 0 });
  act(two, enter('P', 'P2'), TAKE);
  const fresh = position({ hands: ['P P2 P3', 'W W2'], toAct: 0 });
  act(fresh, enter('P', 'P2'), CENTRE);
  rule('R15.1', 'two players: a take ends the round and the owner leads again', two.trickNo === 1 && two.toAct === 0 && two.discard.length === 1 && fresh.toAct === 0 && fresh.discard.length === 2);
  rule('R15.2', 'so the taker does nothing more in that round', two.history.filter((x) => x.trickNo === 0 && x.seat === 1).length === 1);
  const fin = position({ hands: ['', 'W W2'], entry: { seat: 0, up: 'P', down: 'K' }, toAct: 1 });
  act(fin, TAKE);
  rule('R15.3', 'an owner with no cards is finished when the rival takes', fin.handLog[0].finished === 0 && fin.handLog[0].scores[1] >= 3);
  const lead = new Set(Array.from({ length: 20 }, (_, k) => { const x = position({ hands: ['', 'D W'], entry: { seat: 0, up: 'P', down: 'K' }, toAct: 1, seed: k }); act(x, enter('D', 'W')); return x.leader; }));
  rule('R15.4', 'when neither scores, the next leader is random', lead.size === 2);
});

// ---------- R16, R17 what may be known, and the cards ----------
part(() => {
  const g = position({ hands: ['P P2 K', 'W W2 D', 'S S2'] });
  act(g, enter('P', 'K'), TAKE);
  const v = [0, 1, 2].map((s) => viewFor(g, s));
  rule('R16', 'each seat sees its own hand, counts, and what is on show', same(v[0].hand, g.hands[0]) && same(v[2].counts, [1, 4, 2]) && v[2].entry.up === 1 && v[2].entry.hidden === 0 && !v[1].hand.includes(id('P2')) && v[1].centre === g.centre.length);
  act(g, CENTRE);
  rule('R16.1', 'what you learned stays for the show, not only the round', viewFor(g, 1).notes[0].faces[0] === 'cat-1' && noteText(viewFor(g, 1).notes[0], ['Charles', 'You', 'Jean']) === 'The card you took from Charles was a cat.' && v[1].notes[0].cards[0] === id('K'));
  rule('R16.2', 'the events and the log say no more than the table saw', viewFor(g, 0).history.every((e) => !/cat-|dog-/.test(JSON.stringify(e)) && !/cat|shiba/i.test(describeEvent(e, ['A', 'B', 'C']) || '')));
  rule('R16.3', 'a view holds neither the seed nor the state of the dice', !('rng' in v[0]) && !('seed' in v[0]) && !('secrets' in v[0]) && !('stats' in v[0]));
  rule('R17.1', 'every card is in one place, 48 of them, or 46 with six cats', conservation(g).ok && startGame({ seed: 1, players: 3 }).state.params.deck === 48 && conservation(startGame({ seed: 1, players: 3, rules: { CATS: '6' } }).state).ok && startGame({ seed: 1, players: 3, rules: { CATS: '6' } }).state.params.deck === 46);
  const c = position({ hands: ['W W2', 'B', 'S S2'], entry: { seat: 1, up: 'P', down: 'K' }, toAct: 2 });
  act(c, CALL);
  rule('R17.2', 'after a call the entry is in the loser’s hand before the card is given', c.phase === 'give' && holds(c, 1, 'B P K') && conservation(c).ok);
});

// ---------- the switches ----------
part(() => {
  const score = (v) => { const g = position({ hands: ['P', 'K'], centre: 'W', rules: { CAT_POINTS: v } }); act(g, enter('P'), CENTRE); return g.handLog[0].scores[1]; };
  rule('RV1 RV1.1', 'points for a cat: 3, 2 or 4', score('3') === 4 && score('2') === 3 && score('4') === 5);
  const p = (n, rules) => deriveParams(resolveVariants(rules), n);
  rule('RV2 RV2.1', 'six cats: 46 cards, two costumes fewer, a smaller rescue centre', same([2, 3, 4, 5].map((n) => p(n, { CATS: '6' }).centreSize), [20, 13, 10, 6]) && !fullDeck(6).includes('c-7') && fullDeck(6).length === 46);
  const stay = position({ hands: ['P2 B', 'W W2', 'S S2'], entry: { seat: 0, up: 'P', down: 'K' }, toAct: 1, rules: { TAKE_OUT: 'no' } });
  act(stay, TAKE);
  const inStill = !stay.out[1] && stay.toAct === 2;
  act(stay, enter('S', 'S2')); // beats the lone poodle; everybody else gets another turn
  const again = stay.handNo === 0 && (() => { act(stay, CENTRE); return stay.toAct === 1; })();
  const lap = position({ hands: ['P2 B', 'W W2', 'S S2'], entry: { seat: 0, up: 'P', down: 'K P3' }, toAct: 1, rules: { TAKE_OUT: 'no' } });
  act(lap, TAKE, TAKE);
  const duel = position({ hands: ['P2 B', 'W W2'], entry: { seat: 0, up: 'P', down: 'K' }, toAct: 1, rules: { TAKE_OUT: 'no' } });
  act(duel, TAKE);
  rule('RV3 RV3.1', 'taking from an entry can leave you in: another turn if somebody beats it, one lap if nobody does; no difference with two', inStill && again && lap.trickNo === 1 && lap.toAct === 0 && duel.trickNo === 1 && duel.toAct === 0);
  rule('RV4 RV4.1', 'two dogs fewer each', same([2, 3, 4, 5].map((n) => p(n, { DOGS: 'fewer' }).dogsEach), [10, 8, 6, 5]) && same([2, 3, 4, 5].map((n) => p(n, { DOGS: 'fewer' }).centreSize), [26, 21, 20, 18]) && same([2, 3, 4, 5].map((n) => p(n, { DOGS: 'fewer', CATS: '6' }).centreSize), [24, 19, 18, 16]));
  check('the rules code', rulesCode(DEFAULT_RULES) === 'std' && rulesCode(resolveVariants({ CAT_POINTS: 2, TAKE_OUT: 'no' })) === 'cat-2+take-no' && throws(() => resolveVariants({ CATS: '7' })) && throws(() => resolveVariants({ NOPE: '1' })) && VARIANTS.every((v) => v.values[0] === v.default));
});

// ---------- no dead positions ----------
part(() => {
  rule('D1', 'a leader can act: any dog alone is a legal lead', can(position({ hands: ['C', 'W W2'] }), enter('C')));
  const stuck = position({ hands: ['C K', 'P'], entry: { seat: 1, up: 'G G2 G3', down: 'G4' } });
  rule('D2 D4', 'an entry nobody can beat can still be called or taken from', !canEnter(stuck) && same(getValidActions(stuck), [CENTRE, TAKE, CALL]));
  rule('D3', 'a winner with no card gives nothing (R10.6)', proved.has('R10.6'));
  rule('D5', 'everybody holding only cats ends (R12.3)', proved.has('R12.3'));
});

// ---------- the rule book's examples ----------
const [CHARLES, LORETTA, JEAN, ALAN] = [0, 1, 2, 3];
part(() => {
  const g = position({ hands: ['S S2 G2 G3 K W W2 W3 B', 'P P2 K2 C2 C3', 'P3 P4 W5 C4', 'G C O K4'], centre: 'K3', manual: [] });
  let evs = act(g, enter('S', 'S2')); // 1
  rule('X1.1', 'Charles leads two Shibas', g.toAct === LORETTA && claimText(ev(evs, 'entry-made')) === 'two Shiba Inus');
  evs = act(g, enter('P P2', 'K2')); // 2
  rule('X1.2', 'Loretta’s three poodles beat them with more cards; the third is her cat', ev(evs, 'entry-made').way === 'cards' && g.discard.length === 2 && g.toAct === JEAN);
  act(g, TAKE); // 3
  rule('X1.3', 'Jean takes the hidden card: the cat. She is out, and two poodles are left', g.hands[JEAN].includes(id('K2')) && g.out[JEAN] && g.entry.down.length === 0 && viewFor(g, ALAN).entry.count === 2 && viewFor(g, ALAN).notes.length === 0 && g.toAct === ALAN && !can(g, CALL) && !can(g, TAKE));
  evs = act(g, enter('G', 'C')); // 4
  rule('X1.4', 'Alan’s two Great Danes beat two poodles: a bigger breed', ev(evs, 'entry-made').way === 'breed' && g.toAct === CHARLES);
  evs = act(g, CALL); // 5
  rule('X1.5', 'Charles calls the judge: a chihuahua, so it was a lie, and Alan takes both back', ev(evs, 'card-revealed').face === 'dog-1' && ev(evs, 'verdict').lie && holds(g, ALAN, 'G C O K4') && g.toAct === CHARLES && g.phase === 'give');
  act(g, give('K')); // 6
  rule('X1.6', 'Charles gives him his cat and leads; Loretta got away with hers', holds(g, ALAN, 'G C O K4 K') && !g.hands[CHARLES].some(isCat) && g.toAct === CHARLES && g.hands[JEAN].includes(id('K2')) && same(sorted(g.discard), sorted(ids('S S2 P P2'))) && g.out.every((x) => !x));

  act(g, enter('W W2', 'W3')); // the honest dog, 1
  rule('X2.1', 'Charles leads three Westies, two on show', viewFor(g, LORETTA).entry.up === 2 && viewFor(g, LORETTA).entry.count === 3);
  act(g, CENTRE); // 2
  rule('X2.2', 'Loretta takes the top of the rescue centre, a cat only she knows of', g.hands[LORETTA].includes(id('K3')) && g.out[LORETTA] && [CHARLES, JEAN, ALAN].every((s) => !JSON.stringify(viewFor(g, s)).includes('cat-3')) && viewFor(g, LORETTA).notes.at(-1).faces[0] === 'cat-3');
  evs = act(g, CALL); // 3
  rule('X2.3', 'Jean calls the judge: a Westie. It was the truth', !ev(evs, 'verdict').lie && ev(evs, 'verdict').seat === JEAN && g.toAct === CHARLES);
  act(g, give('B')); // 4
  rule('X2.4', 'Jean takes all three Westies and a dog of Charles’s, and Charles leads', ids('W W2 W3 B').every((c) => g.hands[JEAN].includes(c)) && g.toAct === CHARLES && g.trickNo === 2 && conservation(g).ok);
});
part(() => {
  // The scores: four shows, each dealt so that one player finishes at once and the others are left with the printed points.
  // The leader enters its only card and each of the others takes a dog or a cat from the rescue centre: their hands are one short of the total.
  const D = 'C C2 C3 C4 C5 W W2 W3 W4 W5 S S2 S3 S4 S5 B B2 B3 B4 B5'.split(' ');
  const deal = (first, points) => {
    let k = 0; const hands = [[], [], [], []]; const centre = [];
    for (let i = 1; i <= 3; i++) {
      const s = (first + i) % 4;
      for (let x = 1; x < points[s]; x++) hands[s].push(D[k++]);
      centre.unshift(D[k++]); // the last card given comes up first
    }
    hands[first] = ['P'];
    return { hands: hands.map(ids), centre: ids(centre), leader: first };
  };
  const jean = (d) => { d.hands[LORETTA] = ids('G G2 K'); d.centre = [...d.centre.slice(0, -1), id('G3')]; return d; }; // show 1: Loretta ends with three dogs and a cat
  const deals = [jean(deal(CHARLES, [0, 6, 8, 2])), { ...deal(LORETTA, [4, 0, 3, 5]) }, { ...deal(ALAN, [2, 2, 5, 0]) }, { ...deal(LORETTA, [3, 0, 6, 4]) }];
  const lead = [];
  const g = startGame({ seed: 1, players: 4, deals: deals.map((d) => ({ ...d, leader: d.leader })) }).state;
  let evs = [];
  while (g.phase !== 'over' && lead.length < 5) {
    lead.push(g.leader);
    act(g, enter('P'));
    for (let k = 0; k < 3; k++) evs = act(g, CENTRE);
  }
  rule('X3', 'the score example: 9, 8, 22 and 11, and Loretta wins after show 4', same(g.handLog.map((h) => h.scores), [[0, 6, 8, 2], [4, 0, 3, 5], [2, 2, 5, 0], [3, 0, 6, 4]]) && same(g.totals, [9, 8, 22, 11]) && same(g.result.winners, [LORETTA]) && g.handLog[0].cats[LORETTA] === 1 && !!ev(evs, 'game-over'), JSON.stringify(g.handLog.map((h) => h.scores)));
  rule('X3', 'Jean would lead show 2, Alan show 3 and Jean show 4', g.handLog[0].nextLeader === JEAN && g.handLog[1].nextLeader === ALAN && g.handLog[2].nextLeader === JEAN);
});

// ---------- the parts the page and the bots lean on ----------
part(() => {
  const g = position({ hands: ['P P2 K', 'W W2 D', 'S S2'] });
  const copy = cloneState(g);
  const text = JSON.stringify(g);
  act(copy, enter('P', 'K'), CALL, give('W'));
  check('cloneState: playing on a copy leaves the original alone', JSON.stringify(g) === text);
  check('the view offers what the state offers, and nothing out of turn', same(legalActionsFromView(viewFor(g, 0)), getValidActions(g)) && legalActionsFromView(viewFor(g, 1)).length === 0);
  const s = JSON.stringify(g);
  check('a refused action throws and changes nothing', throws(() => applyAction(g, CALL)) && JSON.stringify(g) === s);
  check('getActionBlockReason never throws', [null, undefined, 3, {}, { type: 'enter' }, { type: 'enter', up: ['x'], down: [] }, { type: 'enter', up: 'd', down: 4 }, { type: 'take' }, { type: 'play' }].every((a) => typeof getActionBlockReason(g, a) === 'string'));
  const v = (() => { const t = position({ hands: ['P P2 K', 'W W2 D', 'S S2'] }); act(t, enter('P', 'K'), CENTRE); return viewFor(t, 2); })();
  const made = determinise(v, makeRng(4), { down: ['cat-2'] });
  check('determinise: a whole game that fits the view, with the hidden cards the bot asks for', conservation(made).ok && same(viewFor(made, 2).hand, v.hand) && same(made.entry.down.map(cardFace), ['cat-2']) && same(viewFor(made, 2).counts, v.counts) && throws(() => determinise(v, makeRng(4), { down: ['dog-1', 'dog-1'] })) && recall(v).total === 45 && cardInfo('d-9-a') === null);
});

// ---------- every rule has a test ----------
const RULES = { 1: 6, 2: 4, 3: 4, 4: 10, 5: 10, 6: 7, 7: 5, 8: 8, 9: 6, 10: 6, 11: 3, 12: 6, 13: 8, 14: 6, 15: 4, 16: 3, 17: 2 };
const missing = [...Object.entries(RULES).flatMap(([a, n]) => Array.from({ length: n }, (_, k) => `R${a}.${k + 1}`)), 'RV1.1', 'RV2.1', 'RV3.1', 'RV4.1', 'D1', 'D2', 'D3', 'D4', 'D5', 'X3'].filter((r) => !proved.has(r));
check('every numbered rule has a test (rounds and games ending, D6 to D8, is what tests/secrets.mjs plays out)', !missing.length, missing.join(' '));
done();

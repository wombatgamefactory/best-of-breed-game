// sim.mjs - whole games with bots, checked as they go: every card in one place, no view tells a secret, no event holds a card id,
// what a player remembers is true, and every game ends. It prints how long games run.
//
//   node tests/sim.mjs                             a short run (npm run sim)
//   node tests/sim.mjs --games 4000 --bots easy    more games (they are shared between the player counts and the switches)
//   node tests/sim.mjs --rules TAKE_OUT=no,CATS=6  one set of switches only
//   node tests/sim.mjs --fast                      leave out the view and memory checks

import { startGame, applyAction, viewFor, getActionBlockReason, recall, fullDeck, cardFace, makeRng, deriveSeed, VARIANTS } from '../src/engine/index.js';
import { getBot } from '../src/bots/index.js';
import { conservation, viewLeak, idIn } from './lib.mjs';

const MAX_TURNS = 20000; // a game that has not ended by then counts as endless

/** True when `list` (faces) is contained in `all` with multiplicity. */
const within = (list, all) => { const left = [...all]; return list.every((f) => { const i = left.indexOf(f); if (i < 0) return false; left.splice(i, 1); return true; }); };

/** What recall() claims, held against the real cards: a sentence, or null. */
export function memoryProblem(state, seat) {
  const r = recall(viewFor(state, seat));
  for (let s = 0; s < state.n; s++) {
    const sure = r.held[s].filter((x) => x.sure).map((x) => x.face);
    const held = [...state.hands[s], ...(s === state.toAct ? state.build.map((b) => b.card) : [])].map(cardFace);
    if (!within(sure, held)) return `seat ${seat} is sure that seat ${s} holds ${sure}, but it holds ${held}`;
  }
  if (!within(r.discard, state.discard.map(cardFace))) return `seat ${seat} is wrong about the discard pile`;
  if (Object.values(r.unseen).some((k) => k < 0)) return `seat ${seat} counts fewer than no cards: ${JSON.stringify(r.unseen)}`;
  const spaces = r.places.hands.reduce((a, b) => a + b, 0) + r.places.entry + r.places.centre + r.places.discard;
  return spaces === r.total ? null : `seat ${seat} has ${r.total} unseen cards for ${spaces} places`;
}

/** Plays one game; `checks` looks at every state and event. Returns its measures and the first problem. */
export function playGame({ players, rules = {}, seed, bots = 'easy', checks = true }) {
  const { state, events } = startGame({ seed, players, rules });
  const bot = getBot(bots);
  const rngs = Array.from({ length: players }, (_, s) => makeRng(deriveSeed(seed, 'bot', s)));
  const look = makeRng(deriveSeed(seed, 'look'));
  const out = { problem: null, turns: 0, noCards: 0, oneCard: 0, kinds: {} };
  const fail = (text) => { out.problem ||= `${text} (seed ${seed}, ${players} players, turn ${out.turns})`; };
  const deck = fullDeck(state.params.cats).length;
  const examine = (evs) => {
    const c = conservation(state);
    if (!c.ok) fail(c.problem);
    if (deck !== state.params.deck) fail('the deck is the wrong size');
    for (const ev of evs) { const bad = idIn(ev); if (bad) fail(`event ${ev.type} names ${bad}`); }
    if (!checks) return;
    for (let s = 0; s < players; s++) {
      const leak = viewLeak(state, s, look) || memoryProblem(state, s);
      if (leak) fail(leak);
    }
  };
  examine(events);
  while (state.toAct !== null && out.turns < MAX_TURNS && !out.problem) {
    const seat = state.toAct;
    const action = bot.chooseAction(viewFor(state, seat), rngs[seat], { expired: () => false });
    const reason = getActionBlockReason(state, action);
    if (reason) { fail(`${JSON.stringify(action)} refused: ${reason}`); break; }
    const evs = applyAction(state, action);
    out.turns++;
    for (const ev of evs) {
      const kind = ev.type === 'card-taken' ? (ev.onlyCats ? 'only cats' : `take ${ev.from}`) : ev.type === 'round-ended' ? `round: ${ev.how}` : ev.type === 'show-ended' ? `show: ${ev.how}` : ev.type;
      out.kinds[kind] = (out.kinds[kind] || 0) + 1;
      if (ev.type === 'card-taken' && !ev.got) out.noCards++;
    }
    examine(evs);
  }
  if (state.phase !== 'over') fail('the game did not end');
  else if (!(Math.max(...state.totals) >= (state.n === 2 ? 15 : 20) && state.handLog.slice(0, -1).every((h) => Math.max(...h.totals) < (state.n === 2 ? 15 : 20)))) fail(`the game ended at the wrong time: ${state.totals}`);
  return Object.assign(out, { shows: state.handLog.length, rounds: state.measures.tricks, decisions: state.measures.turns, longest: Math.max(0, ...state.handLog.map((h) => h.turns)), noScore: state.handLog.filter((h) => h.scores.every((x) => x === 0)).length });
}

/** The rule sets a run goes through: the standard rules, each switch on its own, and all of them at once. */
export const RULE_SETS = [{}, ...VARIANTS.flatMap((v) => v.values.filter((x) => x !== v.default).map((x) => ({ [v.name]: x }))), { CAT_POINTS: '4', CATS: '6', TAKE_OUT: 'no', DOGS: 'fewer' }];

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? null : process.argv[i + 1]; };
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('tests/sim.mjs')) {
  const games = Number(arg('games') || 200);
  const bots = arg('bots') || 'easy';
  const sets = arg('rules') ? [Object.fromEntries(arg('rules').split(',').map((x) => x.split('=')))] : RULE_SETS;
  const checks = !process.argv.includes('--fast');
  let bad = 0;
  for (const rules of sets) {
    for (const players of [2, 3, 4, 5]) {
      const each = Math.max(1, Math.round(games / sets.length / 4));
      const sum = { turns: 0, shows: 0, rounds: 0, decisions: 0, noCards: 0, noScore: 0 };
      let longest = 0; let most = 0;
      const lengths = []; const kinds = {};
      for (let i = 0; i < each; i++) {
        const g = playGame({ players, rules, seed: `sim-${i}`, bots, checks });
        if (g.problem) { bad++; if (bad < 6) console.log(`  PROBLEM ${g.problem}`); }
        for (const k of Object.keys(sum)) sum[k] += g[k];
        longest = Math.max(longest, g.longest); most = Math.max(most, g.shows); lengths.push(g.shows);
        for (const k of Object.keys(g.kinds)) kinds[k] = (kinds[k] || 0) + g.kinds[k];
      }
      const per = (a, b) => (a / b).toFixed(1);
      console.log(`${players}p ${JSON.stringify(rules)}: ${each} games; ${per(sum.decisions, sum.rounds)} turns a round, ${per(sum.rounds, sum.shows)} rounds a show, ${per(sum.decisions, sum.shows)} turns a show (longest ${longest}), ${per(sum.shows, each)} shows a game (${Math.min(...lengths)} to ${most}); ${sum.noCards} takes with no card left, ${sum.noScore} shows nobody scored`);
      if (process.argv.includes('--kinds')) console.log(`   ${JSON.stringify(kinds)}`);
    }
  }
  console.log(bad ? `sim: ${bad} games with a problem` : 'sim: no problems');
  if (bad) process.exitCode = 1;
}

// bots.mjs - the three levels: whole legal actions only, every show ends, no bot sees a hidden card, everyone lies, tells the truth,
// calls and takes some of the time, no shape of entry gives a lie away, the levels are in order, and what a move costs in time.
//
//   node tests/bots.mjs                          about a minute
//   node tests/bots.mjs --full [--games 400] [--players 3]   only the long matches between levels, with their intervals (a quarter as many with Hard)
//   node tests/bots.mjs --figures medium [--games 400] [--rules CATS=6]   only how a table of one level plays, at each player count
//   node tests/bots.mjs --watch medium --players 4 --seed 7               one show in words, the hidden truth in brackets

import * as E from '../src/engine/index.js';
import { getBot, botLevels } from '../src/bots/index.js';
import { atLeast, choices, look, truth } from '../src/bots/brain.js';
import { makeHard } from '../src/bots/hard.js';
import { suite, reshuffleUnseen, position, id, conservation } from './lib.mjs';

const J = JSON.stringify;
const CTX = { expired: () => false };
const COUNTS = [2, 3, 4, 5];
const LIGHT = makeHard({ games: 96 }); // Hard at a fraction of its effort, for checks that need many moves
const botOf = (x) => (typeof x === 'string' ? (x === 'light' ? LIGHT : getBot(x)) : x);
const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? null : process.argv[i + 1]; };
const lieOf = (a) => E.wrongCards(E.breedOf(a.up[0]), a.down).length > 0;

/** Plays a game; each(state, view, action, ms) sees every decision before it is made. */
function playGame(seed, levels, { rules = {}, each = null, maxTurns = 6000 } = {}) {
  const { state } = E.startGame({ seed, players: levels.length, rules });
  const rngs = levels.map((_, s) => E.makeRng(E.deriveSeed(seed, 'bot', s)));
  for (let turn = 0; state.toAct !== null; turn++) {
    if (turn > maxTurns) throw new Error(`game ${seed} of ${levels} does not end`);
    const seat = state.toAct;
    const view = E.viewFor(state, seat);
    const t0 = process.hrtime.bigint();
    const a = botOf(levels[seat]).chooseAction(view, rngs[seat], CTX);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    if (each) each(state, view, a, ms);
    E.applyAction(state, a);
  }
  return state;
}

/** One seat of `a` among seats of `b`, the seat turning from game to game: { share, half: half the 95% interval, z }. */
function match(a, b, n, games, seed = 'match') {
  let sum = 0; let squares = 0;
  for (let i = 0; i < games; i++) {
    const seat = i % n;
    const g = playGame(`${seed}${n}:${i}`, Array.from({ length: n }, (_, s) => (s === seat ? a : b)));
    const x = g.result.winners.includes(seat) ? 1 / g.result.winners.length : 0;
    sum += x; squares += x * x;
  }
  const share = sum / games;
  const se = Math.sqrt(Math.max(1e-9, squares / games - share * share) / games);
  return { share, half: 1.96 * se, z: (share - 1 / n) / se };
}
const pct = (x, of = 1) => `${((100 * x) / (of || 1)).toFixed(1)}%`;
const matchText = (m, n, games) => `${pct(m.share)} +/- ${(100 * m.half).toFixed(1)} of ${games} games, fair share ${pct(1 / n)}`;

/** What a table of one level does. */
function figures(level, n, games, rules = {}, seed = 'figures') {
  const f = { games, shows: 0, rounds: 0, sum: {}, shape: {}, heldAt: [], wins: Array(n).fill(0), length: {}, points: 0, over15: 0, over20: 0, leadWins: 0, how: {}, longest: 0, open: 0, noLie: 0, taken: { right: 0, wrong: 0 }, hiddenLies: 0, away: 0, all: [] };
  for (let i = 0; i < games; i++) {
    const g = playGame(`${seed}${n}:${i}`, Array(n).fill(level), {
      rules,
      each: (state, view, a) => {
        if (a.type === 'enter') {
          const k = `${a.up.length + a.down.length} cards, ${a.up.length} up`;
          const s = f.shape[k] ||= [0, 0];
          s[0]++; if (lieOf(a)) s[1]++;
          if (a.down.length) f.open++;
        }
        if (!view.entry && view.phase === 'play') { const h = f.heldAt[view.trickNo] ||= [0, 0]; h[0]++; h[1] += view.counts.reduce((x, y) => x + y, 0) / n; }
      },
    });
    f.shows += g.handLog.length;
    f.rounds += g.measures.tricks;
    f.length[g.handLog.length] = (f.length[g.handLog.length] || 0) + 1;
    for (const w of g.result.winners) f.wins[w] += 1 / g.result.winners.length;
    for (const h of g.handLog) {
      f.how[h.how] = (f.how[h.how] || 0) + 1;
      const lost = h.scores.filter((_, s) => s !== h.finished);
      f.points += lost.reduce((x, y) => x + y, 0) / (n - 1);
      if (Math.max(...h.scores) >= 15) f.over15++;
      if (Math.max(...h.scores) >= 20) f.over20++;
      f.longest = Math.max(f.longest, h.turns);
      for (const s of h.stats) for (const k of Object.keys(s)) f.sum[k] = (f.sum[k] || 0) + s[k];
    }
  }
  return f;
}
function figuresText(f, n) {
  const s = f.sum;
  const choice = s.beats + s.takesEntry + s.takesCentre + s.calls;
  const per = (a, b) => (a / b).toFixed(1);
  return [
    `${n} players, ${f.games} games`,
    `  turns that beat ${pct(s.beats, choice)}, take from the entry ${pct(s.takesEntry, choice)}, from the rescue centre ${pct(s.takesCentre, choice)}, call ${pct(s.calls, choice)}`,
    `  taken cards that came from entries ${pct(s.takesEntry, s.takesEntry + s.takesCentre)}; entries with something hidden that were called ${pct(s.calls, f.open)}; calls that caught a lie ${pct(s.callsRight, s.calls)}`,
    `  entries that were lies ${pct(s.lies, s.entries)} (of those with something hidden ${pct(s.lies, f.open)}); lies never found out ${pct(s.lies - s.caught, s.lies)}; cats entered ${per(s.catsIn, f.shows)} a show, taken by accident ${per(s.catsTaken, f.shows)}, given ${per(s.catsGiven, f.shows)}`,
    `  turns a show ${per(s.turns, f.shows)} (longest ${f.longest}), rounds a show ${per(f.rounds, f.shows)}, shows a game ${per(f.shows, f.games)} ${J(f.length)}`,
    `  points a show, each player who did not finish ${per(f.points, f.shows)}; shows where somebody got 15 or more ${pct(f.over15, f.shows)}, 20 or more ${pct(f.over20, f.shows)}`,
    `  cards held on average at the start of round 1, 2 ...: ${f.heldAt.slice(0, 12).map((h) => `${(h[1] / h[0]).toFixed(1)}`).join(' ')} (shows still going: ${f.heldAt.slice(0, 12).map((h) => pct(h[0], f.heldAt[0][0]).replace(/\.\d/, '')).join(' ')})`,
    `  how shows ended ${J(f.how)}; wins by seat ${f.wins.map((w) => pct(w, f.games)).join(' ')}`,
    `  lies by shape: ${Object.keys(f.shape).sort().map((k) => `${k} ${pct(f.shape[k][1], f.shape[k][0])} of ${f.shape[k][0]}`).join('; ')}`,
  ].join('\n');
}

/** One show in words, with what is hidden in brackets. */
function watch(level, n, seed) {
  const names = ['Charles', 'Loretta', 'Jean', 'Alan', 'Player 5'].slice(0, n);
  const { state } = E.startGame({ seed, players: n });
  const rngs = names.map((_, s) => E.makeRng(E.deriveSeed(seed, 'bot', s)));
  const hand = (s) => E.listWords(E.sortCards(state.hands[s]).map((c) => E.cardName(c).replace(/^Cat dressed.*/, 'CAT')));
  names.forEach((x, s) => console.log(`[${x} holds ${hand(s)}]`));
  const show = state.handNo;
  while (state.toAct !== null && state.handNo === show) {
    const seat = state.toAct;
    const view = E.viewFor(state, seat);
    const a = botOf(level).chooseAction(view, rngs[seat], CTX);
    let secret = '';
    if (a.type === 'enter' && a.down.length) secret = ` [hidden: ${E.listWords(a.down.map((c) => E.aCard(c)))}${lieOf(a) ? ', a lie' : ', true'}]`;
    const from = state.entry;
    const events = E.applyAction(state, a);
    for (const ev of events) {
      if (ev.type === 'game-over' || ev.type === 'show-started') break;
      const text = E.describeEvent(ev, names);
      if (!text) continue;
      const note = (E.privateOf(state, ev.seat, ev.seq) || {}).note;
      if (ev.type === 'card-taken' || ev.type === 'card-given') secret = note ? ` [${E.listWords(note.faces.map((c) => E.aCard(c)))}${from && ev.from === 'entry' && !note.faces[0].endsWith(`g-${from.breed}`) ? ', so it was a lie' : ''}]` : '';
      console.log(text + (['entry-made', 'card-taken', 'card-given'].includes(ev.type) ? secret : ''));
    }
  }
}

const rulesArg = arg('rules') ? Object.fromEntries(arg('rules').split(',').map((x) => x.split('='))) : {};
if (process.argv.includes('--figures')) {
  for (const n of COUNTS) console.log(figuresText(figures(arg('figures') || 'medium', n, Number(arg('games') || 400), rulesArg), n));
  process.exit(0);
}
if (process.argv.includes('--watch')) { watch(arg('watch') || 'medium', Number(arg('players') || 4), arg('seed') || 1); process.exit(0); }
if (process.argv.includes('--full')) {
  let bad = 0;
  for (const n of arg('players') ? [Number(arg('players'))] : COUNTS) {
    for (const [a, b] of [['medium', 'easy'], ['hard', 'medium'], ['hard', 'easy']]) {
      const games = Number(arg('games') || 400) / (a === 'hard' ? 4 : 1); // Hard takes its time
      const m = match(a, b, n, games, 'full');
      if (m.share - m.half <= 1 / n) bad++;
      console.log(`${n} players: one ${a} among ${b}: ${matchText(m, n, games)}, z ${m.z.toFixed(1)}`);
    }
  }
  console.log(bad ? `${bad} matches not clearly in order` : 'every match in order');
  process.exit(bad ? 1 : 0);
}

const { check: kitCheck, done } = suite('bots');
/** A check that also prints what it measured. */
const check = (name, ok, detail) => { if (/\d/.test(name)) console.log(`  ${name}`); return kitCheck(name, ok, detail); };

// ---------- the levels ----------
check('the levels are easy, medium and hard, and hard falls back to medium', J(botLevels().map((l) => l.id)) === J(['easy', 'medium', 'hard']) && getBot('hard').fallback === 'medium' && botLevels().every((l) => l.offered));

// ---------- whole legal actions, and every game ends ----------
const RULES = [{}, { CAT_POINTS: '2' }, { CAT_POINTS: '4' }, { CATS: '6' }, { TAKE_OUT: 'no' }, { DOGS: 'fewer' }, { CAT_POINTS: '4', CATS: '6', TAKE_OUT: 'no', DOGS: 'fewer' }];
for (const level of ['easy', 'medium', 'light']) {
  let bad = ''; let moves = 0; let longest = 0;
  for (const rules of RULES) {
    for (const n of COUNTS) {
      for (let k = 0; k < (level === 'light' ? 1 : 3); k++) {
        try {
          const g = playGame(`legal${k}`, Array(n).fill(level), {
            rules,
            each: (state, view, a) => {
              moves++;
              if (!['enter', 'take', 'call', 'give'].includes(a && a.type)) bad ||= `${J(a)} is not a whole action`;
              else if (E.getActionBlockReason(state, a) !== null) bad ||= `${J(a)} refused: ${E.getActionBlockReason(state, a)}`;
            },
          });
          if (!conservation(g).ok) bad ||= conservation(g).problem;
          longest = Math.max(longest, ...g.handLog.map((h) => h.turns));
        } catch (err) { bad ||= `${J(rules)} at ${n}: ${err.message}`; }
      }
    }
  }
  check(`${level === 'light' ? 'hard (at a fraction of its effort)' : level}: ${moves} moves under every switch, all whole and legal, and every game ends (longest show ${longest} turns)`, bad === '' && moves > 400, bad);
}

// ---------- no bot sees a hidden card ----------
/** Positions where `bot` moves differently once the cards it can't see are dealt differently. */
function peeking(bot, makeView = E.viewFor) {
  let tried = 0; let hidden = 0; let bad = '';
  for (let k = 0; k < 24; k++) {
    const n = 2 + (k % 4);
    let step = 0;
    playGame(`peek${k}`, Array(n).fill('medium'), {
      each: (state, view) => {
        if (step++ % 9 !== k % 9) return;
        const seat = view.seat;
        const other = reshuffleUnseen(state, seat, E.makeRng(k * 100 + step));
        const a = bot.chooseAction(makeView(state, seat), E.makeRng(k), CTX);
        const b = bot.chooseAction(makeView(other, seat), E.makeRng(k), CTX);
        tried++;
        if (view.entry && view.entry.hidden) hidden++;
        if (J(a) !== J(b)) bad ||= `game ${k}: ${J(a)} became ${J(b)}`;
      },
    });
  }
  return { tried, hidden, bad };
}
for (const level of ['easy', 'medium', 'light']) {
  const r = peeking(botOf(level));
  check(`${level === 'light' ? 'hard' : level} moves the same when every card it can't see is another (${r.tried} positions, ${r.hidden} with something hidden on the table)`, r.bad === '' && r.hidden > 40, r.bad);
}
{ // the same test with a bot that looks under the cards
  const cheat = { chooseAction: (view, rng, ctx) => (view.entry && view.phase === 'play' && view.lie ? { type: 'call' } : getBot('medium').chooseAction(view, rng, ctx)) };
  const r = peeking(cheat, (state, seat) => ({ ...E.viewFor(state, seat), lie: !!state.entry && E.wrongCards(state.entry.breed, state.entry.down).length > 0 }));
  check('and that test catches a bot that looks under the hidden cards', r.bad !== '');
}

// ---------- a move can be repeated, and leaves the view alone ----------
{
  let bad = '';
  for (let k = 0; k < 8; k++) {
    const { state } = E.startGame({ seed: `same${k}`, players: 2 + (k % 4) });
    const view = E.viewFor(state, state.toAct);
    const before = J(view);
    for (const level of ['easy', 'medium', 'light']) {
      const [a, b] = [0, 1].map(() => J(botOf(level).chooseAction(view, E.makeRng(k), CTX)));
      if (a !== b) bad ||= `${level} chose ${a} and then ${b}`;
      if (J(view) !== before) bad ||= `${level} changed the view`;
    }
  }
  check('the same view and the same random numbers give the same move, and the view is left as it was', bad === '', bad);
}

// ---------- judgement in plain positions ----------
{
  const moves = (g, level, times = 30) => Array.from({ length: times }, (_, k) => botOf(level).chooseAction(E.viewFor(g, g.toAct), E.makeRng(`judge${k}`), CTX));
  const impossible = position({ hands: ['P3 P4 P5 C', 'S2 S3 D2 O2'], entry: { seat: 1, up: 'P', down: 'K S' }, toAct: 0 });
  check('truth() is 0 when I hold the dogs somebody claims', truth(look(E.viewFor(impossible, 0))) === 0);
  for (const level of ['medium', 'light']) check(`${level} calls a claim it can see is impossible, nearly always`, moves(impossible, level).filter((a) => a.type === 'call').length >= 26);
  const last = position({ hands: ['G', 'S2 S3 D2 O2 K2'], toAct: 0 });
  for (const level of ['easy', 'medium', 'light']) check(`${level} enters its last dog`, moves(last, level, 5).every((a) => a.type === 'enter' && a.up[0] === id('G')));
  const p = look(E.viewFor(position({ hands: ['P C W S', 'S2 S3 D2 O2'], entry: { seat: 1, up: 'D', down: 'D3' }, toAct: 0 }), 0));
  check('a claim that could be true is neither certain nor impossible', truth(p) > 0.1 && truth(p) < 0.95);
  check('every choice has a worth that is a number', choices(p).every((x) => Number.isFinite(x.worth)));
  // counted by hand: 2 cards of 4, 2 of them right
  check('atLeast counts', Math.abs(atLeast(4, 2, 2, 1) - 5 / 6) < 1e-9 && Math.abs(atLeast(4, 2, 2, 2) - 1 / 6) < 1e-9 && atLeast(10, 1, 5, 2) === 0);
}

// ---------- nobody can be read ----------
for (const level of ['easy', 'medium', 'light']) {
  const all = { beats: 0, takesEntry: 0, takesCentre: 0, calls: 0, callsRight: 0, entries: 0, lies: 0 };
  const shape = {};
  for (const n of COUNTS) {
    const f = figures(level, n, level === 'light' ? 4 : 30, {}, 'read');
    for (const k of Object.keys(all)) all[k] += f.sum[k];
    for (const k of Object.keys(f.shape)) { const s = shape[k] ||= [0, 0]; s[0] += f.shape[k][0]; s[1] += f.shape[k][1]; }
  }
  const name = level === 'light' ? 'hard' : level;
  const turns = all.beats + all.takesEntry + all.takesCentre + all.calls;
  const some = (x, of) => x / of > 0.03 && x / of < 0.9;
  check(`${name} beats, takes and calls, none of them always or never (${pct(all.beats, turns)}, ${pct(all.takesEntry + all.takesCentre, turns)}, ${pct(all.calls, turns)})`, some(all.beats, turns) && some(all.takesEntry + all.takesCentre, turns) && some(all.calls, turns));
  check(`${name} lies some of the time (${pct(all.lies, all.entries)} of entries), and some calls are right and some wrong (${pct(all.callsRight, all.calls)} right)`, some(all.lies, all.entries) && all.lies / all.entries > 0.15 && all.callsRight / all.calls > 0.15 && all.callsRight / all.calls < 0.85);
  if (level === 'light') continue; // too few games to say
  const tells = Object.keys(shape).filter((k) => !k.startsWith('1 ') && shape[k][0] >= 60 && (shape[k][1] / shape[k][0] < 0.05 || shape[k][1] / shape[k][0] > 0.95));
  check(`${name}: no shape of entry is always a lie or always true`, tells.length === 0, tells.map((k) => `${k}: ${pct(shape[k][1], shape[k][0])} lies of ${shape[k][0]}`).join('; '));
}

// ---------- the levels are in order ----------
for (const n of COUNTS) {
  const games = 60;
  const m = match('medium', 'easy', n, games);
  check(`Medium beats Easy at ${n} players: ${matchText(m, n, games)}`, m.share - m.half > 1 / n);
  const few = 16; // only the direction; --full plays the real matches
  const h = match('light', 'medium', n, few);
  check(`Hard (at a fraction of its effort) holds its own against Medium at ${n} players: ${matchText(h, n, few)}`, h.share > 0.8 / n);
}

// ---------- the clock, and what a move costs ----------
{
  const { state } = E.startGame({ seed: 'clock', players: 3 });
  let asked = 0;
  const a = getBot('hard').chooseAction(E.viewFor(state, state.toAct), E.makeRng(1), { expired: () => { asked++; return true; } });
  check('Hard stops when its time is up, and still answers', E.getActionBlockReason(state, a) === null && asked === 1);
}
for (const level of ['medium', 'hard']) {
  const times = { lie: [], honest: [], rest: [] };
  for (const n of COUNTS) {
    playGame(`time${n}`, Array(n).fill('medium'), {
      each: (state, view) => {
        if (view.phase !== 'play') return;
        const t0 = process.hrtime.bigint();
        const a = getBot(level).chooseAction(view, E.makeRng(n), CTX);
        times[a.type !== 'enter' ? 'rest' : lieOf(a) ? 'lie' : 'honest'].push(Number(process.hrtime.bigint() - t0) / 1e6);
      },
    });
  }
  const all = [...times.lie, ...times.honest, ...times.rest].sort((x, y) => x - y);
  const mid = (list) => [...list].sort((x, y) => x - y)[list.length >> 1];
  const at = (q) => all[Math.floor(q * (all.length - 1))].toFixed(1);
  check(`${level}: ${all.length} moves, half within ${at(0.5)} ms, 95% within ${at(0.95)} ms, longest ${at(1)} ms; a lie takes ${mid(times.lie).toFixed(1)} ms, an honest entry ${mid(times.honest).toFixed(1)} ms`, Number(at(1)) < 1500);
}
done();

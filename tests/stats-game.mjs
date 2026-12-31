// stats-game.mjs - this game's statistics agree with the engine. Seeded games are played here one action at a time and counted
// a second way, from what was done and from what each seat was told, never from the engine's own counts; then the stored record,
// the CSV, the sums and the stats screen are checked against that count. Also: nothing a game still being played can show holds
// anybody's counts, and the analytics add nothing to the shared parameters.
// Run: node tests/stats-game.mjs

import { suite } from './lib.mjs';
import * as E from '../src/engine/index.js';
import { getBot } from '../src/bots/index.js';
import { stats, showRecord, SEAT_COUNTS, LONG_SHOW } from '../src/game/stats.js';
import { analytics, bugReport } from '../src/game/port.js';
import * as S from '../src/kit/stats-store.js';
import * as V from '../src/kit/stats-view.js';

const { check, done } = suite('stats-game');

const blank = () => Object.fromEntries(SEAT_COUNTS.map(([key]) => [key, 0]));
const isCatFace = (f) => f.startsWith('cat-');

/** Plays a whole game and counts it from outside. */
function play(seed, levels, rules = {}) {
  const n = levels.length;
  const started = E.startGame({ seed, players: n, rules });
  const { state } = started;
  const rngs = levels.map((_, s) => E.makeRng(`${seed}-${s}`));
  const shows = [];
  let now = { turns: 0, rounds: 0, seats: Array.from({ length: n }, blank) };
  let midGame = null;
  let turn = 0;
  while (state.phase !== 'over') {
    if (++turn > 5000) throw new Error(`no end (seed ${seed})`);
    const seat = state.toAct;
    const action = getBot(levels[seat]).chooseAction(E.viewFor(state, seat), rngs[seat], { expired: () => false });
    // what the actor does, read before it is done
    const mine = now.seats[seat];
    if (action.type === 'enter') {
      const breed = E.breedOf(action.up[0]);
      const lie = action.down.some((c) => E.breedOf(c) !== breed);
      mine.turns++; mine.entries++; mine.lies += lie ? 1 : 0; mine.cats_in += action.down.filter(E.isCat).length;
      now.turns++;
    }
    const claimed = state.entry && state.entry.breed;
    const events = E.applyAction(state, action);
    for (const ev of events) {
      const who = now.seats[ev.seat];
      if (ev.type === 'card-taken') {
        const note = E.privateOf(state, ev.seat, ev.seq)?.note;
        who.turns++;
        now.turns++;
        who[ev.onlyCats ? 'forced_takes' : ev.from === 'entry' ? 'takes_entry' : 'takes_centre']++;
        if (ev.from === 'entry' && note && (isCatFace(note.faces[0]) || E.faceInfo(note.faces[0]).breed !== claimed)) who.takes_wrong++;
        if (note && isCatFace(note.faces[0])) who.cats_taken++;
      } else if (ev.type === 'judge-called') {
        who.turns++; who.calls++;
        now.turns++;
      } else if (ev.type === 'verdict' && ev.lie) {
        now.seats[ev.winner].calls_right++;
        now.seats[ev.loser].caught++;
      } else if (ev.type === 'card-given') {
        who.gifts++;
        const note = E.privateOf(state, ev.seat, ev.seq)?.note;
        if (note && isCatFace(note.faces[0])) who.cats_given++;
      } else if (ev.type === 'round-ended') {
        now.rounds++;
      } else if (ev.type === 'show-ended') {
        shows.push(now);
        now = { turns: 0, rounds: 0, seats: Array.from({ length: n }, blank) };
      }
    }
    if (!midGame && state.showsFinished.some((x) => x) && state.phase !== 'over') midGame = E.cloneState(state);
  }
  return { state, shows, midGame };
}

const MIXES = [
  ['easy', 'easy'], ['medium', 'medium'], ['medium', 'easy'],
  ['easy', 'medium', 'easy'], ['medium', 'medium', 'medium'],
  ['medium', 'easy', 'medium', 'easy'], ['easy', 'medium', 'easy', 'medium', 'easy'],
];
const games = [];
for (let seed = 1; seed <= 8; seed++) for (const levels of MIXES) games.push({ seed, levels, ...play(seed, levels, seed === 8 ? { TAKE_OUT: 'no' } : {}) });

// ---------- the record agrees with the count ----------
{
  let bad = '';
  const totals = blank();
  for (const g of games) {
    const rec = stats.recordFields(g.state, g.state.result);
    const at = `seed ${g.seed}, ${g.levels.join('/')}`;
    if (rec.hand_log.length !== g.shows.length || rec.hands !== g.shows.length) bad ||= `${at}: ${rec.hand_log.length} shows recorded, ${g.shows.length} counted`;
    rec.hand_log.forEach((h, i) => {
      const mine = g.shows[i];
      if (h.turns !== mine.turns) bad ||= `${at} show ${i + 1}: turns ${h.turns}, counted ${mine.turns}`;
      if (h.rounds !== mine.rounds) bad ||= `${at} show ${i + 1}: rounds ${h.rounds}, counted ${mine.rounds}`;
      h.seats.forEach((x, s) => {
        for (const [key] of SEAT_COUNTS) {
          totals[key] += x[key];
          if (x[key] !== mine.seats[s][key]) bad ||= `${at} show ${i + 1} seat ${s + 1}: ${key} ${x[key]}, counted ${mine.seats[s][key]}`;
        }
        if (x.turns !== x.entries + x.takes_entry + x.takes_centre + x.forced_takes + x.calls) bad ||= `${at}: the choices don't add up to the turns`;
      });
    });
    if (rec.tricks !== g.shows.reduce((t, x) => t + x.rounds, 0)) bad ||= `${at}: rounds in all`;
  }
  check(`the record's counts equal a count made from outside (${games.length} games)`, !bad, bad);
  check('every count happened at least once, so none is checked against nothing', ['turns', 'entries', 'lies', 'caught', 'cats_in', 'takes_entry', 'takes_wrong', 'takes_centre', 'cats_taken', 'calls', 'calls_right', 'gifts', 'cats_given'].every((k) => totals[k] > 0), JSON.stringify(totals));
  check('a show record holds counts and no card', !/[dc]-\d/.test(JSON.stringify(games[0].state.handLog.map(showRecord))));
}

// ---------- the store, the CSV, the sums and the screen ----------
{
  const fake = new Map();
  const storage = { getItem: (k) => fake.get(k) ?? null, setItem: (k, v) => fake.set(k, v), removeItem: (k) => fake.delete(k) };
  const store = S.createStatsStore(() => storage);
  const recorder = S.createRecorder(store, () => 0);
  games.forEach((g, i) => {
    const person = i % 2 === 0;
    recorder.gameEnd({ state: g.state, seed: g.seed, seats: g.levels.map((type, s) => ({ type: person && s === 0 ? 'human' : type, name: '' })) });
  });
  const saved = store.load().games;
  check('every game is stored and read back', saved.length === games.length);
  const csv = S.toCsv(saved).trim().split('\n').map((l) => l.split(','));
  const col = (name) => csv[0].indexOf(name);
  check('the CSV has one field per column and no undefined', csv.every((r) => r.length === csv[0].length) && !/undefined|NaN/.test(S.toCsv(saved)));
  check('the CSV cells hold the counts, a show a bar', csv[1][col('seat_lies')] === saved[0].hand_log.map((h) => h.seats.map((x) => x.lies).join(' ')).join('|'), csv[1][col('seat_lies')]);

  const sum = S.summarise(saved).all.sums;
  let bad = '';
  for (const n of [2, 3, 4, 5]) {
    const of = saved.map((r, i) => ({ r, g: games[i] })).filter((x) => x.r.players === n);
    for (const table of ['with', 'bots']) {
      const these = of.filter((x) => x.r.seats.some((s) => s.type === 'human') === (table === 'with'));
      if (!these.length) continue;
      const shows = these.flatMap((x) => x.g.shows);
      const want = {
        games: these.length, shows: shows.length, show_turns: shows.reduce((t, x) => t + x.turns, 0),
        long: shows.filter((x) => x.turns > LONG_SHOW).length, one_show: these.filter((x) => x.g.shows.length === 1).length,
        calls: shows.flatMap((x) => x.seats).reduce((t, x) => t + x.calls, 0), lies: shows.flatMap((x) => x.seats).reduce((t, x) => t + x.lies, 0),
      };
      for (const [k, v] of Object.entries(want)) if ((sum[`${n}.${table}.${k}`] || 0) !== v) bad ||= `${n} players, ${table}: ${k} ${sum[`${n}.${table}.${k}`]}, counted ${v}`;
    }
    for (const kind of ['human', 'easy', 'medium']) {
      let calls = 0;
      for (const { r, g } of of) r.seats.forEach((s, i) => { if (S.seatKind(s) === kind) calls += g.shows.reduce((t, x) => t + x.seats[i].calls, 0); });
      if ((sum[`${n}.${kind}.calls`] || 0) !== calls) bad ||= `${n} players, ${kind}: calls ${sum[`${n}.${kind}.calls`]}, counted ${calls}`;
    }
  }
  check('the sums behind the screen equal the count, people and bots apart, by player count', !bad, bad);

  const html = V.statsHtml({ games: saved });
  check('the screen has its section, a set of tables for each player count, and nothing undefined',
    html.includes('What to watch: lies, calls and cats') && [2, 3, 4, 5].every((n) => html.includes(`${n} players: lies and calls`)) && !/undefined|NaN|\[object/.test(html));
  const v = (k) => sum[`4.with.${k}`];
  check('the screen prints the figure it counted', html.includes(`(${v('calls_right')} of ${v('calls')})`), `${v('calls_right')} of ${v('calls')}`);
  check('a player count nobody has played has no table', !V.statsHtml({ games: saved.filter((r) => r.players === 2) }).includes('3 players: cats'));
}

// ---------- a game still being played tells nobody who lied ----------
{
  const mids = games.filter((g) => g.midGame);
  check('there are games stopped half way, with a show behind them', mids.length > 3);
  const open = mids.every(({ midGame }) => [...midGame.hands.keys()].every((s) => !/"(lies|caught|catsIn|stats)"/.test(JSON.stringify(E.viewFor(midGame, s))))
    && !/"(lies|caught|catsIn|stats)"/.test(JSON.stringify(E.publicView(midGame))));
  check('no view, and so no bug report, holds what a seat did in an earlier show', open);
  check('a report is the view of the seat on show', bugReport.seatView === true);
  const g = E.startGame({ seed: 3, players: 3 });
  const logged = [];
  for (let t = 0; t < 400 && g.state.phase !== 'over'; t++) {
    const seat = g.state.toAct;
    for (const ev of E.applyAction(g.state, getBot('medium').chooseAction(E.viewFor(g.state, seat), E.makeRng(`r${t}`), { expired: () => false }))) logged.push(bugReport.actionEntry(ev, () => 'medium'));
  }
  check('the report\'s action log holds no card id, no hidden figure and no count', logged.some(Boolean) && !/"[dc]-\d|"(stats|lies|caught)"/.test(JSON.stringify(logged)));
}

check('the analytics send the shared parameters only: the game adds none', Array.isArray(analytics.params) && analytics.params.length === 0 && !analytics.gameEnd && !analytics.startParams && !analytics.handEnd);

done();

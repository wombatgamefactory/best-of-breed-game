// stats.js - this game's stats spec (the port's `stats`): the stored record's own fields, the CSV columns, the summary sums
// and its own section of the stats screen. It works nothing out about the rules: every figure comes from the counts the engine
// keeps for each show in state.handLog. A record is written only when a game is over, so nothing here can say who lied in a
// game that is still being played.
//
// Once the game is public the record's key order and the CSV header stay as they are: a changed one would split every player's
// saved results.

import { resultFields, RESULT_COLUMNS, seatKind, scoresCell, joinCell } from '../kit/stats-fields.js';

const KINDS = ['human', 'easy', 'medium', 'hard'];
const KIND_LABELS = { human: 'People', easy: 'Easy bot', medium: 'Medium bot', hard: 'Hard bot' };
const PLAYER_COUNTS = [2, 3, 4, 5];
/** A show that takes more turns than this has dragged. */
export const LONG_SHOW = 40;
/** Games with at least one person, and games between bots alone. */
const TABLES = [['with', 'Games with a person'], ['bots', 'Bots only']];

/** The record's name for each count, and the engine's. */
export const SEAT_COUNTS = [
  ['turns', 'turns'], ['entries', 'entries'], ['lies', 'lies'], ['caught', 'caught'], ['cats_in', 'catsIn'],
  ['takes_entry', 'takesEntry'], ['takes_wrong', 'takesWrong'], ['takes_centre', 'takesCentre'], ['forced_takes', 'forcedTakes'], ['cats_taken', 'catsTaken'],
  ['calls', 'calls'], ['calls_right', 'callsRight'], ['gifts', 'gifts'], ['cats_given', 'catsGiven'],
];

/** One show from a state.handLog entry. */
export function showRecord(h) {
  return {
    turns: h.turns,
    rounds: h.tricks.length,
    finished: h.finished,
    how: h.how,
    seats: h.stats.map((x) => Object.fromEntries(SEAT_COUNTS.map(([key, from]) => [key, x[from]]))),
  };
}

export function recordFields(state, result) {
  return {
    hand_scores: state.handLog.map((h) => [...h.scores]),
    totals: [...result.totals],
    ...resultFields(result, 'finished'),
    hands: state.handLog.length, // a "hand" is a show
    tricks: state.measures.tricks, // rounds
    hand_log: state.handLog.map(showRecord),
  };
}

/** What one game adds to the summary. Keys are `<players>.<table>.<count>` and `<players>.<seat kind>.<count>`. */
export function sums(r) {
  const out = {};
  const add = (key, v) => { out[key] = (out[key] || 0) + v; };
  const n = r.players;
  const kinds = r.seats.map(seatKind);
  const table = `${n}.${kinds.includes('human') ? 'with' : 'bots'}`;
  add(`${table}.games`, 1);
  add(`${table}.seconds`, r.seconds || 0);
  if (r.hand_log.length === 1) add(`${table}.one_show`, 1);
  for (const show of r.hand_log) {
    add(`${table}.shows`, 1);
    add(`${table}.show_turns`, show.turns);
    add(`${table}.rounds`, show.rounds);
    if (show.turns > LONG_SHOW) add(`${table}.long`, 1);
    show.seats.forEach((x, i) => {
      add(`${n}.${kinds[i]}.shows`, 1);
      for (const [key] of SEAT_COUNTS) {
        add(`${table}.${key}`, x[key]);
        add(`${n}.${kinds[i]}.${key}`, x[key]);
      }
    });
  }
  return out;
}

const row = (label, cells) => `<tr><th scope="row">${label}</th>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;

/** The four tables for one player count. */
function countHtml(n, a, h) {
  const v = (k) => a.sums[`${n}.${k}`] || 0;
  const share = (of, whole) => `${h.pct(of, whole)} <span class="st__muted">(${of} of ${whole})</span>`;
  const tables = TABLES.filter(([t]) => v(`${t}.games`));
  const line = (label, cell) => row(label, tables.map(([t]) => cell((k) => v(`${t}.${k}`), t)));
  const whole = [
    line('Games', (w) => `${w('games')}${h.small(w('games'))}`),
    line('Shows a game', (w) => h.per(w('shows'), w('games'))),
    line('Games over after one show', (w) => share(w('one_show'), w('games'))),
    line('Turns a show', (w) => h.per(w('show_turns'), w('shows'))),
    line(`Shows over ${LONG_SHOW} turns`, (w) => share(w('long'), w('shows'))),
    line('Rounds a show', (w) => h.per(w('rounds'), w('shows'))),
    line('Minutes a show', (w, t) => (t === 'with' ? h.per(w('seconds') / 60, w('shows')) : '-')),
    line('Entries where the judge was called', (w) => share(w('calls'), w('entries'))),
    line('Calls that caught a lie', (w) => share(w('calls_right'), w('calls'))),
    line('Entries that were lies', (w) => share(w('lies'), w('entries'))),
    line('Cards taken from an entry that were the wrong breed, or a cat', (w) => share(w('takes_wrong'), w('takes_entry'))),
    line('Cards taken that came from an entry', (w) => share(w('takes_entry'), w('takes_entry') + w('takes_centre') + w('forced_takes'))),
  ];

  const kinds = KINDS.filter((k) => v(`${k}.shows`));
  const byKind = (cells) => kinds.map((k) => row(KIND_LABELS[k], cells((key) => v(`${k}.${key}`))));
  const choices = byKind((c) => [
    `${c('turns')}${h.small(v(`with.games`) + v(`bots.games`))}`,
    h.pct(c('entries'), c('turns')),
    h.pct(c('takes_entry'), c('turns')),
    h.pct(c('takes_centre') + c('forced_takes'), c('turns')),
    h.pct(c('calls'), c('turns')),
  ]);
  const lies = byKind((c) => [
    c('entries'),
    share(c('lies'), c('entries')),
    share(c('lies') - c('caught'), c('lies')),
    c('calls'),
    share(c('calls_right'), c('calls')),
  ]);
  const cats = byKind((c) => [
    c('shows'),
    h.per(c('cats_in'), c('shows')),
    h.per(c('cats_taken'), c('shows')),
    h.per(c('cats_given'), c('shows')),
  ]);

  return `<h4>${n} players: the whole table</h4>
    <p class="st__muted">Everybody at the table counted together. Minutes run from the first deal to the end, pauses and all.</p>
    ${h.table(['Measure', ...tables.map(([, label]) => label)], whole)}
    <h4>${n} players: what each player chose</h4>
    <p class="st__muted">Shares of turns. Choosing the card to give after a call is not counted as a turn.</p>
    ${h.table(['Player', 'Turns', 'Put an entry in', 'Took a hidden card', 'Took a new card', 'Called the judge'], choices)}
    <h4>${n} players: lies and calls</h4>
    <p class="st__muted">A lie got away if the judge was never called on it.</p>
    ${h.table(['Player', 'Entries', 'Were lies', 'Lies that got away', 'Calls', 'Calls that caught a lie'], lies)}
    <h4>${n} players: cats</h4>
    <p class="st__muted">Cats a player, each show.</p>
    ${h.table(['Player', 'Shows played', 'Hidden in entries', 'Picked up by taking', 'Given away after a call'], cats)}`;
}

function sectionHtml(s, h) {
  return PLAYER_COUNTS.filter((n) => TABLES.some(([t]) => s.all.sums[`${n}.${t}.games`])).map((n) => countHtml(n, s.all, h)).join('\n');
}

export const stats = {
  keys: { scores: 'hand_scores', deals: 'hands' },

  recordFields,

  isRecord: (r) => Array.isArray(r.hand_log) && r.hand_log.every((x) => x && Array.isArray(x.seats) && x.seats.length === r.players),

  lead: (s, h) => `Average points a show <b>${h.num(s.avgScorePerDeal)}</b>, average winning margin <b>${h.num(s.avgMargin)}</b>. The lowest total wins.`,

  csvColumns: [
    ['hands', (r) => r.hands],
    ['hand_scores', (r) => scoresCell(r.hand_scores)],
    ['totals', (r) => joinCell(r.totals)],
    ...RESULT_COLUMNS,
    ['tricks', (r) => r.tricks],
    ['show_turns', (r) => joinCell(r.hand_log.map((x) => x.turns))],
    ['show_rounds', (r) => joinCell(r.hand_log.map((x) => x.rounds))],
    ['finished_by', (r) => joinCell(r.hand_log.map((x) => x.finished + 1))],
    ['finished_how', (r) => joinCell(r.hand_log.map((x) => x.how))],
    ...SEAT_COUNTS.map(([key]) => [`seat_${key}`, (r) => scoresCell(r.hand_log.map((x) => x.seats.map((c) => c[key])))]),
  ],

  tiebreak: { rule: 'There is no tiebreak: players level on the lowest total share the win.' },

  sums,

  section: { title: 'What to watch: lies, calls and cats', html: sectionHtml },
};

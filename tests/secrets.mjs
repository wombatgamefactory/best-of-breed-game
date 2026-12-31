// secrets.mjs - whole random games, and who may know what. Rules R16 and R17, and D6 to D8 (every round, show and game ends).
//
//   node tests/secrets.mjs                a routine run, well under a minute
//   node tests/secrets.mjs --games 4000   more random games
//
// 1. Random games at 2 to 5 players and under every switch: every card in one place, every game ends, no event names a card, what
//    recall() is sure of is true, and no view tells a secret. A view is held to two tests: it holds no id but its seat's own cards',
//    and it does not change when every card the seat can't see is dealt differently (lib.mjs viewLeak).
// 2. The same tests must FAIL on leaks planted on purpose, or they prove nothing.
// 3. Two games alike but for a hidden card tell the table exactly the same story.
// 4. The page: live screens, playback frames, the pass-and-play device in the wrong hands, and the bug report.

import { startGame, applyAction, viewFor, describeEvent, privateOf, makeRng, cardFace, isCat } from '../src/engine/index.js';
import { game } from '../src/kit/adapter.js';
import { buildReport, logActionEvent, _resetLogs } from '../src/kit/bug-report.js';
import { suite, same, id, enter, TAKE, CENTRE, CALL, give, position, viewLeak, idsNotFor, idIn } from './lib.mjs';
import { playGame, RULE_SETS } from './sim.mjs';
import { watchGame, screenLeak, frameLeak, screenText } from './screen-lib.mjs';

const { check, done } = suite('secrets');
const at = process.argv.indexOf('--games');
const GAMES = at < 0 ? 288 : Number(process.argv[at + 1]);

// ---------- 1. random games ----------
{
  const each = Math.max(1, Math.round(GAMES / RULE_SETS.length / 4));
  let played = 0;
  for (const rules of RULE_SETS) {
    let first = null; let turns = 0;
    for (const players of [2, 3, 4, 5]) {
      for (let i = 0; i < each; i++) {
        const g = playGame({ players, rules, seed: `secrets-${JSON.stringify(rules)}-${i}` });
        played++; turns += g.turns;
        first ||= g.problem;
      }
    }
    check(`${JSON.stringify(rules)}: ${each * 4} random games end, keep every card in one place and tell no secret (${turns} decisions)`, first === null, first || '');
  }
  console.log(`  ${played} random games`);
}

// ---------- 2. planted leaks ----------
{
  const g = position({ hands: ['P P2 K', 'W W2 D', 'S S2 S3'], centre: 'O' });
  applyAction(g, enter('P', 'P2 K'));
  applyAction(g, TAKE);
  const rng = makeRng(5);
  check('an honest view passes', [0, 1, 2].every((s) => viewLeak(g, s, rng) === null));
  const plant = (label, seat, change) => check(`planted leak found: ${label}`, Array.from({ length: 20 }, () => viewLeak(g, seat, rng, (st, s) => { const v = viewFor(st, s); change(v, st); return v; })).some(Boolean)); // a few deals: one may happen to look alike
  plant('the hidden card’s id', 2, (v, st) => { v.entry.down = st.entry.down; });
  plant('the hidden card’s face', 2, (v, st) => { v.entry.peek = st.entry.down.map(cardFace); });
  plant('only that there is a cat among them', 2, (v, st) => { v.entry.lie = st.entry.down.some(isCat); });
  plant('the next card of the rescue centre', 0, (v, st) => { v.next = cardFace(st.centre.at(-1)); });
  plant('how many cats a rival holds', 0, (v, st) => { v.cats = st.hands.map((h) => h.filter(isCat).length); });
  plant('a rival’s hand in another order', 0, (v, st) => { v.order = st.hands[1].map((c) => c.length + Number(c[2])); });
  plant('another seat’s notes', 2, (v, st) => { v.notes = st.notes[1]; });
  plant('the id of a card on show', 1, (v, st) => { v.entry.shown = st.entry.up; });
}

// ---------- 3. two games alike but for a hidden card ----------
{
  const names = ['Charles', 'Loretta', 'Jean', 'Alan'];
  const story = (evs) => JSON.stringify([evs, evs.map((e) => describeEvent(e, names))]);
  const hands = ['P P2 K W3 G', 'W W2 D', 'S S2 S3', 'B B2'];
  const entered = ['P2', 'K', 'W3', 'G'].map((down) => { const g = position({ hands }); return story(applyAction(g, enter('P', down))); });
  check('an entry tells the same story whatever is hidden', new Set(entered).size === 1);
  const taken = ['P2', 'K', 'G'].map((down) => { const g = position({ hands }); applyAction(g, enter('P', down)); return story(applyAction(g, TAKE)); });
  check('so does taking the hidden card', new Set(taken).size === 1);
  const drawn = ['K5', 'O'].map((centre) => { const g = position({ hands, centre }); applyAction(g, enter('P', 'P2')); return story(applyAction(g, CENTRE)); });
  check('and a card from the rescue centre', new Set(drawn).size === 1);
  const gifts = ['W', 'W2', 'D'].map((card) => { const g = position({ hands }); applyAction(g, enter('P', 'K')); applyAction(g, CALL); return story(applyAction(g, give(card))); });
  check('and the card given after a call', new Set(gifts).size === 1);
  const built = position({ hands });
  const steps = [{ type: 'play', card: id('K') }, { type: 'play', card: id('P') }, { type: 'putBack', card: id('K') }, { type: 'play', card: id('P2') }].flatMap((a) => applyAction(built, a));
  const direct = position({ hands });
  check('building tells only that something was picked, and no number in the story shows how long it took', steps.every((e) => ['build-changed', 'next-turn'].includes(e.type) && !idIn(e)) && story(applyAction(built, { type: 'commit' })) === story(applyAction(direct, enter('P', 'P2'))));
  const mid = position({ hands });
  const before = JSON.stringify(viewFor(mid, 1));
  applyAction(mid, { type: 'play', card: id('K') });
  check('a build changes nothing in anybody else’s view', JSON.stringify(viewFor(mid, 1)) === before);
  const g = position({ hands, centre: 'K5' });
  applyAction(g, enter('P', 'P2'));
  const ev = applyAction(g, TAKE).find((e) => e.type === 'card-taken');
  check('what an event meant goes to the two seats it concerns, and to nobody else', privateOf(g, 1, ev.seq).note.type === 'took' && privateOf(g, 0, ev.seq).note.type === 'lost' && privateOf(g, 2, ev.seq) === null && privateOf(g, 3, ev.seq) === null);
  const text = JSON.stringify(startGame({ seed: 3, players: 4 }).events);
  check('the deal tells nothing', idIn(text) === null && !/dog-|cat-/.test(text));
}

// ---------- 4. the page ----------
{
  let frames = 0; let screens = 0; let notes = 0; let first = null;
  const { ui } = game();
  for (let k = 0; k < 24; k++) {
    const players = 2 + (k % 4);
    const humans = k % 3 === 0 ? [0] : Array.from({ length: players }, (_, i) => i).filter((i) => k % 3 === 1 || i !== 1 || players === 2);
    const r = watchGame({ players, humans, seed: `page-${k}`, rules: RULE_SETS[k % RULE_SETS.length] });
    frames += r.frames; screens += r.screens; notes += r.notes;
    first ||= r.problem;
  }
  check(`24 games on screen, one person or several: ${screens} live screens and ${frames} frames tell no secret`, first === null && screens > 300 && frames > 2000 && notes > 50, first || `${screens} ${frames} ${notes}`);

  // pass and play: seat 1 holds the device and takes a card; the next person must not get the note
  const g = position({ hands: ['P P2 K', 'W W2 D', 'S S2 S3'] });
  applyAction(g, enter('P', 'K'));
  const ctl = (viewer) => ({ state: g, names: ['A', 'B', 'C'], seats: [0, 1, 2].map(() => ({ type: 'human' })), humanSeats: [0, 1, 2], shownSeat: () => viewer, isHumanTurn: () => true, view: (s) => viewFor(g, s), blockReason: () => null });
  const board = ui.boardFromState(g, [0, 1, 2]);
  const evs = applyAction(g, TAKE);
  const noteFor = (viewer) => ui.buildFrames(board, evs, ctl(viewer)).map((f) => f.board.note).find(Boolean) || null;
  check('a taken card is told to the person with the device: the taker, or the owner in words of their own', noteFor(1).note.type === 'took' && noteFor(0).note.type === 'lost' && noteFor(2) === null && noteFor(null) === null);
  const wrong = ui.buildFrames(board, evs, ctl(1)).find((f) => f.board.note);
  check('planted: the taker’s note played to another seat is found', frameLeak(ctl(2), wrong, 2) !== null && frameLeak(ctl(1), wrong, 1) === null);
  check('planted: a hidden card in the markup is found', screenLeak(ctl(2), makeRng(1), [], (vm) => `${screenText(vm)}<i data-card="${id('P')}">`) !== null);
  const g2 = position({ hands: ['P P2 K', 'W W2 D', 'S S2 S3'] });
  applyAction(g2, enter('P', 'K'));
  const live = { ...ctl(1), state: g2, view: (s) => viewFor(g2, s) };
  check('planted: a word that depends on the hidden card is found', screenLeak(live, makeRng(1)) === null && screenLeak(live, makeRng(1), [], (vm, st) => `${screenText(vm)}${st.entry.down.some(isCat)}`) !== null);
}
{
  // the bug report of a game in progress: the seat's own view, and a log of public events
  let bad = null; let reports = 0; let kinds = new Set();
  for (let k = 0; k < 6; k++) {
    _resetLogs();
    const humans = k % 2 ? [0, 1] : [0];
    watchGame({
      players: 3, humans, seed: `report-${k}`,
      on: {
        frame: (f, c) => { if (c.logged !== c.lastEvents) { c.logged = c.lastEvents; for (const ev of c.lastEvents) logActionEvent(ev, (s) => c.seats[s].type); } },
        screen: (c) => {
          const rep = buildReport({ ctl: c, screen: 'game' }, {});
          const text = JSON.stringify(rep);
          reports++;
          for (const e of rep.actionLog) kinds.add(e.kind);
          const leak = idsNotFor(c.state, c.shownSeat()).find((x) => text.includes(`"${x}"`));
          if (leak && !bad) bad = `${leak} in the report of seat ${c.shownSeat()}`;
          if (!same(rep.game && rep.game.hand, c.view(c.shownSeat()).hand) && !bad) bad = 'the report has the wrong view';
        },
      },
    });
  }
  check(`the bug report in the middle of a game holds only its seat's view (${reports} reports)`, bad === null && reports > 60 && kinds.has('entry-made') && kinds.has('card-taken') && !kinds.has('build-changed'), bad || [...kinds].join());
}
done();

// ui-game.mjs - the game's own screens, in Node: what the build area says, the two big choices, the judge's reveal, what only
// one player knows, the switches, and what may never be drawn (with planted leaks the checks must catch).
// The kit's ui-node covers the shell; secrets.mjs plays whole games through the page. Run: node tests/ui-game.mjs

import { viewFor, applyAction, getPlayBlockReason, makeRng, cardFace } from '../src/engine/index.js';
import { game } from '../src/kit/adapter.js';
import { makeVm } from '../src/kit/viewmodel.js';
import { howToPlayHtml } from '../src/ui/landing.js';
import { lieWords, verdictTitle, takeText, callText, buildTruth } from '../src/ui/text.js';
import { previewCard } from '../src/ui/preview.js';
import { suite, id, enter, give, TAKE, CENTRE, CALL, position } from './lib.mjs';
import { screenLeak, frameLeak } from './screen-lib.mjs';

const { check, done } = suite('ui-game');
const G = game();
const NAMES = ['Charles', 'Loretta', 'Jean', 'Alan'];
const flags = (o = {}) => ({ selected: null, preview: null, note: '', panels: {}, frame: null, modal: null, endClosed: false, options: {}, ...o });

/** The controller as the view-model reads it, over a state made by hand. `viewer` has the device. */
const ctlOf = (state, viewer, humans = state.hands.map((_, s) => s)) => ({
  state, names: NAMES.slice(0, state.n), seats: state.hands.map((_, s) => ({ type: humans.includes(s) ? 'human' : 'easy' })), humanSeats: humans,
  shownSeat: () => viewer, isHumanTurn: () => humans.includes(state.toAct), view: (s) => viewFor(state, s), blockReason: (card, s) => getPlayBlockReason(state, s, card),
});
const drawVm = (vm) => G.ui.tableHtml(vm) + G.ui.handBoxHtml(vm) + G.ui.sideHtml(vm);
const screen = (state, viewer = state.toAct, humans, extra = {}) => {
  const ctl = ctlOf(state, viewer, humans);
  return drawVm(makeVm({ ctl, ui: flags(extra), board: G.ui.boardFromState(state, ctl.humanSeats), log: [] }));
};
const text = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');
const decisions = (html) => [...html.matchAll(/data-decision="([^"]*)"( disabled)?/g)].map((m) => ({ action: JSON.parse(m[1].replace(/&quot;/g, '"')), off: !!m[2] }));
const offered = (html, type) => decisions(html).filter((d) => d.action.type === type);

/** Every frame of one action as the page would draw it for `viewer`, and the state after it. */
function play(state, action, viewer, humans) {
  const ctl = ctlOf(state, viewer, humans);
  let board = G.ui.boardFromState(state, ctl.humanSeats);
  const events = applyAction(state, action);
  const frames = G.ui.buildFrames(board, events, ctl);
  const log = [];
  const html = frames.map((f) => {
    if (f.log) log.push({ text: f.log, kind: 'info' });
    return drawVm(makeVm({ ctl, ui: flags({ frame: f }), board: f.board, log }));
  });
  return { events, frames, html, ctl };
}

// ---------- building ----------
{
  const g = position({ hands: ['P P2 P3 K W', 'W2 D D2', 'S S2 S3'] });
  applyAction(g, enter('W', ''));
  const h = () => screen(g, 1);
  check('with no card picked the build area says what would beat the entry', /tap cards to build a better entry/i.test(text(h())) && /You need more than one card/.test(text(h())));
  applyAction(g, { type: 'play', card: id('D') });
  check('one dog picked: what will be claimed, and that nobody can doubt it', /You will say: one Dalmatian\./.test(text(h())) && /nobody can doubt it/.test(text(h())) && offered(h(), 'commit')[0].off === false);
  const g2 = position({ hands: ['P P2 P3 K W', 'D D2 W2', 'S S2 S3'] });
  applyAction(g2, { type: 'play', card: id('P') });
  applyAction(g2, { type: 'play', card: id('K') });
  let html = screen(g2);
  check('a cat picked behind a poodle: a lie, in words', /You will say: two poodles\./.test(text(html)) && /That is a lie: one is a cat\./.test(text(html)));
  check('a hidden card in the build says Hidden; the face-up one says Face up', />Hidden</.test(html) && />Face up</.test(html));
  check('each picked card can be put back, and the pair is offered to enter', offered(html, 'putBack').length === 3 && offered(html, 'commit')[0].off === false && /Enter: two poodles/.test(text(html)));
  applyAction(g2, { type: 'play', card: id('P2') });
  html = screen(g2);
  check('a second poodle goes face up and offers to be hidden', offered(html, 'turn').some((d) => d.action.card === id('P2')) && /You will say: three poodles\./.test(text(html)));
  const g3 = position({ hands: ['P P2 P3 K W', 'D D2 W2', 'S S2 S3'] });
  applyAction(g3, enter('P', 'P2'));
  applyAction(g3, { type: 'play', card: id('W2') });
  applyAction(g3, { type: 'play', card: id('D') });
  html = screen(g3, 1);
  check('a build that does not beat the entry: the button is off and the page says what is missing', offered(html, 'commit')[0].off && /class="build__problem"/.test(html), text(html).slice(0, 400));
  check('two wrong cards of one kind', lieWords(['c-1', 'c-2']) === 'two are cats' && lieWords(['c-1', 'd-1-a']) === 'one is a cat and one is a chihuahua' && buildTruth({ claim: { count: 2, up: 1 }, lie: false }) === 'That is the truth.');
}
{ // nothing in the hand can beat it
  const g = position({ hands: ['G G2 K', 'C W', 'P P2 P3'] });
  applyAction(g, enter('G', 'G2'));
  const html = screen(g, 1);
  check('an entry nothing can beat says so, and take and call stay open', /can’t be beaten from your cards/.test(text(html)) && offered(html, 'take').every((d) => !d.off) && offered(html, 'call')[0].off === false);
  check('and the dimmed cards say why', /class="card is-blocked"[^>]*title="Nothing you hold can beat/.test(html));
}
{ // a leader with only cats
  const g = position({ hands: ['K K2', 'C W S', 'P P2 P3'], manual: [0] });
  const html = screen(g, 0);
  check('a leader with only cats is told to take from the rescue centre, and can', /hold only cats/.test(text(html)) && offered(html, 'take').some((d) => d.action.from === 'centre' && !d.off));
}

// ---------- the two choices say what they will do ----------
{
  const board = { out: [false, false, false, false], counts: [3, 3, 3, 3], entry: { seat: 0, count: 3 } };
  check('taking says you sit out', takeText(board, 1, NAMES, true, 'entry') === 'Then you sit out this round.');
  check('the last taker ends the round', /ends the round: Charles’s entry gets through\./.test(takeText({ ...board, out: [false, false, true, true] }, 1, NAMES, true, 'centre')));
  check('and may finish the show', /and Charles finishes the show/.test(takeText({ ...board, out: [false, false, true, true], counts: [0, 3, 3, 3] }, 1, NAMES, true, 'centre')));
  check('with "You stay in", taking from the entry says so', takeText(board, 1, NAMES, false, 'entry') === 'You stay in the round.');
  const c = callText(board, 1, NAMES);
  check('calling says what is won and lost', /Charles takes it back, and you give Charles a card\./.test(c.lie) && /You take all 3 cards, plus one from Charles\./.test(c.truth));
}

// ---------- the judge ----------
{
  check('the verdict’s words', verdictTitle({ lie: true, wrong: ['cat-2'] }) === 'It’s a cat!' && verdictTitle({ lie: true, wrong: ['dog-2'] }) === 'Wrong dog!' && verdictTitle({ lie: false, wrong: [] }) === 'It was the truth!' && verdictTitle({ lie: null }) === '');
  const g = position({ hands: ['P P2 W K', 'W2 D D2', 'S S2 S3'] });
  applyAction(g, enter('P', 'W K'));
  const r = play(g, CALL, 1);
  const reveals = r.frames.map((f, i) => [f, r.html[i]]).filter(([f]) => f.kind === 'call' || f.kind === 'reveal' || f.kind === 'verdict');
  check('the hidden cards turn over one at a time', reveals.map(([f]) => f.board.verdict.faces.length).join() === '0,1,2,2');
  check('no verdict before the last card', reveals.slice(0, -1).every(([, h]) => !/class="stamp/.test(h)) && /class="stamp stamp--lie/.test(reveals.at(-1)[1]) && /It’s a cat!/.test(reveals.at(-1)[1]));
  const live = screen(g, g.toAct);
  check('the winner then sees the judged entry and is asked for a card', g.phase === 'give' && /It’s a cat!/.test(live) && /You win! Give Charles one card\./.test(text(live)) && /tap again to give it/.test(text(live)));
  check('and every card in hand is offered', (live.match(/class="card is-legal/g) || []).length === g.hands[1].length);
  const hint = previewCard(structuredClone(g), g.hands[1][0]);
  check('the preview of a gift names who gets it', /^Give Charles this .*tap it again/.test(G.ui.previewText(hint, NAMES)));
}
{ // the truth
  const g = position({ hands: ['P P2 P3', 'W2 D D2', 'S S2 S3'] });
  applyAction(g, enter('P', 'P2'));
  const r = play(g, CALL, 1);
  check('a true entry says so', r.html.some((h) => /class="stamp stamp--truth/.test(h) && /It was the truth!/.test(h)));
}

{ // the cards turning over are on the table, so the two lines under the entry don't read them out
  const g = position({ hands: ['P P2 W K', 'W2 D D2', 'S S2 S3'] });
  applyAction(g, enter('P', 'W K'));
  const r = play(g, CALL, 1);
  const table = r.html.map((h) => h.slice(0, h.indexOf('<div class="handbox')));
  check('no “The hidden card ...” line on the table while the judge is at work, but the log keeps them', table.every((h) => !/The hidden card \(/.test(h)) && r.html.some((h) => /class="log__item[^"]*">The hidden card \(/.test(h)));
  check('a bot’s level is on its seat', /class="seat__level">Easy bot</.test(screen(g, 1, [1])));
}
{ // the totals behind the end-of-show frame include the show just scored
  const g = position({ hands: ['P', 'W2 D D2', 'S S2 S3'] });
  applyAction(g, enter('P', ''));
  applyAction(g, CENTRE);
  const r = play(g, CENTRE, 2);
  const at = r.frames.findIndex((f) => f.kind === 'show-end');
  const event = r.frames[at] && r.frames[at].modal.event;
  const foot = at < 0 ? '' : /<tfoot>.*?<\/tfoot>/.exec(r.html[at])[0];
  check('the points panel shows the new totals while the show-end frame is up', !!event && event.totals.some((t) => t > 0) && text(foot) === ` Total ${event.totals.join(' ')} ` && /<th scope="row">Show 1<\/th>/.test(r.html[at]), text(foot));
}

{ // the last show of a game: the points panel keeps the score to itself until the show-end frame
  const g = position({ hands: ['P P2', 'W2 D D2', 'S S2 S3'], totals: [0, 19, 19] });
  applyAction(g, enter('P', 'P2'));
  const r = play(g, CALL, 1);
  const frames = r.frames.map((f, i) => [f.kind, r.html[i]]);
  const at = frames.findIndex(([k]) => k === 'show-end');
  check('no points for the show before the show-end frame, though the game is already over', g.phase === 'over' && at > 0 && frames.slice(0, at).every(([, h]) => !/<th scope="row">Show 1<\/th><td>\d/.test(h)) && /<th scope="row">Show 1<\/th><td>\d/.test(frames[at][1]), `${g.phase} ${at}`);
}

// ---------- only you know ----------
{
  const g = position({ hands: ['P P2 K', 'W W2 D', 'S S2 S3'] });
  applyAction(g, enter('P', 'K'));
  const taker = play(g, TAKE, 1);
  check('the taker is shown the card at once', taker.html.some((h) => /id="private-note"/.test(h) && /was a cat/.test(h)));
  check('and keeps it on their own screen for the round', /Only you know[\s\S]*was a cat/.test(screen(g, 1, [1])));
  check('nobody else is told', !/was a cat/.test(screen(g, 2, [2])));
  check('the card in hand is marked as taken', /class="card__new">taken</.test(screen(g, 1, [1])));
  check('with nobody at the device nothing private is drawn', !/Only you know|card__new|data-card/.test(screen(g, null)));
}

// ---------- never a hidden card ----------
{
  const onlyOne = (hidden) => { const g = position({ hands: ['P P2 W K G', 'W2 D D2', 'S S2 S3'] }); const r = play(g, enter('P', hidden), 1); return [...r.html, screen(g, 1)].join('\n'); };
  check('an entry looks the same whatever is hidden, frame by frame and live', new Set(['P2', 'K', 'W', 'G'].map(onlyOne)).size === 1);
  const gifts = ['W2', 'D', 'D2'].map((card) => {
    const g = position({ hands: ['P P2 K', 'W2 D D2', 'S S2 S3'] });
    applyAction(g, enter('P', 'K'));
    applyAction(g, CALL);
    const r = play(g, give(card), 2);
    return [...r.html, screen(g, 2)].join('\n');
  });
  check('the card given looks the same to a bystander whichever it is', new Set(gifts).size === 1);
  const centre = ['K5 O', 'O K5'].map((c) => { const g = position({ hands: ['P P2 K', 'W2 D D2', 'S S2 S3'], centre: c }); applyAction(g, enter('P', 'P2')); const r = play(g, CENTRE, 2); return [...r.html, screen(g, 2)].join('\n'); });
  check('a card from the rescue centre looks the same to a bystander', new Set(centre).size === 1);

  // planted leaks: the same checks must catch them
  const g = position({ hands: ['P P2 K', 'W2 D D2', 'S S2 S3'] });
  applyAction(g, enter('P', 'K'));
  const ctl = ctlOf(g, 1);
  const rng = makeRng(3);
  check('an honest screen passes', screenLeak(ctl, rng) === null);
  check('planted: the hidden card’s picture in the markup is caught', screenLeak(ctl, rng, [], (vm, st) => `${drawVm(vm)}<img data-asset="${st.entry.down.map(cardFace)[0]}">`) !== null);
  check('planted: the hidden card’s id is caught', screenLeak(ctl, rng, [], (vm, st) => `${drawVm(vm)}<i data-x="${st.entry.down[0]}">`) !== null);
  const g2 = position({ hands: ['P P2 K', 'W2 D D2', 'S S2 S3'] });
  applyAction(g2, enter('P', 'K'));
  const r = play(g2, TAKE, 1);
  const spoiled = r.frames.find((f) => f.board.note);
  check('planted: the taker’s note in another seat’s replay is caught', !!spoiled && frameLeak(ctlOf(g2, 2), spoiled, 2) !== null);
}

// ---------- the switches change How to play ----------
{
  const std = text(howToPlayHtml(G.engine.DEFAULT_RULES));
  const with_ = (name, value) => text(howToPlayHtml({ ...G.engine.DEFAULT_RULES, [name]: value }));
  check('points for a cat', /3 for each cat/.test(std) && /4 for each cat/.test(with_('CAT_POINTS', '4')));
  check('cats in the deck', /And 8 cats/.test(std) && /And 6 cats/.test(with_('CATS', '6')));
  check('taking from an entry', /Then you are out for the round/.test(std) && /leaves you in the round/.test(with_('TAKE_OUT', 'no')));
  check('dogs dealt', /12 with 2 players/.test(std) && /10 with 2 players/.test(with_('DOGS', 'fewer')));
}
done();

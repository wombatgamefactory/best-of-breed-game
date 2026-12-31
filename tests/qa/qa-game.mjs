// qa-game.mjs - this game's own browser QA scenarios, on the sub-path site: each way of beating an entry, taking the last hidden
// card, a lie that gets away, calling and giving a cat, a leader with only cats, a show ending on a given card, both piles
// empty, every Playtest switch, pass and play with nothing left on show, the bug report and the stats screen. The shell QA is the
// kit's: tests/kit/qa/qa-run.mjs, which runs this file when it has finished (tests/game-support.mjs).
//
// A scenario needs a particular deal, so the page's copy of the port is served with fixed deals passed to the engine (the files in
// the repository are not touched). The same game is played here in Node, move for move, to know what the page should show.
// Run: node tests/qa/qa-game.mjs [--only=<scenario substring>]

import fs from 'node:fs';
import { createQa } from '../kit/qa/qa-lib.mjs';
import * as E from '../../src/engine/index.js';
import { ids, enter, TAKE, CENTRE, CALL, give } from '../lib.mjs';

const qa = await createQa('game');
const { check, scenario, newPage, open, configure, shot } = qa;

const NAMES = ['Charles', 'Loretta', 'Jean', 'Alan'];
const SEED = 5;

/** A page whose games are dealt as `deals` says (engine startGame's own `deals`). */
async function dealt(deals, { w = 1280, h = 800, opts = {} } = {}) {
  const page = await newPage(w, h, opts);
  await page.route('**/src/game/port.js', async (route) => {
    const res = await route.fetch();
    const body = `${await res.text()}\nengine.startGame = (o) => E.startGame({ ...o, deals: ${JSON.stringify(deals)} });\n`;
    await route.fulfill({ response: res, body });
  });
  return page;
}

/** A game of people (pass and play) from fixed deals, on the page and in Node. `hands` as short card lists ('P P2 K'). */
async function table(hands, { rules = {}, leader = 0, centre = [], deals: more = [], page: pageOpts } = {}) {
  const deal = (x) => ({ hands: x.hands.map(ids), leader: x.leader ?? 0, ...(x.centre ? { centre: ids(x.centre) } : {}) });
  const deals = [deal({ hands, leader, centre }), ...more.map(deal)];
  const n = hands.length;
  const page = await dealt(deals, pageOpts);
  await open(page, `seed=${SEED}&botdelay=0`);
  await configure(page, { players: n, types: Array(n).fill('human'), names: NAMES, rules });
  await page.click('#start');
  await page.waitForSelector('.cover, .hand .card');
  const { state } = E.startGame({ seed: SEED, players: n, rules, deals, manualSeats: [...Array(n).keys()] });
  const t = { page, state, covers: 0, bad: '' };
  t.ready = () => ready(t);
  return t;
}

/** What may be on the page while the cover is up: nothing of anybody's. */
async function underCover(t) {
  const found = await t.page.evaluate(() => ({
    drawn: document.querySelectorAll('#app .hand, #app .card, #app .cardimg, #app .table, #app .seat, #app .log__list, #app .build, #app #learned').length,
    ids: (document.getElementById('app').innerHTML.match(/\b(d-[1-8]-[a-e]|c-[1-8])\b/g) || []).join(' '),
    secrets: /Only you know|you hid this/.test(document.getElementById('app').textContent),
    report: [...document.querySelectorAll('#bug-button')].every((b) => b.disabled || b.offsetParent === null),
  }));
  if (found.drawn || found.ids || found.secrets || !found.report) t.bad ||= JSON.stringify(found);
}

/** Waits for the person to act in Node's game, passing covers and Continue on the way. */
async function ready(t) {
  const deadline = Date.now() + 40000;
  while (Date.now() < deadline) {
    const now = await t.page.evaluate(() => ({
      cover: !!document.querySelector('.cover'), cont: !!document.querySelector('#continue'), end: !!document.querySelector('.end--game'),
      mine: !!document.querySelector('.handbox.is-turn'), busy: document.body.dataset.busy === '1',
    }));
    if (now.cover) { await underCover(t); t.covers++; await t.page.click('.cover .btn--primary'); continue; }
    if (now.cont) { await t.page.click('#continue'); continue; }
    if (now.end || (now.mine && !now.busy)) return;
    await t.page.waitForTimeout(15);
  }
  throw new Error('nobody was asked to act');
}

/** The playback of an action is over, or it has stopped at the cover or at a show's end. */
async function settled(page) {
  await page.waitForTimeout(60);
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (await page.evaluate(() => document.body.dataset.busy !== '1' || !!document.querySelector('.cover, #continue'))) return;
    await page.waitForTimeout(20);
  }
  throw new Error('the playback never ended');
}

const decision = (page, action) => page.locator(`[data-action="decide"][data-decision='${JSON.stringify(action)}']`);

/** Does one action with the mouse, as a person would, and in Node. */
async function act(t, action) {
  await ready(t);
  const { page, state } = t;
  if (action.type === 'enter') {
    for (const card of [...action.up, ...action.down]) await page.click(`.hand .card[data-card="${card}"]`);
    for (const card of [...action.up, ...action.down]) {
      const up = await page.locator(`.bslot--full:has([data-decision='${JSON.stringify({ type: 'putBack', card })}'])`).evaluate((e) => e.classList.contains('is-up'));
      if (up !== action.up.includes(card)) await decision(page, { type: 'turn', card }).click();
    }
    await decision(page, { type: 'commit' }).click();
  } else if (action.type === 'give') await page.click(`.hand .card[data-card="${action.card}"]`);
  else await decision(page, action).click();
  E.applyAction(state, action);
  await settled(page);
}

/** The show's end panel, when one is up, is read before Continue is pressed. */
async function endPanel(t) {
  await t.page.waitForSelector('#continue', { timeout: 40000 });
  return (await t.page.textContent('.end')).replace(/\s+/g, ' ');
}
const text = async (page, sel) => ((await page.locator(sel).count()) ? (await page.textContent(sel)).replace(/\s+/g, ' ').trim() : '');
const off = (page, action) => decision(page, action).evaluate((e) => ({ off: e.disabled, why: e.title }));

await scenario('Each way of beating an entry', async () => {
  const t = await table(['W P3 B B2 D D2', 'C K P P2 P4 S', 'P5 S2 S3 D3 D4 O']);
  const claim = async () => { await ready(t); return text(t.page, '#claim'); };
  await act(t, enter('W'));
  await act(t, enter('C', 'K'));
  check('more cards beat fewer', /two chihuahuas/i.test(await claim()), await claim());
  await act(t, enter('P5', 'S2'));
  check('as many cards of a bigger breed beat it', /two poodles/i.test(await claim()), await claim());
  await act(t, enter('P3', 'B B2'));
  check('three cards beat two', /three poodles/i.test(await claim()), await claim());
  await ready(t);
  for (const card of ids('P P2 S')) await t.page.click(`.hand .card[data-card="${card}"]`);
  const same = await off(t.page, { type: 'commit' });
  check('with no more face up than the entry it cannot, and the button says why', same.off && same.why.length > 10, JSON.stringify(same));
  for (const card of ids('P2')) await decision(t.page, { type: 'turn', card }).click();
  const commit = await off(t.page, { type: 'commit' });
  check('as many of the same breed with more face up can be entered', !commit.off, commit.why);
  await decision(t.page, { type: 'commit' }).click();
  E.applyAction(t.state, enter('P P2', 'S'));
  await settled(t.page);
  await ready(t);
  check('the same breed with more face up is on the table', /two face up, one hidden/i.test(await text(t.page, '.entry__sub')) && t.state.entry.up.length === 2, await text(t.page, '.entry'));
  await shot(t.page, 'beaten');
  check('under every cover: nothing of anybody’s', !t.bad, t.bad);
  await t.page.close();
});

await scenario('Taking the last hidden card, and a lie that gets away', async () => {
  const t = await table(['P K D D2', 'C W S B', 'O G C2 W2']);
  await act(t, enter('P', 'K'));
  await act(t, TAKE);
  await ready(t);
  const call = await off(t.page, CALL);
  const take = await off(t.page, TAKE);
  check('with nothing hidden left the judge cannot be called, and the button says why', call.off && call.why.length > 5, JSON.stringify(call));
  check('nor can a hidden card be taken', take.off && take.why.length > 5, JSON.stringify(take));
  check('the third player is not told what was taken', !/was a cat|you took/i.test(await t.page.textContent('.handbox')), await text(t.page, '.handbox'));
  await act(t, CENTRE);
  await ready(t);
  check('the entry gets through, and its owner leads again', t.state.leader === 0 && /you lead/i.test(await text(t.page, '.build')) && /table is clear/i.test(await text(t.page, '.entry')), await text(t.page, '#prompt'));
  check('nobody is told it was a lie', !/It’s a cat|lie/i.test(await text(t.page, '#log')), await text(t.page, '#log'));
  await t.page.close();
});

await scenario('Calling a lie and giving a cat', async () => {
  const t = await table(['P K D D2', 'C K2 S B', 'O G C2 W2']);
  await act(t, enter('P', 'K'));
  await act(t, CALL);
  await ready(t);
  check('the verdict is a cat', /It’s a cat/.test(await text(t.page, '#verdict')), await text(t.page, '#verdict'));
  check('the winner is asked to give a card', t.state.phase === 'give' && /give/i.test(await text(t.page, '.decision.give')));
  await shot(t.page, 'give');
  await act(t, give('K2'));
  await ready(t);
  check('the cat goes to the liar, and the winner leads', t.state.hands[0].includes('c-2') && t.state.leader === 1 && /you lead/i.test(await text(t.page, '.build')), await text(t.page, '#prompt'));
  check('the log never names the card given', !/dressed|a cat to Charles/i.test(await text(t.page, '#log')), await text(t.page, '#log'));
  await t.page.close();
});

await scenario('Calling the truth', async () => {
  const t = await table(['P P2 D D2', 'C K2 S B', 'O G C2 W2']);
  await act(t, enter('P', 'P2'));
  await act(t, CALL);
  await ready(t);
  check('the verdict is the truth, and the owner gives', /It was the truth/.test(await text(t.page, '#verdict')) && t.state.toAct === 0, await text(t.page, '#verdict'));
  await act(t, give('D'));
  await ready(t);
  check('the caller takes the entry and the card, and the owner leads', t.state.hands[1].length === 7 && t.state.leader === 0, `${t.state.hands[1].length}`);
  await t.page.close();
});

await scenario('A leader with only cats', async () => {
  const t = await table(['K K2 K3', 'C W S B', 'O G C2 W2']);
  await ready(t);
  const centre = await off(t.page, CENTRE);
  check('the page says the rescue centre is the only choice', !centre.off && /only cats/i.test(await text(t.page, '#prompt')) && /rescue centre/i.test(await text(t.page, '.build')), await text(t.page, '.build'));
  check('no card in hand can be picked', (await t.page.locator('.hand .card.is-legal').count()) === 0);
  await shot(t.page, 'only-cats');
  await act(t, CENTRE);
  await ready(t);
  check('the next player leads', t.state.toAct === 1 && /you lead/i.test(await text(t.page, '.build')), await text(t.page, '#prompt'));
  await t.page.close();
});

await scenario('A show ending on a given card', async () => {
  const t = await table(['P K D D2', 'C', 'O G C2 W2'], { deals: [{ hands: ['P P2 K D', 'C W S B', 'O G C2 W2'], leader: 1 }] });
  await act(t, enter('P', 'K'));
  await act(t, CALL);
  await act(t, give('C'));
  const panel = await endPanel(t);
  const record = t.state.handLog[0];
  check('the show ends when the last card is given away, and says so', /last card went as a present/.test(panel) && /Loretta got every card into the show/.test(panel), panel.slice(0, 200));
  const shown = await t.page.$$eval('.end .left', (els) => els.map((e) => [e.querySelector('.left__score').textContent, e.querySelector('.left__total').textContent]));
  check('the points are the engine’s', JSON.stringify(shown) === JSON.stringify(record.scores.map((x, s) => [`+${x}`, `${record.totals[s]} in total`])), `${JSON.stringify(record.scores)} ${JSON.stringify(shown)}`);
  check('the next leader is named', new RegExp(`${NAMES[record.nextLeader]} leads? the next show`).test(panel), panel);
  await shot(t.page, 'show-end');
  await t.page.click('#continue');
  await ready(t);
  check('a new show is dealt', t.state.handNo === 1 && /Show 2/.test(await text(t.page, '.status__line')));
  check('the points panel names the target for this many players', new RegExp(`${t.state.params.target} ends it`).test(await text(t.page, '.side')), await text(t.page, '.side summary'));
  await t.page.close();
});

await scenario('Last cards: beating the entry does not stop its owner', async () => {
  const t = await table(['P K', 'C W S B G G2', 'O O2 C2 W2']);
  await act(t, enter('P', 'K'));
  await ready(t);
  check('the warning says that only a call on a lie stops them', /last cards!.*unless the judge is called and finds a lie\. Beating it won’t stop that/i.test(await text(t.page, '.lastcall')), await text(t.page, '.lastcall'));
  await act(t, enter('G', 'G2'));
  const panel = await endPanel(t);
  check('beating it ends the show in the owner’s favour, as warned', t.state.handLog[0].finished === 0 && /Charles got every card into the show/.test(panel), panel.slice(0, 160));
  await t.page.close();
});

await scenario('Both piles empty', async () => {
  const deck = E.fullDeck(8);
  const mine = ids('P K');
  const rest = deck.filter((c) => !mine.includes(c));
  const t = await table([[...mine, ...rest.slice(0, 22)], rest.slice(22)]);
  await ready(t);
  check('48 cards in two hands: the rescue centre and discard pile are empty', t.state.centre.length === 0 && t.state.discard.length === 0);
  await act(t, enter('P', 'K'));
  await ready(t);
  const centre = await off(t.page, CENTRE);
  check('taking a new card is still offered or says why not', !centre.off || centre.why.length > 5, JSON.stringify(centre));
  if (!centre.off) {
    await act(t, CENTRE);
    await ready(t);
    check('with nothing to take, the player sits out and the game goes on', t.state.phase === 'play' && !/undefined|NaN/.test(await t.page.textContent('body')), await text(t.page, '#log'));
    await ready(t);
    const [up, down] = t.state.hands[0];
    await act(t, { type: 'enter', up: [up], down: [down] });
    await act(t, CENTRE);
    await ready(t);
    check('the discard pile is shuffled into the rescue centre when it is needed', /shuffle/i.test(await text(t.page, '#log')), await text(t.page, '#log'));
  }
  await shot(t.page, 'empty-piles');
  await t.page.close();
});

await scenario('Playtest switches', async () => {
  for (const [rules, what] of [[{ CAT_POINTS: '2' }, 'cat2'], [{ CAT_POINTS: '4' }, 'cat4']]) {
    const t = await table(['P K D D2', 'C', 'O G K3 W2'], { rules });
    await act(t, enter('P', 'K'));
    await act(t, CALL);
    await act(t, give('C'));
    const panel = await endPanel(t);
    const record = t.state.handLog[0];
    check(`${what}: a cat costs ${rules.CAT_POINTS} at the end of a show`, record.scores[2] === 3 + Number(rules.CAT_POINTS) && panel.includes(`cat × ${rules.CAT_POINTS}`), panel);
    await t.page.close();
  }
  {
    const t = await table(['P K D D2', 'C W S B', 'O G C2 W2'], { rules: { TAKE_OUT: 'no' } });
    await act(t, enter('P', 'K'));
    await act(t, TAKE);
    await ready(t);
    check('"You stay in": the taker is not out for the round', t.state.out.every((x) => !x) && (await t.page.locator('.tag--out').count()) === 0);
    check('the game says the rules are not the standard ones', /Playtest/.test(await t.page.textContent('.game')));
    await t.page.click('[data-action=open-rules]');
    check('How to play follows the switch', /leaves you in the round/.test(await t.page.textContent('.dialog')));
    await t.page.close();
  }
  for (const [rules, words] of [[{ CATS: '6' }, /6 cats/], [{ DOGS: 'fewer' }, /8 with 2 players|8 with 3 players/]]) {
    const page = await newPage(1280, 800);
    await open(page);
    await configure(page, { players: 3, types: ['human', 'easy', 'easy'], rules });
    await page.click('#start');
    await page.waitForSelector('.hand .card');
    const params = E.deriveParams(E.resolveVariants(rules), 3);
    const dealtCards = await page.locator('.hand .card').count();
    check(`${JSON.stringify(rules)}: a hand of ${params.handSize} cards is dealt`, dealtCards === params.handSize, `${dealtCards}`);
    await page.click('[data-action=open-rules]');
    check(`${JSON.stringify(rules)}: How to play follows the switch`, words.test(await page.textContent('.dialog')), (await page.textContent('.dialog')).slice(0, 300));
    await page.close();
  }
});

await scenario('Pass and play: nothing left on show', async () => {
  const t = await table(['P P2 K D D2', 'C W S B K2', 'O G C2 W2 K3'], { page: { w: 390, h: 844, opts: { hasTouch: true, isMobile: true } } });
  await act(t, enter('P', 'K'));
  await act(t, TAKE);
  await act(t, CENTRE);
  await act(t, enter('D', 'D2'));
  await act(t, CALL);
  await ready(t);
  if (t.state.phase === 'give') await act(t, give(t.state.hands[t.state.toAct][0]));
  await ready(t);
  check(`under every cover: no hand, table, log, build or note, no card id, no report button (${t.covers} covers)`, t.covers >= 4 && !t.bad, t.bad);
  await t.page.close();
});

await scenario('The bug report', async () => {
  const t = await table(['P P2 K D D2', 'C W S B K2', 'O G C2 W2 K3']);
  await act(t, enter('P', 'K'));
  await act(t, TAKE);
  await ready(t);
  await t.page.keyboard.press('Control+Shift+B');
  await t.page.waitForSelector('#bug-form');
  const [download] = await Promise.all([t.page.waitForEvent('download'), t.page.click('#bug-form [type=submit]')]);
  const report = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
  const body = JSON.stringify(report);
  const state = t.state;
  const seat = state.toAct;
  const secret = [...state.centre, ...state.discard, ...state.hands.flatMap((h, s) => (s === seat ? [] : h)), ...(state.entry && state.entry.seat !== seat ? [...state.entry.up, ...state.entry.down] : [])];
  const leaked = secret.filter((c) => body.includes(`"${c}"`));
  check(`the saved report holds no other player's card and nothing unseen (${secret.length} secret cards looked for)`, report.gameMode === 'seat-view' && report.controller.seed === null && secret.length > 20 && !leaked.length, leaked.slice(0, 4).join(' '));
  check('nor anybody’s counts for the statistics', !/"(lies|caught|catsIn)"/.test(body));
  await t.page.close();
});

await scenario('The stats screen', async () => {
  for (const [w, h] of [[1280, 800], [390, 844]]) {
    const page = await newPage(w, h);
    for (const n of [2, 4]) {
      await open(page, `seed=3&botdelay=0`);
      await configure(page, { players: n, types: n === 2 ? ['easy', 'medium'] : ['easy', 'medium', 'easy', 'medium'] });
      await page.click('#start');
      await qa.finish(page);
    }
    await page.click('#end-buttons [data-action=open-stats]');
    await page.waitForSelector('.dialog .st');
    const body = await page.textContent('.dialog .st');
    check(`${w}px: the game's own tables, for each player count played`, /2 players: the whole table/.test(body) && /4 players: lies and calls/.test(body) && /Easy bot/.test(body) && !/3 players: the whole|undefined|NaN/.test(body));
    check(`${w}px: no sideways scroll`, (await qa.overflow(page)) <= 0);
    await shot(page, `stats-${w}`);
    await page.close();
  }
});

await scenario('A clean console', async () => {
  check('no console error or warning, page error or failed request in these scenarios', qa.problems.length === 0, qa.problems.slice(0, 4).join(' | '));
});

await qa.report('qa-game');

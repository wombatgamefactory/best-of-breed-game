// ui-game-browser.mjs - this game's own browser checks: a whole turn fits one window at every size and player count, an entry
// can be built, turned and put back by mouse, keyboard and touch, a card is given by two taps on a touch screen, no hidden card
// is in the page (and the check fails on a planted leak), and pass and play leaves nothing private behind. The shell checks are
// the kit's (tests/kit/ui-browser.mjs), which runs this file when it has finished.
// Needs Playwright (see tests/kit/browser-lib.mjs); prints SKIPPED without it, or exits 1 with --require.
// Run: node tests/ui-game-browser.mjs [--require] [--part=fit,build,keys,touch,secrets,plant,give,names,phone,pass] [--shots=<folder>]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { suite } from './lib.mjs';
import { requireChromium, serveRepo, partFilter, copyTree } from './kit/browser-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const given = process.argv.find((a) => a.startsWith('--shots='));
const SHOTS = given ? path.resolve(given.slice(8)) : fs.mkdtempSync(path.join(os.tmpdir(), 'best-of-breed-ui-shots-'));
fs.mkdirSync(SHOTS, { recursive: true });
const { check, done } = suite('ui-game-browser');
const part = partFilter();

const chromium = await requireChromium('ui-game-browser');
const { base: BASE, close } = await serveRepo(ROOT);
const browser = await chromium.launch();
const problems = [];

async function newPage(w = 1280, h = 800) {
  const touch = w < 500;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, ...(touch ? { hasTouch: true, isMobile: true } : {}) });
  const page = await ctx.newPage();
  page.__touch = touch;
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`[${w}] ${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`[${w}] pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`[${w}] HTTP ${r.status()} ${r.url()}`); });
  return page;
}
const shut = (page) => page.context().close();
const press = (page, loc) => (page.__touch ? loc.tap({ timeout: 5000 }) : loc.click({ timeout: 5000 })).then(() => true, () => false);

async function start(page, { n = 4, seed = 8, humans = 1, base = BASE } = {}) {
  await page.goto(`${base}?botdelay=0&seed=${seed}`);
  await page.waitForSelector('#setup-form');
  await page.check(`input[name=players][value="${n}"]`);
  for (let i = 0; i < n; i++) await page.selectOption(`select[name=type${i}]`, i < humans ? 'human' : 'easy');
  await page.click('#start');
  await page.waitForSelector('.hand .card, .cover');
}

/** Plays on, taking cards and calling, until `want(page)` is true at a moment a person may act. False if the game ends first. */
async function until(page, want, { call = false, limit = 60000 } = {}) {
  const t0 = Date.now();
  let turns = 0;
  while (Date.now() - t0 < limit) {
    if (await page.locator('.end--game').count()) return false;
    if (await page.locator('.cover').count()) { await press(page, page.locator('.cover .btn--primary')); continue; }
    if (await page.locator('#continue').count()) { await press(page, page.locator('#continue')); continue; }
    if ((await page.evaluate(() => document.body.dataset.busy)) === '1' || !(await page.locator('.handbox.is-turn').count())) { await page.waitForTimeout(15); continue; }
    if (await want(page)) return true;
    turns++;
    if (await page.locator('.handbox.is-giving').count()) { await press(page, page.locator('.hand .card.is-legal').first()); if (page.__touch) await press(page, page.locator('.hand .card.is-selected')); continue; }
    const options = [
      ...(call ? ['.btn--judge:not([disabled])'] : []),
      ...(turns % 2 ? ['[data-action=decide]:has-text("Take the hidden card"):not([disabled])'] : []),
      '[data-action=decide]:has-text("Take a new card"):not([disabled])', '.build__buttons .btn--primary:not([disabled])', '.hand .card.is-legal',
    ];
    for (const sel of options) if (await page.locator(sel).count()) { await press(page, page.locator(sel).first()); break; }
  }
  return false;
}
const following = async (page) => (await page.locator('.choices [data-action=decide]:not([disabled])').count()) > 0 && (await page.locator('.ecards').count()) > 0;
const leadOrFollow = async (page) => (await page.locator('.hand .card.is-legal').count()) > 2 && (await page.locator('.handbox.is-giving').count()) === 0;

/** How far down the whole page the things of a turn reach, and whether it scrolls sideways. */
const measure = (page) => page.evaluate(() => {
  window.scrollTo(0, 0);
  const bottom = (s) => Math.max(0, ...[...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect().bottom));
  return { turn: Math.round(bottom('.handbox, .hand .card, .choices .btn, .build .btn, .ecards')), h: window.innerHeight, sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth };
});

// ---------- one window holds a whole turn ----------
if (part('fit')) {
  for (const [w, h] of [[1280, 800], [1440, 900]]) {
    for (const n of [2, 3, 4, 5]) {
      const page = await newPage(w, h);
      await start(page, { n, seed: 8 });
      const found = await until(page, following);
      const a = await measure(page);
      for (let k = 0; k < 4; k++) { const c = page.locator('.hand .card.is-legal'); if (await c.count()) await press(page, c.first()); }
      const b = await measure(page);
      await page.screenshot({ path: path.join(SHOTS, `fit-${w}-${n}p.png`) });
      check(`${w}x${h}, ${n} players: a turn fits the window, empty and with a full build`, found && a.turn <= h && b.turn <= h && a.sideways <= 0 && b.sideways <= 0, JSON.stringify({ a, b }));
      await shut(page);
    }
  }
  const page = await newPage(390, 844);
  await start(page, { n: 5 });
  await until(page, following);
  const m = await measure(page);
  check('390 wide, 5 players: nothing scrolls sideways', m.sideways <= 0, JSON.stringify(m));
  await shut(page);
}

// ---------- building, turning and putting back ----------
const picked = (page) => page.locator('.bslot--full').count();
if (part('build')) {
  const page = await newPage();
  await start(page);
  await until(page, async (p) => (await leadOrFollow(p)) && (await p.locator('.hand .card.is-legal:not(.is-cat)').count()) > 2);
  const hand = await page.locator('.hand .card').count();
  await press(page, page.locator('.hand .card.is-legal:not(.is-cat)').first());
  check('mouse: a click moves a card to the build', (await picked(page)) === 1 && (await page.locator('.hand .card').count()) === hand - 1);
  await press(page, page.locator('.hand .card.is-legal').first());
  const turn = page.locator('.bslot--full [data-decision*="turn"]').first();
  if (await turn.count()) {
    const before = await page.locator('.bslot.is-down').count();
    await press(page, turn);
    check('mouse: the turn button turns a card over', (await page.locator('.bslot.is-down').count()) !== before);
  } else check('mouse: the turn button turns a card over', (await page.locator('.bslot.is-down').count()) > 0, 'no turn offered and nothing hidden');
  await press(page, page.locator('.bslot--full [data-decision*="putBack"]').first());
  check('mouse: Back puts one card back', (await picked(page)) === 1 && (await page.locator('.hand .card').count()) === hand - 1);
  await shut(page);
}
if (part('keys')) {
  const page = await newPage();
  await start(page);
  await until(page, leadOrFollow);
  await page.locator('.hand .card.is-legal').first().focus();
  await page.keyboard.press('Enter');
  check('keyboard: Enter on a card picks it', (await picked(page)) === 1);
  await page.locator('.bslot--full [data-decision*="putBack"]').first().focus();
  await page.keyboard.press('Enter');
  check('keyboard: Enter on Back puts it back', (await picked(page)) === 0);
  await page.locator('.hand .card.is-legal').first().focus();
  await page.keyboard.press('Space');
  const reached = await (async () => {
    for (let k = 0; k < 30; k++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate(() => !!document.activeElement?.closest('.build, .choices'))) return true;
    }
    return false;
  })();
  check('keyboard: Tab goes from the cards to the build and the choices', reached);
  await shut(page);
}
if (part('touch')) {
  const page = await newPage(390, 844);
  await start(page);
  await until(page, leadOrFollow);
  await press(page, page.locator('.hand .card.is-legal').first());
  check('touch: one tap picks a card', (await picked(page)) === 1);
  await press(page, page.locator('.bslot--full [data-decision*="putBack"]').first());
  check('touch: a tap on Back puts it back', (await picked(page)) === 0);
  await shut(page);
}
if (part('give')) {
  const page = await newPage(390, 844);
  let got = false;
  for (let seed = 1; seed < 9 && !got; seed++) {
    await start(page, { seed });
    got = await until(page, async (p) => (await p.locator('.handbox.is-giving').count()) > 0, { call: true });
  }
  const hand = await page.locator('.hand .card').count();
  await press(page, page.locator('.hand .card.is-legal').last());
  const selected = (await page.locator('.hand .card.is-selected').count()) === 1 && (await page.locator('.hand .card').count()) === hand && /tap it again/.test(await page.textContent('#preview'));
  check('touch: the first tap on a card to give only selects it, and says to tap again', got && selected);
  await press(page, page.locator('.hand .card.is-selected'));
  check('touch: the second tap gives it', (await page.locator('.handbox.is-giving').count()) === 0);
  await shut(page);
}

// ---------- never a hidden card in the page ----------
/** Card ids anywhere in the page that are neither in the hand nor in the build. */
const strangers = (page) => page.evaluate(() => {
  const ids = (s) => s.match(/\b(?:d-[1-8]-[a-e]|c-[1-8])\b/g) || [];
  const mine = new Set([...document.querySelectorAll('.hand .card, .bslot [data-decision]')].flatMap((e) => ids(e.outerHTML)));
  return ids(document.getElementById('app').innerHTML).filter((id) => !mine.has(id));
});
async function walk(page, turns, cfg) {
  let bad = [];
  let seen = 0;
  let seed = cfg.seed;
  await start(page, cfg);
  for (let k = 0; k < turns && !bad.length; k++) {
    if (!(await until(page, async (p) => (await following(p)) || (await leadOrFollow(p))))) { await start(page, { ...cfg, seed: ++seed }); continue; }
    seen++;
    bad = await strangers(page);
    const sel = ['[data-action=decide]:has-text("Take a new card"):not([disabled])', '.hand .card.is-legal'];
    for (const s of sel) if (await page.locator(s).count()) { await press(page, page.locator(s).first()); break; }
  }
  return { bad, seen };
}
if (part('secrets')) {
  const page = await newPage();
  const r = await walk(page, 24, { n: 3, seed: 3 });
  check(`no card id in the page but the player’s own, over ${r.seen} decisions`, r.seen > 12 && r.bad.length === 0, r.bad.join());
  await shut(page);
}
if (part('plant')) {
  // a copy of the game whose entry carries its hidden cards in the markup: the check above must find them
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'best-of-breed-plant-'));
  copyTree(ROOT, dest);
  const file = path.join(dest, 'src/ui/components.js');
  const source = fs.readFileSync(file, 'utf8');
  const planted = source
    .replace('state: { phase: st.phase,', 'state: { peek: st.entry ? st.entry.down : [], phase: st.phase,')
    .replace('<div class="ring">', '<div class="ring" data-peek="${vm.state.peek.join()}">');
  fs.writeFileSync(file, planted);
  const site = await serveRepo(dest);
  const page = await newPage();
  const r = await walk(page, 24, { n: 3, seed: 3, base: site.base });
  check('a hidden card planted in the page is found by the same check', planted !== source && r.bad.length > 0, `${r.seen} decisions, nothing found`);
  await shut(page);
  site.close();
}

// ---------- names, and the first screenful of a phone ----------
if (part('names')) {
  const page = await newPage();
  await page.goto(`${BASE}?seed=1`);
  await page.waitForSelector('#setup-form');
  const boxes = () => page.$$eval('input[name^=name]', (e) => e.map((x) => x.value).join());
  check('seats have friendly names', (await boxes()) === 'You,Loretta,Jean,Alan,Charles', await boxes());
  await page.selectOption('select[name=type1]', 'human');
  check('with two people the first is not “You”', (await boxes()).startsWith('Charles,Loretta'), await boxes());
  await page.selectOption('select[name=type1]', 'easy');
  check('and is “You” again when alone', (await boxes()).startsWith('You,'), await boxes());
  await page.fill('input[name=name0]', 'Harbour');
  await page.selectOption('select[name=type0]', 'easy');
  check('a typed name is left alone', (await boxes()).startsWith('Harbour,'), await boxes());
  await page.fill('input[name=name0]', 'You');
  await page.selectOption('select[name=type0]', 'human');
  await page.goto(`${BASE}?seed=1&botdelay=3000`);
  await page.waitForSelector('#setup-form');
  await page.click('#watch');
  await page.waitForSelector('.seat');
  const seats = await page.$$eval('.seat__name', (e) => e.map((x) => x.textContent).join());
  check('watching the bots, nobody is called “You”', !/You/.test(seats) && /Charles/.test(seats) && /Loretta/.test(seats), seats);
  await shut(page);
}
if (part('phone')) {
  for (const n of [2, 4, 5]) {
    const page = await newPage(390, 844);
    await start(page, { n, seed: 8 });
    const found = await until(page, async (p) => (await following(p)) && (await p.locator('.build--empty:not(.is-stuck)').count()) > 0);
    const low = await page.evaluate(() => {
      window.scrollTo(0, 0);
      return Math.max(...[...document.querySelectorAll('.choices .btn b')].map((e) => Math.round(e.getBoundingClientRect().bottom)));
    });
    await page.screenshot({ path: path.join(SHOTS, `phone-first-${n}p.png`) });
    check(`390x844, ${n} players: take and call are named in the first screenful`, found && low <= 844, `${low}`);
    await shut(page);
  }
}

// ---------- pass and play ----------
if (part('pass')) {
  const page = await newPage();
  await start(page, { n: 3, seed: 3, humans: 2 });
  let covers = 0;
  let dirty = 0;
  const t0 = Date.now();
  while (covers < 8 && Date.now() - t0 < 60000 && !(await page.locator('.end--game').count())) {
    if (await page.locator('.cover').count()) {
      covers++;
      if (await page.locator('.hand, .secrets, .card__new, .build, .choices, .ecards, #private-note').count()) dirty++;
      await press(page, page.locator('.cover .btn--primary'));
      continue;
    }
    if (await page.locator('#continue').count()) { await press(page, page.locator('#continue')); continue; }
    const sel = ['[data-action=decide]:has-text("Take a new card"):not([disabled])', '.hand .card.is-legal', '.build__buttons .btn--primary:not([disabled])'];
    let acted = false;
    for (const s of sel) if (!acted && (await page.locator(s).count())) acted = await press(page, page.locator(s).first());
    if (!acted) await page.waitForTimeout(20);
  }
  check(`pass and play: nothing private under any of ${covers} covers`, covers > 2 && dirty === 0, `${dirty}`);
  await shut(page);
}

check('no console error, warning or failed request', problems.length === 0, problems.slice(0, 4).join(' || '));
await browser.close();
close();
done();

// game-support.mjs - what the kit's tests (tests/kit/*.mjs) need to know about THIS game and the browser must never load.
//
// HOW A SCRIPTED PERSON PLAYS A WHOLE TURN, AND WHY IT CAN'T LOOP. An entry is several clicks. humanStepNode and humanStep never
// put a card back: they enter the picked cards as soon as they make an entry, and otherwise add one, so a turn ends within a few
// steps. With nothing picked they leave the choice to the kit, which picks a card or takes a whole action.

import { existsSync, readFileSync } from 'node:fs';
import { nextBuildStep, fullDeck } from '../src/engine/index.js';
import { conservation as everyCardInOnePlace, idsNotFor } from './lib.mjs';

export const NODE_SUITES = ['rules.mjs', 'secrets.mjs', 'bots.mjs', 'ui-game.mjs', 'stats-game.mjs'];
export const ENGINE_SUITES = ['rules.mjs', 'secrets.mjs', 'bots.mjs'];
/** The game's own browser files, each used as soon as it exists. */
const present = (files) => files.filter((f) => existsSync(new URL(f, import.meta.url)));
export const GAME_BROWSER_SUITES = { ui: present(['ui-game-browser.mjs']), stats: present(['stats-game-browser.mjs']), qa: present(['qa/qa-game.mjs']) };

export const conservation = everyCardInOnePlace;

/** Checked after every action. */
export function invariants(state, events, previous) {
  const { entry } = state;
  if (state.build.length > 4) return 'a build of more than four cards';
  if (entry && (entry.up.length < 1 || entry.up.length > 3 || entry.up.length + entry.down.length > 4)) return `an entry of ${entry.up.length} up and ${entry.down.length} hidden`;
  if (state.phase === 'play' && state.out[state.toAct]) return 'a player who is out for the round is to act';
  if (state.phase === 'play' && entry && entry.seat === state.toAct) return 'the owner of the entry is to act';
  if (state.phase !== 'over' && state.hands.some((h, s) => !h.length && !(entry && entry.seat === s) && !(s === state.toAct && state.build.length))) return 'a player with no cards and no entry, and the show goes on';
  if (state.phase === 'give' && (!state.giving || state.giving.seat !== state.toAct || entry)) return 'the wrong player is to give a card';
  if (state.rules.TAKE_OUT === 'yes' && entry && state.toAct !== null && !state.out.every((o, s) => o || s === entry.seat || state.hands[s].length || s === state.toAct)) return 'a player in the round has no cards';
  if (previous && state.totals.some((t, s) => t < previous.totals[s])) return 'a total went down';
  if (previous && !events.length) return 'an action with no event';
  return null;
}

/** What `seat` must never see: every card but its hand, its build and its own hidden ones. Cards on show are only faces ('dog-5') in a view. */
export const hiddenCards = (state, seat) => idsNotFor(state, seat);

export { sameBoard } from '../src/ui/board.js';
export const VM_IS_PUBLIC = true; // ui.vmExtra cuts the view-model down to public things and the shown player's own cards

/** Cards dealt to each seat: a cat, and dogs by the player count (the DOGS switch deals two fewer). */
export const handSize = (n, rules) => 1 + { 2: 12, 3: 10, 4: 8, 5: 7 }[n] - (rules && rules.DOGS === 'fewer' ? 2 : 0);
/** A game goes on until somebody has 15 points (two players) or 20 (three or more): one bad show can do it, and there is no limit. */
export const dealsRange = () => [1, 60];
export const dealsPerGame = () => 2;
export const clicksPerPlay = 2;
/** A low floor on a lone person's card clicks in a whole game: a show can end after a few rounds. */
export const minPlays = () => 2;
export const minCovers = (n, humans) => humans - 1;

export const SMOKE = { games: 100, maxActions: 20000, combos: [] };
export const SWITCH = { name: 'TAKE_OUT', value: 'no' };
export const YOU_PATTERN = /^You (lead|beat|take|call|give)/;
export const NEVER_LEGAL = 'd-9-a';
if (fullDeck().includes(NEVER_LEGAL)) throw new Error('NEVER_LEGAL must be outside the deck');

/** The next step of an entry that has been started, or null (see the header). */
export const humanStepNode = (ctl) => (ctl.state.build.length ? nextBuildStep(ctl.state) : null);

/**
 * The same on a page: enters the picked cards when they make an entry; else, when no card can be clicked, takes from the rescue
 * centre; else answers false, so the kit clicks the first card that may be. It reads the decide buttons' actions, not the look.
 */
export async function humanStep(page) {
  if (await page.locator('.cover, .end--game, #continue').count()) return false;
  const buttons = await page.$$eval('[data-action="decide"]', (els) => els.map((e) => ({ action: e.dataset.decision, off: e.disabled || e.getAttribute('aria-disabled') === 'true' })));
  const at = (test) => buttons.findIndex((b) => !b.off && test(JSON.parse(b.action)));
  let i = at((a) => a.type === 'commit');
  if (i < 0) {
    if (await page.locator('.hand .card.is-legal').count()) return false;
    i = at((a) => a.type === 'take' && a.from === 'centre');
  }
  if (i < 0) return false;
  const button = page.locator('[data-action="decide"]').nth(i);
  return (page.__touch ? button.tap({ timeout: 4000 }) : button.click({ timeout: 4000 })).then(() => true, () => false);
}

/** The stored names, as literals: they never change. */
export const STORED_NAMES = {
  storeKey: 'best-of-breed-stats-v1',
  archiveKey: 'best-of-breed-bugreports-v1',
  exportPrefix: 'best-of-breed',
  reportIdPrefix: 'best-of-breed',
  analyticsName: 'best-of-breed',
};

/**
 * The publication sweep's words for this game. The words themselves are not kept in this repository: they are read from the file
 * named by the SWEEP_WORDS environment variable, when it is set ({ oldTitles, internalDocs, retiredWords: [{ word }] }).
 * Each old title and retired word also becomes a planted leak, so that sweep-plant.mjs proves the list is live.
 */
function sweepWords() {
  const file = process.env.SWEEP_WORDS;
  if (!file) return {};
  const words = JSON.parse(readFileSync(file, 'utf8'));
  const plant = (rule, sample) => ({ name: `this game's word "${sample}"`, rule, file: 'src/ui/text.js', apply: (t) => `${t}\n// ${sample}\n` });
  return { ...words, plants: [...(words.samples?.oldTitles || []).map((x) => plant('old-title', x)), ...(words.samples?.retiredWords || []).map((x) => plant('retired-word', x))] };
}
export const SWEEP = sweepWords();

/** A single legal action is rare here (a leader with only cats, a winner with one card); tests/rules.mjs proves both play themselves. */
export const FORCED_IS_RARE = true;

/** Nearly always every card in hand can be used or none can. */
export const BLOCKED_IS_RARE = true;

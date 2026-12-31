// port.js - everything the browser game kit (src/kit/) needs from this game: eleven plain objects, and the ONLY game file the
// kit imports. tests/kit/port-contract.mjs checks it field by field.
//
// It loads with no DOM (in Node and in the bot Worker), so anything taken from a src/ui/ module is a function or sits inside one.

import * as cfg from '../game-config.js';
import * as E from '../engine/index.js';
import { getBot, botLevels } from '../bots/index.js';
import { builtInTable } from '../ui/assets.js';
import { stats } from './stats.js';
import { boardFromState, buildFrames } from '../ui/board.js';
import { tableHtml, handBoxHtml, sideHtml, dealEndPanel, rankTotalHtml, scorePadHtml, avatar, vmExtra, onFrame } from '../ui/components.js';
import { previewText, tiebreakText, showEndText, rulesText } from '../ui/text.js';
import { previewCard } from '../ui/preview.js';
import { heroHtml, howToPlayHtml, syncNames, SUB_LINE, STRIP } from '../ui/landing.js';

export const identity = {
  name: cfg.GAME_NAME,
  slug: cfg.GAME_SLUG,
  tagline: cfg.GAME_TAGLINE,
  publishUrl: cfg.PUBLISH_URL,
  rulebookUrl: cfg.RULEBOOK_URL,
  footer: cfg.FOOTER_VERSION,
  playerCounts: cfg.PLAYER_COUNTS,
  maxSeats: cfg.MAX_SEATS,
  defaultNames: ['You', 'Loretta', 'Jean', 'Alan', 'Charles'], // seat 1's 'You' is changed by setup.syncExtras when it is not you
};

// Literal strings, never derived from the slug: they never change, or players lose their saved results.
export const names = {
  storeKey: 'best-of-breed-stats-v1',
  archiveKey: 'best-of-breed-bugreports-v1',
  exportPrefix: 'best-of-breed',
  reportIdPrefix: 'best-of-breed',
  analyticsName: 'best-of-breed',
};

// A click on a card picks it for the entry being built, or, after a call, gives it away. Everything else (enter the build, turn a
// card over, put it back, take one, call the judge) is a [data-action="decide"] button.
export const engine = {
  startGame: E.startGame,
  applyAction: E.applyAction,
  getValidActions: E.getValidActions,
  getPlayBlockReason: E.getPlayBlockReason,
  getActionBlockReason: E.getActionBlockReason,
  viewFor: E.viewFor,
  publicView: E.publicView,
  legalActionsFromView: E.legalActionsFromView,
  describeEvent: E.describeEvent,
  VARIANTS: E.VARIANTS,
  DEFAULT_RULES: E.DEFAULT_RULES,
  rulesCode: E.rulesCode,
  resolveVariants: E.resolveVariants,
  cloneState: E.cloneState,
  CARD_PHASES: ['play', 'give'],
  PICKS: ['play'],
  cardAction: (state, seat, card) => ({ type: state.phase === 'give' ? 'give' : 'play', card }),
};

// The kit's "deal" is a show and its "trick" a round. The engine goes straight on to the next show (modal mode).
export const deal = {
  word: 'show',
  counter: 'handNo',
  log: 'handLog',
  logKind: 'hand',
  events: { start: 'show-started', trick: 'round-ended', end: 'show-ended', gameEnd: 'game-over' },
};

// Hard thinks for about a tenth of a second; the clock stops it on a slow machine before a move would take longer than the pause that
// comes before every bot's move.
export const bots = { getBot, botLevels, hardTimeBudgetMs: 700 };

export const art = { builtIn: () => builtInTable() };

export { stats };

export const analytics = { params: [] };

/** The events that go into a report's action log. */
const LOGGED = new Set(['entry-made', 'card-taken', 'pile-shuffled', 'judge-called', 'card-revealed', 'verdict', 'entry-collected', 'card-given', 'no-gift', 'round-ended', 'show-ended']);
export const bugReport = {
  seatView: true, // the hands and hidden cards are secret, so a report holds only what the seat on show may see
  /** One engine event -> one action-log entry, or null. Events hold no secrets, so they go in as they are, without the table after them. */
  actionEntry(ev, seatType) {
    if (!LOGGED.has(ev.type)) return null;
    const { type, after, hands, ...rest } = ev;
    return { kind: type, ...(typeof ev.seat === 'number' ? { seatType: seatType(ev.seat) } : {}), ...rest };
  },
};

// ---- the page shell: the kit owns the page; the game fills in its own parts ----
export const ui = {
  boardFromState: (state, humanSeats) => boardFromState(state, humanSeats),
  // ctl.shownSeat() is whoever has the device in front of them: a private note goes to nobody else
  buildFrames: (board, events, ctl) => buildFrames(board, events, { names: ctl.names, describe: E.describeEvent, privateOf: (seat, seq) => E.privateOf(ctl.state, seat, seq), viewer: ctl.shownSeat() }),
  tableHtml: (vm) => tableHtml(vm),
  handBoxHtml: (vm) => handBoxHtml(vm),
  sideHtml: (vm) => sideHtml(vm),
  previewCard: (simState, card) => previewCard(simState, card),
  previewText: (hint, names) => previewText(hint, names),
  dealEndPanel: (vm, modal) => dealEndPanel(vm, modal),
  rankTotalHtml: (vm, entry) => rankTotalHtml(vm, entry),
  scorePadHtml: (vm) => scorePadHtml(vm),
  avatarHtml: (seat, cls) => avatar(seat, cls),
  tiebreakText: (result, names) => tiebreakText(result, names),
  dealEndLog: (event, names) => showEndText(event, names),
  rulesText: (rules) => rulesText(rules),
  vmExtra: (vm, ctx) => vmExtra(vm, ctx), // public things and the shown player's own cards, nothing else
  onFrame: (root, vm) => onFrame(root, vm), // keeps the judge in sight on a small screen
};

export const setup = {
  forcedBox: false, // a forced move is rare here, and playing it for somebody would tell the table
  heroHtml: () => heroHtml(),
  subLine: () => SUB_LINE,
  strip: () => STRIP,
  howToPlayHtml: (rules) => howToPlayHtml(rules),
  syncExtras: (form) => syncNames(form),
  // the game has no setup choices of its own: the kit takes syncExtras only beside a field and its reader
  extraFieldsHtml: () => '<input type="hidden" name="kept-names" value="yes">',
  readExtras: () => ({}),
};

// screen-lib.mjs - does the page tell a secret? Whole games through the kit's controller, as the page plays them, with every live
// screen and every playback frame looked at. Reused by any test of the markup.
//
//   screenLeak(ctl, rng)          the live screen: the same markup must come out when the cards the seat can't see are dealt differently
//   frameLeak(ctl, frame, viewer) one playback frame: no card id but the viewer's own, and a private note only for the viewer
//   watchGame({ ... })            plays a game and calls both everywhere; returns the first problem

import { game } from '../src/kit/adapter.js';
import { createController } from '../src/kit/controller.js';
import { makeVm } from '../src/kit/viewmodel.js';
import { viewFor, getPlayBlockReason, makeRng, rngPick, wholeActions } from '../src/engine/index.js';
import { idsNotFor, reshuffleUnseen } from './lib.mjs';
import { humanStepNode } from './game-support.mjs';

const flags = (x = {}) => ({ selected: null, preview: null, note: '', panels: {}, frame: null, modal: null, endClosed: false, options: {}, ...x });
const strip = (vm) => JSON.stringify({ ...vm, reasons: [...vm.reasons], hints: [...vm.hints] });
/** Everything the page would hold for a view-model: its three regions, and the view-model itself. */
export function screenText(vm) {
  const { ui } = game();
  return [ui.tableHtml(vm), ui.handBoxHtml(vm), ui.sideHtml(vm), strip(vm)].join('\n');
}
const tokens = (text) => new Set(text.match(/\b(?:d-[1-8]-[a-e]|c-[1-8])\b/g) || []);

/** The controller as the view-model reads it, over another state. */
const over = (ctl, state) => ({
  state, names: ctl.names, seats: ctl.seats, humanSeats: ctl.humanSeats, shownSeat: () => ctl.shownSeat(), isHumanTurn: () => ctl.isHumanTurn(),
  view: (seat) => viewFor(state, seat), blockReason: (card, seat) => getPlayBlockReason(state, seat, card),
});

export function screenLeak(ctl, rng, log = [], draw = screenText) {
  const { ui } = game();
  const seat = ctl.shownSeat();
  const text = (state) => draw(makeVm({ ctl: over(ctl, state), ui: flags(), board: ui.boardFromState(state, ctl.humanSeats), log }), state);
  const live = text(ctl.state);
  const ids = tokens(live);
  const bad = seat === null ? [...ids][0] : idsNotFor(ctl.state, seat).find((c) => ids.has(c));
  if (bad) return `card ${bad} is on the screen of seat ${seat}`;
  if (seat === null) return null;
  const other = text(reshuffleUnseen(ctl.state, seat, rng));
  if (other === live) return null;
  let i = 0;
  while (live[i] === other[i]) i++;
  return `the screen of seat ${seat} depends on a card it can't see, at ...${live.slice(Math.max(0, i - 80), i + 30)}...`;
}

export function frameLeak(ctl, frame, viewer, log = [], draw = screenText) {
  const { board } = frame;
  if (board.note && board.note.seat !== viewer) return `a note for seat ${board.note.seat} is played to seat ${viewer}`;
  const vm = makeVm({ ctl, ui: flags({ frame, modal: frame.modal || null }), board, log });
  const own = vm.shown === null ? [] : board.hands[vm.shown];
  const { ui } = game();
  const bad = [...tokens(draw(vm) + (frame.modal ? ui.dealEndPanel(vm, frame.modal).html : ''))].find((c) => !own.includes(c));
  return bad ? `card ${bad} is in a ${frame.kind} frame shown to seat ${viewer}` : null;
}

/** Plays one game with people at `humans` and bots elsewhere. `on` = { frame(frame, ctl), screen(ctl) } are called as well. */
export function watchGame({ players, humans, seed, rules = {}, on = {} }) {
  const { ui, deal } = game();
  const ctl = createController({ seats: Array.from({ length: players }, (_, i) => ({ type: humans.includes(i) ? 'human' : 'easy' })), seed, rules });
  const rng = makeRng(`watch-${seed}`);
  let problem = null; let frames = 0; let screens = 0; let notes = 0;
  const fail = (x) => { if (x && !problem) problem = `${x} (seed ${seed}, ${players} players, show ${ctl.state.handNo + 1}, round ${ctl.state.trickNo + 1})`; };
  let board = ui.boardFromState(ctl.state, ctl.humanSeats);
  const log = [];
  let closed = false;
  ctl.subscribe(() => {
    if (ctl.lastEvents === ctl.seen) return;
    ctl.seen = ctl.lastEvents;
    const viewer = ctl.shownSeat();
    const list = ui.buildFrames(board, ctl.lastEvents, ctl);
    for (const f of list) {
      frames++;
      if (f.board.note) notes++;
      if (f.log) log.push({ text: f.log, kind: 'info' });
      fail(frameLeak(ctl, f, viewer, log.slice(-6)));
      if (on.frame) on.frame(f, ctl);
      if (f.modal) closed = true;
    }
    if (list.length) board = list[list.length - 1].board;
  });
  for (let k = 0; k < 6000 && !ctl.isFinished() && !problem; k++) {
    if (closed) { closed = false; if (humans.length > 1) ctl.forgetReveal(); }
    if (ctl.isBotTurn()) { ctl.stepBot(); continue; }
    if (ctl.needsHandoff()) ctl.reveal(ctl.toAct());
    screens++;
    fail(screenLeak(ctl, rng, log.slice(-6)));
    if (on.screen) on.screen(ctl);
    const view = ctl.view(ctl.toAct());
    const picks = ctl.legalActions().filter((a) => a.type === 'play');
    const step = humanStepNode(ctl) || (picks.length && k % 3 ? rngPick(rng, picks) : rngPick(rng, wholeActions(view)));
    const r = ctl.play(step);
    if (!r.ok) fail(`refused: ${r.error}`);
  }
  if (!ctl.isFinished()) fail('the game did not end');
  return { problem, frames, screens, notes, ctl, deal };
}

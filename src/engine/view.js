// view.js - what one seat may know (R16).
//
// viewFor(state, seat) is the ONLY thing a bot receives, and the only place the page may read a secret from. It holds what that
// player could honestly remember, and:
//   * the only card IDS in it are the seat's own: its hand, its build, its hidden cards on the table, and in its notes a card it
//     still holds. Every other card is a face ('dog-5'), and only if this seat has seen it;
//   * nothing in it can be worked out from a hidden card: exchange any cards the seat hasn't seen and the view is the same.
// The tests hold it to both. Lists in it are shared with the state: read them, don't change them.

import { cardFace } from './cards.js';
import { publicEntry, heldCounts } from './report.js';

/**
 * The seat's notes. A note about a card it gained or hid keeps its id while the seat still has it (and no later note speaks of it),
 * so that the page can mark it. Otherwise the id is null: a card that left and came back must not be recognised.
 */
function notesOf(state, seat, mine) {
  const last = new Map();
  for (const note of state.notes[seat]) for (const c of note.cards) last.set(c, note.seq);
  return state.notes[seat].map((note) => {
    const have = note.type === 'took' || note.type === 'got' || note.type === 'hid';
    return { ...note, cards: note.cards.map((c) => (have && mine.has(c) && last.get(c) === note.seq ? c : null)) };
  });
}

export function viewFor(state, seat) {
  if (!Number.isInteger(seat) || seat < 0 || seat >= state.n) throw new Error(`viewFor needs a seat 0..${state.n - 1}, got ${seat}`);
  const e = state.entry;
  const own = !!e && e.seat === seat;
  const build = seat === state.toAct ? state.build : [];
  const mine = new Set([...state.hands[seat], ...build.map((b) => b.card), ...(own ? e.down : [])]);
  return {
    kind: 'view',
    seat,
    n: state.n,
    rules: { ...state.rules },
    params: { ...state.params },
    rulesCode: state.rulesCode,
    handNo: state.handNo, // the show
    trickNo: state.trickNo, // rounds finished in it
    phase: state.phase,
    toAct: state.toAct,
    leader: state.leader,
    hand: [...state.hands[seat]], // without the build
    build: build.map((b) => ({ ...b })),
    counts: heldCounts(state), // cards held by seat, builds included
    entry: e ? { ...publicEntry(e), down: own ? [...e.down] : null } : null,
    giving: state.giving ? { ...state.giving } : null,
    out: [...state.out],
    centre: state.centre.length,
    discard: state.discard.length,
    totals: [...state.totals],
    showsFinished: [...state.showsFinished],
    handLog: state.handLog.map(({ stats, ...rest }) => rest), // who lied stays secret
    history: [...state.history],
    notes: notesOf(state, seat, mine),
    result: state.result,
  };
}

/** What nobody in particular may see: a view of no seat, with no hand, no build, no notes and no hidden card in it. */
export function publicView(state) {
  const v = viewFor(state, 0);
  return { ...v, seat: null, hand: [], build: [], entry: v.entry && { ...v.entry, down: null }, notes: [] };
}

/** The faces of a list of ids (the seat's own cards). */
export const facesOf = (ids) => ids.map(cardFace);

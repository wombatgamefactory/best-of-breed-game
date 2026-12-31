// report.js - how an action is told: the public events, and what they meant for one seat only.
//
// NO EVENT EVER HOLDS A SECRET. An event goes to everyone: the log, the playback, the bug report, the statistics. So it holds
// no card id at all, and a face ('dog-5') only when the whole table has seen it. What an event meant for one seat (the card it
// took, the card it was given) is kept beside the events and handed out only by privateOf(state, seat, seq).
//
// Every event but 'game-started', 'build-changed' and 'next-turn' carries
//   seq             its number. A build step has none: a gap in the numbers would tell how much somebody dithered
//   handNo, trickNo the show and the round it belongs to
//   after           the public table as it stands after it: { counts, centre, discard, entry, out, trickNo }

import { cardFace, sortCards } from './cards.js';

/** What everybody can see of the entry: { seat, breed, count, up, hidden } or null. */
export const publicEntry = (e) => (e ? { seat: e.seat, breed: e.breed, count: e.up.length + e.down.length, up: e.up.length, hidden: e.down.length } : null);
/** Cards held by seat; a card picked for a build still counts (R5.9). */
export const heldCounts = (state) => state.hands.map((h, s) => h.length + (s === state.toAct ? state.build.length : 0));

/** Tells `type` to everyone. Returns the event, or null when nobody is listening (`events` is null: a simulation). */
export function report(state, events, type, fields) {
  if (!events) return null;
  const told = { type, seq: ++state.seq, handNo: state.handNo, trickNo: state.trickNo, ...fields };
  const after = { counts: heldCounts(state), centre: state.centre.length, discard: state.discard.length, entry: publicEntry(state.entry), out: [...state.out], trickNo: state.trickNo };
  const ev = { ...told, after };
  events.push(ev);
  state.history.push(told); // the view's history: the table after each event is not needed there
  return ev;
}

/**
 * What `ev` meant for `seat` alone. `note`, when given, is also kept for the rest of the show (view.notes).
 * It holds the seat's whole hand and its own hidden cards after the event, so the playback can show them at the right moment.
 */
report.secret = (state, ev, seat, note = null) => {
  if (!ev) return;
  const full = note ? { seq: ev.seq, ...note } : null;
  if (full) state.notes[seat] = [...state.notes[seat], full];
  const hand = seat === state.toAct && state.build.length ? sortCards([...state.hands[seat], ...state.build.map((b) => b.card)]) : state.hands[seat];
  state.secrets.push({ seq: ev.seq, seat, hand, down: state.entry && state.entry.seat === seat ? state.entry.down : null, note: full });
};

/** The last event of every call of applyAction: who is to act now. */
report.turn = (state) => ({ type: 'next-turn', seat: state.toAct, phase: state.phase, leader: state.leader });

/**
 * What event number `seq` of the LAST action meant for `seat`: { hand, down, note } or null when it meant nothing to it.
 * `hand` is its hand after the event, `down` its own hidden cards on the table (null when the entry is not its own), `note` as in
 * view.notes. For playback: give it only to the seat whose person is looking at the screen.
 */
export function privateOf(state, seat, seq) {
  const s = state.secrets.find((x) => x.seq === seq && x.seat === seat);
  return s ? { hand: [...s.hand], down: s.down ? [...s.down] : null, note: s.note } : null;
}

/** A note about cards: faces for reading, ids so that the view can point at one while its seat still holds it. */
export const noteCards = (ids) => ({ faces: ids.map(cardFace), cards: [...ids] });

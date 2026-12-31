// board.js - the table model: what the table shows, and how it changes event by event.
//
//   boardFromState(state, humanSeats)   the board of a live state
//   reduceBoard(board, event, ctx)      the board after one event (a fresh copy)
//   buildFrames(board, events, ctx)     the frames of one action (the kit's frame contract)
//
// Everything here comes from public events, with one exception. `hands` holds the people's own hands (with their build put back,
// so picking a card changes nothing here) and `downs` their own hidden cards on the table, and vmExtra cuts away all but the one
// on show. During a replay they come from ctx.privateOf(seat, seq): what that event meant for that seat alone. A private note is
// put on a frame only for ctx.viewer, the person who has the device in front of them. No rules live here.
//
// `verdict` is what the judge is doing, or has just done: the public cards turned over, one by one, and what came of it.

import { sortCards, cardFace } from '../engine/index.js';

const copy = (x) => JSON.parse(JSON.stringify(x));

/** How long each beat is held, in ms at Normal speed. */
export const HOLD = { deal: 900, entry: 900, take: 1100, note: 3000, shuffle: 700, call: 1400, reveal: 1400, verdict: 2600, collect: 1400, gift: 1300, round: 900 };

/** Fields that exist only while a frame is on screen (the verdict is also on the live table while a gift is being chosen). */
export const TRANSIENT = ['verdict', 'note', 'flash', 'downs'];

/** One public event of the judge, folded into the verdict. */
function judge(v, ev) {
  switch (ev.type) {
    case 'judge-called': return { owner: ev.owner, caller: ev.seat, breed: ev.breed, up: ev.up, hidden: ev.hidden, faces: [], lie: null, wrong: [], gave: false };
    case 'card-revealed': return v && { ...v, faces: [...v.faces, ev.face] };
    case 'verdict': return v && { ...v, lie: ev.lie, wrong: [...ev.wrong] };
    case 'card-given': return v && { ...v, gave: true };
    default: return v;
  }
}

/** The verdict a live screen shows: only while the winner is choosing the card to give. */
const liveVerdict = (state) => (state.phase === 'give' ? (state.history || []).reduce(judge, null) : null);

export function boardFromState(state, humanSeats = []) {
  const e = state.entry;
  const all = (s) => (s === state.toAct && state.build.length ? sortCards([...state.hands[s], ...state.build.map((b) => b.card)]) : [...state.hands[s]]);
  return {
    n: state.n,
    handNo: state.handNo,
    trickNo: state.trickNo,
    phase: state.phase,
    toAct: state.toAct,
    leader: state.leader,
    giving: state.giving ? { seat: state.giving.seat, to: state.giving.to } : null,
    counts: state.hands.map((_, s) => all(s).length),
    centre: state.centre.length,
    discard: state.discard.length,
    entry: e ? { seat: e.seat, breed: e.breed, count: e.up.length + e.down.length, up: e.up.length, hidden: e.down.length } : null,
    out: [...state.out],
    totals: [...state.totals],
    hands: state.hands.map((_, s) => (humanSeats.includes(s) ? all(s) : null)),
    downs: state.hands.map((_, s) => (humanSeats.includes(s) && e && e.seat === s ? e.down.map(cardFace) : null)),
    verdict: liveVerdict(state),
    note: null, // { seat, note }: private
    flash: null, // the event being shown
  };
}

export function reduceBoard(board, ev, ctx = {}) {
  const b = copy(board);
  b.note = null;
  b.flash = ev.type;
  if (ev.after) Object.assign(b, copy(ev.after));
  if (b.downs) b.downs = b.downs.map((d, s) => (b.entry && b.entry.seat === s ? d : null));
  if (ev.seq !== undefined && ctx.privateOf) {
    b.hands = b.hands.map((h, s) => {
      const p = h === null ? null : ctx.privateOf(s, ev.seq);
      if (p && p.note && s === ctx.viewer && (p.note.type === 'took' || p.note.type === 'got' || p.note.type === 'lost')) b.note = { seat: s, note: { ...p.note, cards: [] } };
      if (p && p.down && b.downs && b.entry && b.entry.seat === s) b.downs[s] = p.down.map(cardFace);
      return p ? p.hand : h;
    });
  }
  b.verdict = judge(b.verdict ?? null, ev);
  switch (ev.type) {
    case 'show-started': Object.assign(b, { handNo: ev.handNo, leader: ev.leader, toAct: ev.leader, phase: 'play', giving: null, verdict: null }); break;
    case 'entry-made': b.verdict = null; break;
    case 'verdict': b.giving = { seat: ev.winner, to: ev.loser }; break;
    case 'round-ended': b.giving = null; if (ev.leader !== null) b.leader = ev.leader; break;
    case 'show-ended': b.totals = [...ev.totals]; break;
    case 'game-over': b.phase = 'over'; b.toAct = null; break;
    case 'next-turn': b.toAct = ev.seat; b.phase = ev.phase; b.leader = ev.leader; b.flash = null; if (ev.phase !== 'give') b.verdict = null; break;
    default: break;
  }
  return b;
}

/** Compares two boards, leaving out what exists only during a frame. */
export function sameBoard(a, b) {
  const strip = (x) => { const c = copy(x); for (const k of TRANSIENT) delete c[k]; return JSON.stringify(c); };
  return strip(a) === strip(b);
}

const BEAT = { 'show-started': 'deal', 'entry-made': 'entry', 'card-taken': 'take', 'pile-shuffled': 'shuffle', 'judge-called': 'call', 'card-revealed': 'reveal', verdict: 'verdict', 'entry-collected': 'collect', 'card-given': 'gift', 'no-gift': 'gift', 'round-ended': 'round' };

/** The frames of one action. ctx: { names, describe(event, names), privateOf(seat, seq), viewer }. A build step gives none. */
export function buildFrames(board, events, ctx) {
  const frames = [];
  let b = board;
  for (const ev of events) {
    if (ev.type === 'build-changed' || ev.type === 'game-started') continue;
    const next = reduceBoard(b, ev, ctx);
    const kind = BEAT[ev.type] || 'plain';
    if (ev.type === 'show-ended') frames.push({ board: { ...copy(b), totals: [...ev.totals], flash: null }, hold: Infinity, kind: 'show-end', modal: { kind: 'show', event: copy(ev) } });
    frames.push({ board: next, hold: next.note ? HOLD.note : (HOLD[kind] || 0), kind, log: ev.type === 'show-ended' ? null : ctx.describe(ev, ctx.names), logKind: ev.type === 'show-started' || ev.type === 'game-over' ? 'hand' : 'info' });
    b = next;
  }
  return events.some((ev) => ev.type === 'build-changed') ? [] : frames;
}

// scoring.js - the points of a show and the result of a game (R14).

import { isCat } from './cards.js';

/** The points of one hand: { dogs, cats, points }. */
export function handPoints(hand, params) {
  const cats = hand.filter(isCat).length;
  const dogs = hand.length - cats;
  return { dogs, cats, points: dogs * params.dogPoints + cats * params.catPoints };
}

/**
 * The result: lowest total wins, ties are shared, there is no tiebreak.
 * { totals, showScores, winners, shared, tiebreakUsed: false, tiedOnTotal (the winners), winningScore,
 *   margin (the next-best total less the winner's), ranking [{ seat, total, finished, rank }], shows }
 * `finished` is how many shows that seat finished: for information only.
 */
export function gameResult(state) {
  const totals = [...state.totals];
  const best = Math.min(...totals);
  const seats = totals.map((_, s) => s);
  const winners = seats.filter((s) => totals[s] === best);
  const sorted = [...totals].sort((a, b) => a - b);
  return {
    totals,
    showScores: state.handLog.map((h) => [...h.scores]),
    winners,
    shared: winners.length > 1,
    tiebreakUsed: false,
    tiedOnTotal: winners,
    winningScore: best,
    margin: sorted[1] - sorted[0],
    ranking: seats.sort((a, b) => totals[a] - totals[b] || a - b).map((s) => ({ seat: s, total: totals[s], finished: state.showsFinished[s], rank: 1 + totals.filter((t) => t < totals[s]).length })),
    shows: state.handLog.length,
  };
}

// hard.js - Medium's judgement, tested. It takes the choices Medium likes best, guesses the hidden cards many times over (the entry
// is a lie as often as it believes, and it believes a player less who has been caught), plays each choice out to the end of the
// show in every guess (playout.js), and makes the one that leaves it best placed to win the game.
//
// It sees only its view. The same guesses serve every choice. The number of games it imagines is fixed, so a move can be repeated and
// its time says nothing about what it is up to; the clock is only a safety net.

import { recall, rngNext } from '../engine/index.js';
import { choices, doubts, look, pick, toAction, giveFrom } from './brain.js';
import { imagine, playOut, tableOf } from './playout.js';

export const HARD_GAMES = 1600; // imagined shows a decision
export const HARD_CHOICES = 8; // choices looked into
const CLOCK_FROM = 4; // guesses made before the clock is looked at
const TRUST = 6; // how many guesses Medium's own opinion counts for
const WORTH = 0.03; // what a point of Medium's worth is worth in chances of winning
const CLOSE = 0.012; // choices this near to the best are as good, and it may make any of them

/** How good these totals are for `me`: the share of the game won, or while it goes on a guess at the chance of winning it. */
export function standing(totals, target, me) {
  const most = Math.max(...totals);
  const least = Math.min(...totals);
  if (most >= target) return totals[me] === least ? 1 / totals.filter((t) => t === least).length : 0;
  const width = 2 + (target - most) * 0.3; // the further from the end, the less a lead is worth
  let sum = 0;
  for (const t of totals) sum += Math.exp((least - t) / width);
  return Math.exp((least - totals[me]) / width) / sum;
}

/** The choices worth looking into: every way of not entering, the likeliest entries, and both an honest one and a lie. */
export function shortlist(list, size) {
  const byWorth = [...list].sort((a, b) => b.worth - a.worth);
  const chosen = byWorth.filter((x) => x.kind !== 'enter');
  for (const x of [byWorth.find((y) => y.kind === 'enter' && y.lie), byWorth.find((y) => y.kind === 'enter' && !y.lie)]) if (x) chosen.push(x);
  for (const x of byWorth) if (chosen.length < size && !chosen.includes(x)) chosen.push(x);
  return chosen;
}

export function makeHard({ games = HARD_GAMES, width = HARD_CHOICES } = {}) {
  return {
    id: 'hard',
    label: 'Hard',
    fallback: 'medium',
    chooseAction(view, rng, ctx) {
      const u = rngNext(rng);
      if (view.phase === 'give') return giveFrom(view.hand);
      const p = look(view);
      const all = choices(p);
      if (!all.length) return { type: 'take', from: 'centre' };
      const list = shortlist(all, width);
      if (list.length === 1) return toAction(list[0], view.hand);
      const actions = list.map((x) => toAction(x, view.hand));
      const know = recall(view);
      const table = tableOf(p, doubts(view), know.held);
      const guesses = Math.ceil(games / list.length);
      const best = Math.max(...list.map((x) => x.worth));
      const sums = list.map((x) => TRUST * WORTH * Math.max(-6, x.worth - best));
      let made = 0;
      for (; made < guesses; made++) {
        if (made >= CLOCK_FROM && ctx && ctx.expired()) break;
        const world = imagine(view, p, know, rng);
        const luck = { s: (rngNext(rng) * 4294967296) | 0 };
        actions.forEach((a, i) => { sums[i] += standing(playOut(world, table, a, luck), view.params.target, view.seat); });
      }
      const scores = sums.map((x) => x / (made + TRUST));
      return actions[list.indexOf(pick(list.map((x, i) => Object.assign(x, { worth: scores[i] })), u, CLOSE / 2))];
    },
  };
}

export const hardBot = makeHard();

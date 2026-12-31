// preview.js - what clicking a card would do, worked out on the copy the kit hands over.

import { applyAction, getPlayBlockReason, buildStatus } from '../engine/index.js';

/** { card, give: true, to } when a card is to be given; else { card, up, status } after picking it; null when it can't be clicked. */
export function previewCard(sim, card) {
  if (sim.toAct === null || getPlayBlockReason(sim, sim.toAct, card) !== null) return null;
  if (sim.phase === 'give') return { card, give: true, to: sim.giving.to }; // never applied: it could deal the next show
  applyAction(sim, { type: 'play', card }, { silent: true });
  const { claim, ready, problem, lie } = buildStatus(sim);
  return { card, up: sim.build[sim.build.length - 1].up, status: { claim, ready, problem, lie } };
}

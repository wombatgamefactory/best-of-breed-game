// medium.js - works out how likely the entry is to be true from its own cards, the cards it has seen and what each player has done
// this show, puts a worth in points on every choice (brain.js) and makes the best one, or now and then one that is nearly as good.
// So it lies when a lie pays, and nobody can say when it will.

import { rngNext } from '../engine/index.js';
import { look, choices, pick, spreadFor, toAction, giveFrom } from './brain.js';

export const mediumBot = {
  id: 'medium',
  label: 'Medium',
  chooseAction(view, rng) {
    const u = rngNext(rng); // one number a decision, whatever it decides
    if (view.phase === 'give') return giveFrom(view.hand);
    const p = look(view);
    const list = choices(p);
    return list.length ? toAction(pick(list, u, spreadFor(p.turns)), view.hand) : { type: 'take', from: 'centre' }; // only cats, and due to lead
  },
};

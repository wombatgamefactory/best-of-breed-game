// easy.js - a beginner. It likes to tell the truth, plays the first thing that works, forgets what it has seen, and calls the judge
// on a feeling, except that it notices when it holds the very dogs somebody claims to have. It never thinks about what a choice costs.

import { wholeEntries, breedOf, isCat, wrongCards, rngNext, rngPick, CONSTANTS } from '../engine/index.js';

const ENTER_TRUE = 0.75; // beats with an honest entry when it has one
const ENTER_LIE = 0.3; // beats with a lie when it has nothing honest
const LEAD_LIE = 0.35; // starts a round with a lie
const FEELING = [0, 0.05, 0.1, 0.17, 0.26]; // calls, by the number of cards claimed

export const easyBot = {
  id: 'easy',
  label: 'Easy',
  chooseAction(view, rng) {
    const { hand, entry } = view;
    if (view.phase === 'give') {
      const cat = hand.find(isCat);
      return { type: 'give', card: cat && rngNext(rng) < 0.7 ? cat : rngPick(rng, hand) };
    }
    const entries = wholeEntries(view);
    const size = (a) => a.up.length + a.down.length;
    const honest = entries.filter((a) => !wrongCards(breedOf(a.up[0]), a.down).length);
    // a beginner's lie: small, with one wrong card in it, the cat if it has one
    const lies = entries.filter((a) => size(a) <= 3 && wrongCards(breedOf(a.up[0]), a.down).length === 1);
    const catLies = lies.filter((a) => a.down.some(isCat));
    const lie = () => rngPick(rng, catLies.length && rngNext(rng) < 0.7 ? catLies : lies);
    if (!entry) {
      if (!entries.length) return { type: 'take', from: 'centre' };
      if (lies.length && rngNext(rng) < LEAD_LIE) return lie();
      const most = Math.max(...honest.map(size));
      const big = honest.filter((a) => size(a) === most);
      return rngPick(rng, rngNext(rng) < 0.7 ? big : honest);
    }
    if (entry.hidden) {
      const mine = hand.filter((c) => breedOf(c) === entry.breed).length;
      const sure = mine + entry.count > CONSTANTS.COPIES;
      if (rngNext(rng) < (sure ? 0.8 : FEELING[entry.count])) return { type: 'call' };
    }
    if (honest.length && rngNext(rng) < ENTER_TRUE) {
      const least = Math.min(...honest.map(size));
      return rngPick(rng, honest.filter((a) => size(a) === least));
    }
    if (!honest.length && lies.length && rngNext(rng) < ENTER_LIE) return lie();
    return { type: 'take', from: entry.hidden && rngNext(rng) < 0.5 ? 'entry' : 'centre' };
  },
};

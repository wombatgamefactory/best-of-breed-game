// entries.js - what an entry is and when it beats another. THE one place for both rules: the engine, the build area, the hints
// and the bots all ask here.
//
// A CLAIM is what everybody can see of an entry: { count, breed, up }: how many cards, the breed on show, how many are face up.
// The hidden cards are count - up. Anything with those three fields will do (view.entry is one).

import { CONSTANTS } from './rules.js';
import { isCard, isCat, breedOf, breedWord, countWord } from './cards.js';

/** Why these cards, this way up, are not a legal entry, or null when they are (R4). */
export function entryProblem(up, down) {
  if (!Array.isArray(up) || !Array.isArray(down)) return 'An entry needs its face-up and its hidden cards.';
  const all = [...up, ...down];
  if (!all.length) return 'Pick a card first.';
  if (!all.every(isCard) || new Set(all).size !== all.length) return 'Those are not cards of this game.';
  if (all.length > CONSTANTS.MAX_ENTRY) return 'An entry is four cards at most.'; // R4.1
  if (up.some(isCat)) return 'A cat is always hidden.'; // R4.5
  if (!up.length) return all.every(isCat) ? 'A cat needs a dog to hide behind.' : 'Show at least one dog.'; // R4.2, R4.3
  if (up.some((c) => breedOf(c) !== breedOf(up[0]))) return 'The dogs on show must all be one breed.'; // R4.4
  if (all.length > 1 && !down.length) return 'Hide at least one card.'; // R4.3
  return null;
}

/** The claim of a legal entry. */
export const claimOf = (up, down) => ({ count: up.length + down.length, breed: breedOf(up[0]), up: up.length });

/** How claim `a` beats claim `b`: 'cards', 'breed' or 'up'; null when it doesn't (R6). */
export function beatWay(a, b) {
  if (a.count !== b.count) return a.count > b.count ? 'cards' : null; // R6.1
  if (a.breed !== b.breed) return a.breed > b.breed ? 'breed' : null; // R6.2
  return a.up > b.up ? 'up' : null; // R6.3
}
export const beats = (a, b) => beatWay(a, b) !== null;

/** The hidden cards that make a claim of `breed` a lie (R4.7): cats and other breeds. */
export const wrongCards = (breed, down) => down.filter((c) => breedOf(c) !== breed);

/** 'three poodles'. */
export const claimText = (claim) => `${countWord(claim.count)} ${breedWord(claim.breed, claim.count)}`;
/** 'three poodles (two face up, one hidden)'; just 'one Great Dane' when nothing is hidden and one card is there. */
export function entryText(claim) {
  const hidden = claim.count - claim.up;
  if (claim.count === 1) return claimText(claim);
  return `${claimText(claim)} (${hidden ? `${countWord(claim.up)} face up, ${countWord(hidden)} hidden` : 'none hidden'})`;
}

/** What would beat `claim`, in words: 'more than two cards, or two Dalmatians or bigger, or two poodles with more face up'. */
export function needText(claim) {
  const parts = [];
  if (claim.count < CONSTANTS.MAX_ENTRY) parts.push(`more than ${countWord(claim.count)} card${claim.count === 1 ? '' : 's'}`);
  if (claim.breed < CONSTANTS.BREEDS) parts.push(`${countWord(claim.count)} ${breedWord(claim.breed + 1, claim.count)}${claim.breed + 1 < CONSTANTS.BREEDS ? ' or bigger' : ''}`);
  if (claim.count > 1 && claim.up < claim.count - 1) parts.push(`${claimText(claim)} with more face up`);
  return parts.length ? parts.join(', or ') : 'nothing: no entry beats this one';
}

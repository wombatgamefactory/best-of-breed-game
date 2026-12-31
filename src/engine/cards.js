// cards.js - the deck: ids, faces and names.
//
// An ID names one physical card: dogs 'd-<1..8>-<a..e>', cats 'c-<1..8>' (the breed it is dressed as). A FACE is what a player
// sees on it: 'dog-5', 'cat-3'. The five poodles have one face, so a view or an event that speaks of a card in somebody else's
// hands always gives the FACE: the letter in an id would let a player follow one poodle round the table, which nobody can do
// with real cards. Faces are also the art ids.

import { CONSTANTS } from './rules.js';

/** The breeds by number (R1.2): names[0] is unused. */
export const BREED_NAMES = [null, 'Chihuahua', 'Westie', 'Shiba Inu', 'Blue heeler', 'Poodle', 'Dalmatian', 'Old English sheepdog', 'Great Dane'];
/** The same in the middle of a sentence. */
const IN_TEXT = [null, 'chihuahua', 'Westie', 'Shiba Inu', 'blue heeler', 'poodle', 'Dalmatian', 'Old English sheepdog', 'Great Dane'];
const COPIES = 'abcdefghij';

/** { id, cat, breed, face }; for a cat `breed` is only its costume. Null for a string that is no card of the game. */
const INFO = new Map();
for (let b = 1; b <= CONSTANTS.BREEDS; b++) {
  for (let k = 0; k < CONSTANTS.COPIES; k++) INFO.set(`d-${b}-${COPIES[k]}`, Object.freeze({ id: `d-${b}-${COPIES[k]}`, cat: false, breed: b, face: `dog-${b}`, order: b * 10 + k }));
}
for (let b = 1; b <= 8; b++) INFO.set(`c-${b}`, Object.freeze({ id: `c-${b}`, cat: true, breed: b, face: `cat-${b}`, order: 1000 + b }));

export const cardInfo = (id) => INFO.get(id) || null;
export const isCard = (id) => INFO.has(id);
export const isCat = (id) => INFO.get(id).cat;
/** The breed of a dog; 0 for a cat, which is never any breed (R1.3). */
export const breedOf = (id) => { const c = INFO.get(id); return c.cat ? 0 : c.breed; };
export const cardFace = (id) => INFO.get(id).face;

/** A face's facts: { face, cat, breed }. Null for anything else. */
export function faceInfo(face) {
  const m = /^(dog|cat)-([1-8])$/.exec(face);
  return m ? { face, cat: m[1] === 'cat', breed: Number(m[2]) } : null;
}

/** The whole deck. With fewer cats the last costumes are left out (RV2.1). */
export const fullDeck = (cats = 8) => [...INFO.values()].filter((c) => !c.cat || c.breed <= cats).map((c) => c.id);

/** A sorted copy: dogs from small to big, cats last. */
export const sortCards = (ids) => [...ids].sort((a, b) => INFO.get(a).order - INFO.get(b).order);
export const sortFaces = (faces) => [...faces].sort((a, b) => (a[0] === b[0] ? (a < b ? -1 : a > b ? 1 : 0) : a[0] === 'd' ? -1 : 1));

/** 'Poodle', 'Cat dressed as a Poodle'; takes an id or a face. */
export function cardName(x) {
  const c = INFO.get(x) || faceInfo(x);
  if (!c) return String(x);
  return c.cat ? `Cat dressed as ${c.breed === 7 ? 'an' : 'a'} ${BREED_NAMES[c.breed]}` : BREED_NAMES[c.breed];
}

const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four'];
export const countWord = (k) => COUNT_WORDS[k] || String(k);
/** 'poodle' / 'poodles', as in a sentence. */
export const breedWord = (breed, count = 1) => `${IN_TEXT[breed]}${count === 1 ? '' : 's'}`;
/** 'a cat', 'a poodle', 'an Old English sheepdog'; takes an id or a face. */
export function aCard(x) {
  const c = INFO.get(x) || faceInfo(x);
  return c.cat ? 'a cat' : `${c.breed === 7 ? 'an' : 'a'} ${breedWord(c.breed)}`;
}
/** 'a, b and c'. */
export const listWords = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

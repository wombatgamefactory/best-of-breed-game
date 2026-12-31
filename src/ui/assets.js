// assets.js - the game's half of the art plumbing: its id table and typed image helpers. Every image is asked for by its
// manifest id; missing art ends in a text chip. The generic half is the kit's (src/kit/assets.js), re-exported here.
// Keep BUILT_IN in step with assets/manifest.json (tests/kit/ui-node.mjs checks it). A card's id there is its FACE ('dog-5').

import { cardFace, cardName, isCard } from '../engine/index.js';
import { esc, img } from '../kit/assets.js';

export { esc, loadManifest, useManifest, assetUrl, builtInIds, chip, img, installImageFallback, resetAssets } from '../kit/assets.js';

const BUILT_IN = {
  'card-back': 'cards/card-back.webp', 'cat-symbol': 'cat-symbol.png', favicon: 'favicon.png',
  'hero-wide': 'hero-wide.webp', 'hero-tall': 'hero-tall.webp', 'table-texture': 'table-texture.webp',
};
for (let k = 1; k <= 8; k++) {
  BUILT_IN[`dog-${k}`] = `cards/dog-${k}.webp`;
  BUILT_IN[`cat-${k}`] = `cards/cat-${k}.webp`;
  BUILT_IN[`avatar-${k}`] = `avatar-${k}.webp`;
}

/** The id -> file table, as a fresh object (the port's art.builtIn). */
export const builtInTable = () => ({ ...BUILT_IN });

/** A card's picture, from an id (the player's own card) or a face. */
export function cardImg(card, { cls = '', alt = '' } = {}) {
  return img(isCard(card) ? cardFace(card) : card, { cls: `cardimg ${cls}`.trim(), alt, label: cardName(card), w: 300, h: 419 });
}
export const cardBackImg = (cls = '', alt = '') => img('card-back', { cls: `cardimg ${cls}`.trim(), alt, label: 'Hidden card', w: 300, h: 419 });
/** Seat k has avatar k + 1, of eight. */
export const avatarId = (seat) => `avatar-${(seat % 8) + 1}`;
export const avatar = (seat, cls = 'seat__avatar') => img(avatarId(seat), { cls, alt: '', label: '', w: 96, h: 96, fallback: `<span class="${esc(cls)}" aria-hidden="true"></span>` });

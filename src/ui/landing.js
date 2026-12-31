// landing.js - this game's content for the kit's setup page: the hero, the sub-line, the at-a-glance strip and How to play.
// How to play uses the words of the rule book, and reads the numbers a Playtest switch changes from deriveParams.

import { deriveParams, CONSTANTS, cardName } from '../engine/index.js';
import { GAME_NAME, RULEBOOK_URL, AT_A_GLANCE } from '../game-config.js';
import { assetUrl, img, cardImg, cardBackImg, esc } from './assets.js';

const icon = (d) => `<svg viewBox="0 0 40 40" aria-hidden="true"><path d="${d}" fill="none" stroke="#d9a21b" stroke-width="3" stroke-linecap="round"/></svg>`;
export const SUB_LINE = `A bluffing card game about a very grand dog show, where some of the dogs are a very cross cat in a costume. For ${AT_A_GLANCE.players} players: play against bots, or friends on one screen.`;
export const STRIP = [
  { icon: icon('M20 8a6 6 0 1 0 .1 0M8 34c0-8 5-13 12-13s12 5 12 13'), value: AT_A_GLANCE.players, label: 'Players' },
  { icon: icon('M20 5a15 15 0 1 0 .1 0M20 11v9l6 4'), value: AT_A_GLANCE.minutes, label: 'Minutes' },
  { icon: icon('M10 6h20v28h-20z'), value: AT_A_GLANCE.age, label: 'Ages' },
];

export function heroHtml() {
  const wide = assetUrl('hero-wide');
  const picture = img('hero-tall', { alt: GAME_NAME, cls: 'hero__img', label: GAME_NAME, w: 1000, h: 750 });
  return `<div class="hero__art"><picture>${wide ? `<source media="(min-width: 700px)" srcset="${wide}">` : ''}${picture}</picture></div>`;
}

const dog = (b) => cardImg(`dog-${b}`, { alt: cardName(`dog-${b}`) });
const back = () => cardBackImg('', 'A hidden card');
const cat = (b) => cardImg(`cat-${b}`, { alt: cardName(`cat-${b}`) });
const row = (cards) => `<span class="how__cards">${cards.join('')}</span>`;
const example = (cards, words) => `<figure class="how__example">${row(cards)}<figcaption>${words}</figcaption></figure>`;
const beat = (words, a, b) => `<li><span>${words}</span><span class="how__beat">${row(a)}<i>beats</i>${row(b)}</span></li>`;

export function howToPlayHtml(rules) {
  const p = deriveParams(rules, 4);
  const deal = [2, 3, 4, 5].map((n) => `${deriveParams(rules, n).dogsEach} with ${n} players`).join(', ');
  const taking = p.takeOut
    ? 'Then you are <b>out for the round</b>.'
    : 'Taking a card from the entry leaves you in the round; taking from the rescue centre puts you <b>out for the round</b>.';
  return `<div class="how"><p class="how__lead">It is the grandest dog show in the land. You show the judge one fine poodle, and promise that the others are just the same. Be the first to get all your dogs, and your cats, into the show.</p>
    <ol class="how__steps">
      <li><h3>The cards</h3><p>${p.deck - p.cats} dogs in eight breeds, five of each: the bigger the number, the bigger the breed. And ${p.cats} cats, badly dressed as dogs. Every show, each player gets one cat and some dogs (${deal}).</p>
        ${row([1, 2, 3, 4, 5, 6, 7, 8].map(dog))}</li>
      <li><h3>An entry</h3><p>One to ${CONSTANTS.MAX_ENTRY} cards that you say are all one breed. One card is always face up. With two or more, at least one is face up and at least one is hidden. The face-up cards must match; the hidden ones can be anything.</p>
        ${example([dog(5), dog(5), back()], 'This says <b>"three poodles"</b>.')}</li>
      <li><h3>Cats</h3><p>A cat is always played face down, so it can never be played alone. A cat is never the right breed, whatever it is wearing: an entry with a cat in it is always a lie.</p>
        ${example([cat(5), cat(8), cat(6)], 'All cats work the same way.')}</li>
      <li><h3>Your turn: beat it</h3><p>Play a better entry. The old one goes to the discard pile, and nobody looks at its hidden cards. A better entry has:</p>
        <ul class="how__ways">${beat('<b>More cards</b>, of any breed', [dog(1), back()], [dog(8)])}
        ${beat('Or as many cards, and a <b>bigger breed</b>', [dog(6), back()], [dog(5), back()])}
        ${beat('Or as many of the same breed, with <b>more face up</b>', [dog(5), dog(5), back()], [dog(5), back(), back()])}</ul></li>
      <li><h3>Or take one</h3><p>Take a face-down card from the entry, or the top card of the rescue centre, and look at it in secret. ${taking}</p></li>
      <li><h3>Or call the judge</h3><p>All the hidden cards are turned over. <b>A lie:</b> the owner takes the whole entry back, you give them a card, and you lead. <b>The truth:</b> you take the whole entry, and its owner gives you a card (if they have one) and leads.</p></li>
      <li><h3>The end of a round</h3><p>A round also ends when everyone except the owner is out. The owner discards the entry, unseen, and leads the next round.</p></li>
      <li><h3>The end of a show</h3><p>The show ends as soon as somebody has no cards and their last entry is safe (somebody beats it, the judge finds it true, or it is still there when the round ends), or when they give their last card away. Everyone else scores <b>1 point for each dog and ${p.catPoints} for each cat</b> still in hand. Points are bad.</p></li>
      <li><h3>Winning</h3><p>With three or more players, the game ends when somebody has ${p.target} points or more. With two players, ${deriveParams(rules, 2).target}. The lowest total wins.</p></li>
    </ol>
    <p class="how__link"><a href="${esc(RULEBOOK_URL)}" target="_blank" rel="noopener" data-action="rulebook">Read the full rule book</a></p></div>`;
}

/**
 * setup.syncExtras: the first seat is called "You" only while it is the one person at the table. A bot there, or one of
 * several people, can't be "You" (the table would read "You say" to somebody else): it is Charles, who is free while at most
 * four play. With five there is no name left, and the box is emptied, so the kit's own name is used.
 * A name somebody has typed is never touched.
 */
export function syncNames(form) {
  const box = form.elements.name0;
  if (!box || (box.value !== 'You' && box.value !== (box.dataset.given ?? 'Charles'))) return;
  const players = Number(form.querySelector('input[name="players"]:checked')?.value || 4);
  const people = Array.from({ length: players }, (_, i) => form.elements[`type${i}`]?.value).filter((t) => t === 'human').length;
  const name = form.elements.type0?.value === 'human' && people === 1 ? 'You' : players <= 4 ? 'Charles' : '';
  box.value = name;
  box.dataset.given = name;
}

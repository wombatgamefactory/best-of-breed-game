// text.js - the sentences the page shows. Pure functions of data: public things and the reader's own cards only.

import { VARIANTS, claimText, cardName, cardInfo, faceInfo, listWords, countWord, breedWord, aCard, describeEvent } from '../engine/index.js';

export const isYou = (name) => name === 'You';
export const poss = (name) => (isYou(name) ? 'your' : `${name}’s`);
export const obj = (name) => (isYou(name) ? 'you' : name);
export const verb = (name, third, second) => (isYou(name) ? second : third);
export const cap = (s) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;
export const points = (k) => `${k} point${k === 1 ? '' : 's'}`;
export const cardsWord = (k) => `${k} card${k === 1 ? '' : 's'}`;

/** 'Loretta says' / 'You say'. */
export const says = (name) => `${name} ${verb(name, 'says', 'say')}`;

/** What the seat on show should do now. `stuck` = nothing held can beat the entry. */
export function turnPrompt(view, names, { stuck = false, onlyCats = false } = {}) {
  if (view.phase === 'give') return `You win the call. Choose a card to give ${obj(names[view.giving.to])}.`;
  if (onlyCats) return 'You should lead, but you hold only cats. Take a card from the rescue centre.';
  if (!view.entry) return 'Your turn: you lead. Put an entry into the show.';
  const hidden = view.entry.hidden;
  if (stuck) return `Your turn. You can’t beat this one: take one${hidden ? ' or call the judge' : ''}.`;
  return `Your turn. Beat it, ${hidden ? 'take one or call the judge' : 'or take one'}.`;
}
export function waitingText(board, names) {
  if (board.phase === 'over') return 'Game over.';
  if (board.toAct === null) return '';
  const who = names[board.toAct];
  return `${who} ${verb(who, 'is', 'are')} ${board.phase === 'give' ? 'choosing a card to give' : 'thinking'}...`;
}

/** 'two face up, one hidden'. */
export function faceWords(entry) {
  if (!entry.hidden) return 'all face up: nothing to doubt';
  return `${countWord(entry.up)} face up, ${countWord(entry.hidden)} hidden`;
}

/** What makes a lie, from the hidden cards that are wrong: 'one is a cat', 'two are cats and one is a westie'. */
export function lieWords(wrong) {
  const groups = new Map();
  for (const c of wrong) {
    const info = cardInfo(c) || faceInfo(c);
    const key = info.cat ? 'cat' : `dog-${info.breed}`;
    groups.set(key, [...(groups.get(key) || []), c]);
  }
  return listWords([...groups.entries()].map(([key, list]) => {
    const one = list.length === 1;
    const thing = key === 'cat' ? (one ? 'a cat' : 'cats') : (one ? aCard(list[0]) : breedWord(cardInfo(list[0])?.breed ?? faceInfo(list[0]).breed, list.length));
    return `${countWord(list.length)} ${one ? 'is' : 'are'} ${thing}`;
  }));
}

/** The line under the build: what will be claimed and whether it is true. */
export function buildSay(status) {
  if (!status.claim) return '';
  return `You will say: ${claimText(status.claim)}.`;
}
export function buildTruth(status) {
  if (!status.claim) return '';
  if (status.lie) return `That is a lie: ${lieWords(status.wrong)}.`;
  return status.claim.count === status.claim.up ? 'True, and face up: nobody can doubt it.' : 'That is the truth.';
}

export function previewText(hint, names) {
  if (!hint) return '';
  if (hint.give) return `Give ${obj(names?.[hint.to] ?? 'them')} this ${/^c-/.test(hint.card) ? 'cat' : cardName(hint.card)}? Click it, or tap it again, to give it.`;
  return `${cardName(hint.card)}: goes in ${hint.up ? 'face up' : 'face down'}.${hint.status.claim ? ` You would say: ${claimText(hint.status.claim)}.` : ''}`;
}

export const tiebreakText = (result, names) => (result.shared ? `${listWords(result.winners.map((s) => names[s]))} are level on ${points(result.winningScore)}, so they share the win.` : '');
export const showEndText = (event, names) => describeEvent(event, names);

/** The non-standard rules in words. */
export const rulesText = (rules) => `${VARIANTS.filter((v) => rules[v.name] !== v.default).map((v) => `${v.label}: ${v.valueLabels[rules[v.name]].toLowerCase()}`).join('; ')}.`;

// ---------- the two big choices: what each one will do ----------

/** True when nobody but the owner would be left in the round once `me` is out. */
export const endsRound = (board, me) => board.out.every((out, s) => out || s === me || s === board.entry.seat);

/** What taking a card does, from the entry or from the rescue centre. */
export function takeText(board, me, names, takeOut, from) {
  if (from === 'entry' && !takeOut) return 'You stay in the round.';
  const owner = names[board.entry.seat];
  if (!endsRound(board, me)) return 'Then you sit out this round.';
  const finishes = board.counts[board.entry.seat] === 0;
  return `That ends the round: ${poss(owner)} entry gets through${finishes ? `, and ${obj(owner)} ${verb(owner, 'finishes', 'finish')} the show` : ''}.`;
}

/** What calling the judge risks. */
export function callText(board, me, names) {
  const owner = names[board.entry.seat];
  const total = board.entry.count;
  const none = board.counts[board.entry.seat] === 0;
  const all = total === 1 ? 'the card' : total === 2 ? 'both cards' : `all ${total} cards`;
  return {
    lie: `${cap(owner)} ${verb(owner, 'takes', 'take')} it back, and you give ${obj(owner)} a card.`,
    truth: none ? `You take ${all}, and ${obj(owner)} ${verb(owner, 'finishes', 'finish')} the show.` : `You take ${all}, plus one from ${obj(owner)}.`,
  };
}

// ---------- the judge ----------

/** The verdict in three words, once every hidden card is over. */
export function verdictTitle(v) {
  if (v.lie === null) return '';
  if (!v.lie) return 'It was the truth!';
  return v.wrong.some((f) => f.startsWith('cat-')) ? 'It’s a cat!' : 'Wrong dog!';
}

/** Who takes what after the verdict. `v` = the board's verdict. */
export function verdictAftermath(v, names) {
  if (v.lie === null) return '';
  const owner = names[v.owner];
  const caller = names[v.caller];
  if (v.lie) return `${cap(owner)} ${verb(owner, 'takes', 'take')} the entry back. ${cap(caller)} ${verb(caller, 'gives', 'give')} ${obj(owner)} a card and ${verb(caller, 'leads', 'lead')}.`;
  return `${cap(caller)} ${verb(caller, 'takes', 'take')} the whole entry. ${cap(owner)} ${verb(owner, 'gives', 'give')} ${obj(caller)} a card, if ${isYou(owner) ? 'you have' : 'there is'} one.`;
}

// describe.js - plain-English lines for actions and events. Pure: data in, strings out. `names` is the page's label for each seat
// ('You', 'Loretta', 'Easy bot 2'); a seat called "You" gets second-person verbs. Every line may be read by the whole table: it is
// made from a public event, so it can't tell a secret. noteText() is the one for private notes.

import { entryText, claimText } from './entries.js';
import { aCard, cardName, listWords } from './cards.js';

export const seatName = (seat, names) => (names && names[seat] ? names[seat] : `Seat ${seat + 1}`);
const isYou = (who) => who === 'You';
const verb = (who, third, second) => (isYou(who) ? second : third);
const poss = (who) => (isYou(who) ? 'your' : `${who}’s`);
const obj = (who) => (isYou(who) ? 'you' : who);
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (k, one, many) => `${k} ${k === 1 ? one : many}`;

/** A button's or a report's words for an action. */
export function describeAction(a) {
  switch (a && a.type) {
    case 'enter': return 'Enter these cards';
    case 'commit': return 'Enter them';
    case 'play': return `Pick ${cardName(a.card)}`;
    case 'turn': return `Turn over ${cardName(a.card)}`;
    case 'putBack': return a.card ? `Put back ${cardName(a.card)}` : 'Put them back';
    case 'take': return a.from === 'entry' ? 'Take a hidden card' : 'Take from the rescue centre';
    case 'call': return 'Call the judge';
    case 'give': return `Give ${cardName(a.card)}`;
    default: return '';
  }
}

/** One log line per event, or null for an event not worth a line. */
export function describeEvent(ev, names) {
  const who = (s) => seatName(s, names);
  const me = ev.seat === undefined || ev.seat === null ? '' : who(ev.seat);
  switch (ev.type) {
    case 'game-started': return `New game for ${ev.players} players (${ev.rulesCode === 'std' ? 'standard rules' : `playtest rules: ${ev.rulesCode}`}).`;
    case 'show-started': {
      const l = who(ev.leader);
      const why = ev.why === 'random' ? 'picked at random' : ev.why === 'tie' ? 'picked at random from those with the most points in the last show' : 'with the most points in the last show';
      return `Show ${ev.handNo + 1}: ${l} ${verb(l, 'leads', 'lead')}, ${why}.`;
    }
    case 'entry-made': {
      const last = ev.left === 0 ? ` ${me} ${verb(me, 'has', 'have')} no cards left: only a call that finds a lie can stop the show ending.` : '';
      return `${me} ${ev.lead ? verb(me, 'leads', 'lead') : `${verb(me, 'beats', 'beat')} it with`} ${entryText(ev)}.${last}`;
    }
    case 'card-taken': {
      const out = ev.out ? ` and ${verb(me, 'is', 'are')} out for the round` : '';
      if (!ev.got) return `There are no cards left in the rescue centre or the discard pile, so ${obj(me)} ${verb(me, 'takes', 'take')} nothing${out}.`;
      if (ev.onlyCats) return `${me} should lead, but ${verb(me, 'has', 'have')} only cats: ${verb(me, 'takes', 'take')} a card from the rescue centre${out}.`;
      return `${me} ${verb(me, 'takes', 'take')} ${ev.from === 'entry' ? `a hidden card from ${poss(who(ev.owner))} entry` : 'a card from the rescue centre'}${out}.`;
    }
    case 'pile-shuffled': return 'The rescue centre is empty: the discard pile is shuffled to make a new one.';
    case 'judge-called': return `${me} ${verb(me, 'calls', 'call')} the judge on ${poss(who(ev.owner))} ${claimText(ev)}.`;
    case 'card-revealed': return `The hidden card${ev.of > 1 ? ` (${ev.i + 1} of ${ev.of})` : ''} is ${aCard(ev.face)}.`;
    case 'verdict': return ev.lie ? `It was a lie: ${listWords(ev.wrong.map(aCard))}.` : 'It was the truth.';
    case 'entry-collected': return `${me} ${verb(me, 'takes', 'take')}${ev.seat === ev.owner ? ' back' : ''} the whole entry, ${plural(ev.faces.length, 'card', 'cards')}.`;
    case 'card-given': return `${me} ${verb(me, 'gives', 'give')} ${obj(who(ev.to))} a card, face down.`;
    case 'no-gift': return `${me} ${verb(me, 'has', 'have')} no card to give.`;
    case 'round-ended': {
      if (ev.how === 'no-entry') return `Nobody has a dog to lead. A new round starts, and ${who(ev.leader)} ${verb(who(ev.leader), 'leads', 'lead')}.`;
      if (ev.how === 'all-out') {
        const o = who(ev.owner);
        const safe = `Nobody called the judge: ${poss(o)} entry is safe and goes to the discard pile, unseen`;
        return ev.leader === null ? `${safe}.` : `${safe}. ${o} ${verb(o, 'leads', 'lead')} the next round.`;
      }
      if (ev.how === 'beaten') return `${capital(poss(who(ev.owner)))} last entry has been beaten, so it is safe.`;
      return ev.leader === null ? null : `${who(ev.leader)} ${verb(who(ev.leader), 'leads', 'lead')} the next round.`;
    }
    case 'show-ended': {
      const f = who(ev.finished);
      return `Show ${ev.handNo + 1} is over: all ${poss(f)} cards got in. Points: ${ev.scores.map((x, s) => `${who(s)} ${x}`).join(', ')}.`;
    }
    case 'game-over': {
      const w = ev.winners.map(who);
      const pts = plural(ev.winningScore, 'point', 'points');
      return ev.shared ? `${listWords(w)} share the win on ${pts}.` : `${w[0]} ${verb(w[0], 'wins', 'win')} with ${pts}, the lowest total.`;
    }
    default: return null;
  }
}

/** A private note in words, for its own seat only: 'The card you took from Loretta’s entry was a cat.' */
export function noteText(note, names) {
  const who = (s) => obj(seatName(s, names));
  const what = listWords(note.faces.map(aCard));
  switch (note.type) {
    case 'took': return note.from === 'entry' ? `The card you took from ${who(note.owner)} was ${what}.` : `The card you took from the rescue centre was ${what}.`;
    case 'lost': return `${seatName(note.to, names)} took ${what} from your entry.`;
    case 'got': return `${seatName(note.from, names)} gave you ${what}.`;
    case 'gave': return `You gave ${who(note.to)} ${what}.`;
    case 'hid': return `You hid ${what}.`;
    case 'discarded': return `Your hidden ${note.faces.length === 1 ? 'card' : 'cards'}, ${what}, went to the discard pile unseen.`;
    default: return '';
  }
}

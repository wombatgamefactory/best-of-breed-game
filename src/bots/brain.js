// brain.js - the judgement Medium and Hard share: how likely an entry is to be true, and what each choice is worth.
//
// It works on a POSITION, a small table of numbers that holds only what the player to act could know. look(view) makes one from a
// view, with everything the player remembers; Hard's imagined games make a plainer one (playout.js). A worth is in points: what
// the choice does to my own cards, less a share of what it does to everybody else's.
//
//   me, n, params, counts   as in the view
//   c          my cards by breed; c[0] is my cats
//   seen       by breed: how many of its dogs the whole table knows to be out of play or on show
//   entry      { seat, breed, count, up, hidden, first, left }: `first` was hidden when it was entered, `left` is in its owner's hand
//   after      how many players can still act on this entry if I leave it
//   rivals     how many players can act on an entry of mine
//   r, total, cats   dogs of the entry's breed, cards and cats that I can't place
//   knownDogs  dogs of the entry's breed its owner very probably had when it made it; knownCat: how surely its owner holds a cat
//   doubt      how ready I am to think its owner lies: 1 is normal
//   shown      my cards that the table has seen go into my hand, by breed; myDoubt how far it doubts me
//   turns      turns taken so far this show
//   tookWrong  true when I took a wrong card out of this very entry; tookRight how many right ones

import { CONSTANTS, beats, recall, faceInfo, breedOf } from '../engine/index.js';

const { BREEDS, COPIES, MAX_ENTRY } = CONSTANTS;

/** The weights, set by playing the bot against itself. All in points unless they are chances. */
export const K = {
  cat: 0.19, // what a cat costs beyond its points: it can't go in alone
  pair: 0.35, // what each further dog of a breed I hold saves me: it can be entered honestly
  big: 0.32, // what holding the biggest breed is worth; smaller ones in proportion
  // How far a claim is to be believed: BELIEVE[up][hidden] + odds x (how likely they are to have the cards, as log odds)
  believe: [[], [0, 1.55, 1.12, 0.93], [0, 0.79, 0.89], [0, 0.95]],
  odds: 0.36,
  many: -0.14, // added for each player above three: with more rivals to beat, more people lie
  shy: 0.87, // what lying costs a player who would rather not
  catLie: 0.6, // how much readier to lie somebody is who is known to hold a cat (log odds)
  catInLie: 0.62, // the chance that a wrong card is a cat
  // The chance that somebody calls the judge on an entry of mine, as log odds: a start, less for a claim that looks true, more for
  // each further player who may call, and more when it is my last entry
  call: [0.7, -1.28, -0.17, -0.56],
  lead: 3.4, // leading the next round
  gift: 2.34, // the card somebody gives me after a call
  caught: 3.56, // catching a liar, beyond the cards that change hands
  burnt: 0.53, // how heavily a wrong call weighs, against what it costs in cards
  out: 0.8, // taking a card, beyond the card: I am out for the round
  known: 1.13, // how much of an honest entry's gain is real: its cards were easy to enter anyway
  hold: 0.61, // what the size of an entry is worth as a way to keep the lead
  rest: 0.58, // how much of a hand's cost is saved by a show going on
  finish: 2.57, // ending the show with an empty hand
  spread: 0.32, // how far from the best a choice may be and still be made now and then
};
const LONG_SHOW = 40; // turns after which a show is dragging, and players try other things: two players can hand the same cards to and fro for ever

// ---------- counting ----------

const CHOOSE = Array.from({ length: 49 }, () => new Float64Array(49));
for (let i = 0; i <= 48; i++) { CHOOSE[i][0] = 1; for (let j = 1; j <= i; j++) CHOOSE[i][j] = CHOOSE[i - 1][j - 1] + (j < i ? CHOOSE[i - 1][j] : 0); }
/** The chance that `drawn` cards out of `total`, of which `good` are right, hold at least `need` right ones. */
export function atLeast(total, good, drawn, need) {
  if (need <= 0) return 1;
  if (good < need || drawn < need) return 0;
  if (drawn >= total) return 1;
  let p = 1;
  for (let i = 0; i < need; i++) if (drawn - i <= total - good) p -= (CHOOSE[good][i] * CHOOSE[total - good][drawn - i]) / CHOOSE[total][drawn];
  return p < 0 ? 0 : p;
}

const logit = (x) => { const y = x < 0.01 ? 0.01 : x > 0.98 ? 0.98 : x; return Math.log(y / (1 - y)); };
const chance = (l) => 1 / (1 + Math.exp(-l));
/** The log odds that a claim is true, when `q` is the chance that whoever makes it has the cards. */
const believed = (q, up, hidden, n) => K.believe[up][hidden] + K.odds * logit(q) + K.many * (n - 3);

/** How likely the owner of the entry had all the dogs it claims to have hidden. */
export function couldHave(p) {
  const { entry: e } = p;
  const known = Math.min(p.knownDogs, e.first);
  return atLeast(p.total - known, p.r - known, p.counts[e.seat] + e.first - known, e.first - known);
}

/** How likely the hidden cards still in the entry are all the breed on show. */
export function truth(p) {
  const e = p.entry;
  if (!e.hidden) return 1;
  if (p.r < e.hidden) return 0; // I can see that it isn't so
  let t = p.r < e.first ? 0 : chance(believed(couldHave(p), e.up, e.first, p.n) - Math.log(p.doubt) - K.catLie * p.knownCat);
  const gone = e.first - e.hidden;
  if (p.tookWrong) t = Math.max(t, 0.6); // most lies have one wrong card, and it is in my hand
  else if (gone > p.tookRight) t += (1 - t) * 0.75 * ((gone - p.tookRight) / e.first); // somebody may have it
  return t;
}

/**
 * How likely my own claim looks true to the table: to somebody who holds, say, one dog of the breed half the time, and who
 * remembers the cards of mine that everybody has seen (p.shown, by breed, cats in shown[0]).
 */
export function looksTrue(p, breed, up, hidden, size) {
  if (!hidden) return 1;
  const known = p.shown[breed];
  const need = hidden - Math.max(0, known - up);
  const fresh = Math.max(0, up - known); // dogs on show that nobody knew I had
  const good = COPIES - p.seen[breed] - Math.max(known, up);
  if (need > good) return 0;
  let open = 0;
  for (const k of p.shown) open += k;
  const drawn = Math.max(0, size - open - fresh);
  const total = Math.max(drawn + 1, p.params.deck - 9 - open - fresh);
  const q = 0.5 * atLeast(total, good, drawn, need) + 0.5 * atLeast(total, good - 1, drawn, need);
  if (drawn < need) return 0.001; // they have seen my whole hand
  return chance(believed(q, up, hidden, p.n) - Math.log(p.myDoubt) - (p.shown[0] ? K.catLie : 0));
}

// ---------- what cards are worth ----------

/** What the cards of `c` cost me: their points, less what they are good for. */
export function handCost(c, catPoints) {
  let x = c[0] * (catPoints + K.cat);
  for (let b = 1; b <= BREEDS; b++) if (c[b]) x += c[b] - K.pair * (c[b] - 1) - (K.big * b) / BREEDS;
  return x;
}
export const points = (c, catPoints) => { let x = c[0] * catPoints; for (let b = 1; b <= BREEDS; b++) x += c[b]; return x; };

/** The kind of card (0 for a cat) I would soonest give away or hide, never of breed `not`; -1 when there is none. */
function worst(c, not) {
  if (c[0]) return 0;
  let best = -1; let most = -9;
  for (let b = 1; b <= BREEDS; b++) {
    if (!c[b] || b === not) continue;
    const x = (c[b] > 1 ? -K.pair : 0) - (c[b] === 1 ? (K.big * b) / BREEDS : 0);
    if (x > most) { most = x; best = b; }
  }
  return best;
}
export const giftOf = (c) => worst(c, -1);
const giftWorth = (c, catPoints) => { const g = giftOf(c); return g < 0 ? 0 : g === 0 ? catPoints + K.cat : 1; };

// ---------- the choices ----------

/** What the others hold, in points, on average. */
function othersCost(p) {
  let x = 0;
  for (let s = 0; s < p.n; s++) if (s !== p.me) x += p.counts[s];
  return (x / (p.n - 1)) * p.cardCost;
}
/** What it means to me that the show ends now, with `mine` points in my hand and `theirs` on average in the others'. */
const ending = (mine, theirs) => K.rest * (theirs - mine);
/** How close a player with `left` cards is to ending the show if this entry stands. */
const threat = (left) => (left === 0 ? 1 : left === 1 ? 0.7 : left === 2 ? 0.3 : left === 3 ? 0.12 : 0);

/**
 * Every choice worth thinking about, with its worth: { kind: 'call' | 'entry' | 'centre' } or { kind: 'enter', breed, up, down: counts by kind, lie }.
 * An entry is filled with true dogs as far as it goes, then with cats first, or with no cat but the dogs that are of least use.
 */
export function choices(p) {
  const { c, params, n } = p;
  const share = 1 / (n - 1);
  const catPoints = params.catPoints;
  const out = [];
  const cost = handCost(c, catPoints);
  const mine = points(c, catPoints);
  const theirs = othersCost(p);
  let size = 0;
  for (const k of c) size += k;
  const e = p.entry;
  if (e) {
    const t = truth(p);
    const danger = threat(e.left);
    // left alone, the owner's entry stands unless somebody after me calls or beats it
    const stands = danger * 0.75 ** p.after;
    const unknown = p.cardCost;
    const over = ending(mine + 1, theirs);
    // the card itself, and an owner who gets nearer to the end
    out.push({ kind: 'centre', worth: -(unknown + K.cat * (unknown - 1) / 2 - 0.1) - K.out + stands * over });
    if (e.hidden) {
      const wrong = (1 - t) * Math.min(1, 1.15 / e.hidden);
      const cat = wrong * K.catInLie;
      const dog = 1 - (c[e.breed] ? K.pair : 0) - (c[e.breed] ? 0 : (K.big * e.breed) / BREEDS);
      // taking a wrong card also takes the owner off the hook
      out.push({ kind: 'entry', worth: -((1 - cat) * dog + cat * (catPoints + K.cat)) - wrong * 0.25 * share - K.out + stands * over });
      const g = giftWorth(c, catPoints);
      const back = e.count + K.catInLie * (catPoints - 1); // what the owner takes back
      const right = K.caught + g + K.lead + share * (back + g) - danger * ending(mine, theirs) + (size === 1 ? K.finish + ending(0, theirs) : 0);
      const pile = e.count * (1 - K.pair) + (e.left ? K.gift : 0);
      const wrongCall = -K.burnt * (pile + share * (e.left ? 1.5 : 0) + share * K.lead) + (e.left <= 1 ? ending(mine + e.count, theirs) : 0);
      out.push({ kind: 'call', worth: (1 - t) * right + t * wrongCall, t });
    }
  }
  const ends = e && e.left === 0; // beating it ends the show
  const rest = c.slice();
  const m = p.rivals;
  const callers = (looks, last) => (looks < 0.01 ? 0.97 : m ? chance(K.call[0] + K.call[1] * logit(looks) + K.call[2] * Math.log(m) + (last ? K.call[3] : 0)) : 0);
  for (let b = 1; b <= BREEDS; b++) {
    if (!c[b]) continue;
    for (let up = Math.min(c[b], MAX_ENTRY - 1); up >= 1; up--) {
      for (let hidden = up === 1 ? 0 : 1; hidden <= MAX_ENTRY - up && up + hidden <= size; hidden++) {
        const count = up + hidden;
        if (e && !beats({ count, breed: b, up }, e)) continue;
        const looks = looksTrue(p, b, up, hidden, size);
        const last = count === size;
        const called = hidden ? callers(looks, last) : 0;
        const spare = c[b] - up;
        const stand = 0.25 + K.hold * (0.5 * ((count - 1) / 3) + 0.25 * (b / BREEDS)); // how hard it is to beat
        for (let wrong = Math.max(0, hidden - spare); wrong <= hidden; wrong++) {
          for (let way = 0; way < (wrong ? 2 : 1); way++) { // 0: cats first; 1: no cat
            if (wrong && way === 0 && !c[0]) continue;
            for (let k = 0; k <= BREEDS; k++) rest[k] = c[k];
            const down = [0, 0, 0, 0, 0, 0, 0, 0, 0];
            rest[b] -= count - wrong;
            down[b] = hidden - wrong;
            let ok = true;
            for (let i = 0; i < wrong; i++) {
              let x;
              if (way === 1) { const cats = rest[0]; rest[0] = 0; x = worst(rest, b); rest[0] = cats; } else x = worst(rest, b);
              if (x < 0) { ok = false; break; }
              rest[x]--;
              down[x]++;
            }
            if (!ok) continue;
            const saved = cost - handCost(rest, catPoints);
            const left = points(rest, catPoints);
            let worth;
            if (ends) worth = saved + ending(left, theirs);
            else {
              const done = last ? K.finish + ending(0, theirs) : 0;
              if (!wrong) {
                const g = giftWorth(rest, catPoints);
                worth = K.known * saved + called * (g + share * (count + g) + K.lead + (size - count === 1 ? done + 1 : 0)) + (1 - called) * stand * K.lead + done;
              } else {
                worth = (1 - called) * (saved + stand * K.lead + done) - called * (K.gift + 0.5 * K.lead + share * 1.5) - K.shy;
              }
            }
            out.push({ kind: 'enter', breed: b, up, down, lie: wrong > 0, count, worth });
          }
        }
      }
    }
  }
  return out;
}

/** How freely to choose: more so in a show that drags on. */
export const spreadFor = (turns) => K.spread * (1 + Math.max(0, turns - LONG_SHOW) / 15);

/** One of the choices: the best, or now and then one that is nearly as good. `u` is a random number from 0 to 1. */
export function pick(list, u, spread = K.spread) {
  let best = list[0];
  for (const x of list) if (x.worth > best.worth) best = x;
  if (spread <= 0) return best;
  let sum = 0;
  const from = best.worth - 5 * spread;
  for (const x of list) if (x.worth >= from) sum += Math.exp((x.worth - best.worth) / spread);
  let at = u * sum;
  for (const x of list) if (x.worth >= from) { at -= Math.exp((x.worth - best.worth) / spread); if (at <= 0) return x; }
  return best;
}

// ---------- from a view, and back to an action ----------

export const countHand = (ids) => { const c = [0, 0, 0, 0, 0, 0, 0, 0, 0]; for (const id of ids) c[breedOf(id)]++; return c; };

/**
 * What each player has shown of itself this show: 1 is normal, above 1 a player who has been caught lying (or whose lie I hold in
 * my hand), below 1 one who was called and had told the truth.
 */
export function doubts(view) {
  const d = view.counts.map(() => 1);
  for (const ev of view.history) if (ev.type === 'verdict') d[ev.owner] *= ev.lie ? 1.3 : 0.75;
  const claims = view.history.filter((ev) => ev.type === 'entry-made');
  for (const x of view.notes) {
    if (x.type !== 'took' || x.from !== 'entry') continue;
    const made = claims.filter((ev) => ev.seq < x.seq).pop();
    if (made) d[x.owner] *= faceInfo(x.faces[0]).cat || faceInfo(x.faces[0]).breed !== made.breed ? 1.25 : 0.9;
  }
  return d.map((x) => Math.min(2.2, Math.max(0.5, x)));
}

/** The cards in my hand that others have seen, by breed: the ones the judge turned over, and the one a rival gave me. */
function shownOf(view) {
  const c = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  if (!view.history.some((ev) => ev.type === 'verdict')) return c;
  // what somebody who sat out would remember of me
  const outside = recall({ ...view, seat: -1, hand: [], build: [], notes: [], entry: view.entry && { ...view.entry, down: null } });
  const add = (face) => { const f = faceInfo(face); c[f.cat ? 0 : f.breed]++; };
  for (const x of outside.held[view.seat]) if (x.sure) add(x.face);
  const mine = countHand(view.hand);
  for (const x of view.notes) if (x.type === 'got' && x.cards[0]) add(x.faces[0]);
  return c.map((k, b) => Math.min(k, mine[b]));
}

/** The position of the player whose view this is. */
export function look(view) {
  const { seat: me, n, params } = view;
  const c = countHand(view.hand);
  const know = recall(view);
  const seen = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  let table = null; // the claim on the table as the history goes by
  let first = 0;
  let madeAt = 0;
  let turns = 0;
  const away = () => { if (table) seen[table.breed] += table.up; table = null; };
  for (const ev of view.history) {
    if (ev.type === 'entry-made' || ev.type === 'card-taken' || ev.type === 'judge-called') turns++;
    if (ev.type === 'entry-made') { away(); table = ev; first = ev.hidden; madeAt = ev.seq; }
    else if (ev.type === 'round-ended' && ev.how === 'all-out') away();
    else if (ev.type === 'verdict') table = null; // its cards go to a hand
    else if (ev.type === 'pile-shuffled') seen.fill(0);
  }
  let cats = 0;
  for (const f of Object.keys(know.unseen)) if (faceInfo(f).cat) cats += know.unseen[f];
  let rivals = 0;
  let after = 0;
  const v = view.entry;
  for (let s = 0; s < n; s++) if (s !== me && !view.out[s] && view.counts[s]) rivals++;
  if (v) for (let s = (me + 1) % n; s !== v.seat; s = (s + 1) % n) if (!view.out[s]) after++;
  const p = {
    me, n, params, counts: view.counts, c, seen, entry: null, after, rivals,
    r: 0, total: know.total, cats, cardCost: 1 + ((params.catPoints - 1) * cats) / Math.max(1, know.total),
    shown: shownOf(view), myDoubt: 1, turns, knownDogs: 0, knownCat: 0, doubt: 1, tookWrong: false, tookRight: 0,
  };
  const trust = doubts(view);
  p.myDoubt = trust[me];
  if (v) {
    p.entry = { seat: v.seat, breed: v.breed, count: v.count, up: v.up, hidden: v.hidden, first: Math.max(first, v.hidden), left: view.counts[v.seat] };
    seen[v.breed] += v.up;
    const face = `dog-${v.breed}`;
    p.r = know.unseen[face];
    const had = know.held[v.seat].filter((x) => !x.sure);
    p.knownDogs = had.filter((x) => x.face === face).length;
    p.knownCat = had.some((x) => faceInfo(x.face).cat) ? 1 : 0;
    p.doubt = trust[v.seat];
    for (const x of view.notes) {
      if (x.type !== 'took' || x.from !== 'entry' || x.seq < madeAt) continue;
      if (x.faces[0] === face) p.tookRight++; else p.tookWrong = true;
    }
  }
  return p;
}

/** The cards for a choice, taken from `hand` (ids, sorted). */
export function toAction(choice, hand) {
  if (choice.kind === 'call') return { type: 'call' };
  if (choice.kind !== 'enter') return { type: 'take', from: choice.kind };
  const piles = [[], [], [], [], [], [], [], [], []];
  for (const id of hand) piles[breedOf(id)].push(id);
  const up = piles[choice.breed].splice(0, choice.up);
  return { type: 'enter', up, down: choice.down.flatMap((k, b) => piles[b].splice(0, k)) };
}

/** The card to give away. */
export const giveFrom = (hand) => { const g = giftOf(countHand(hand)); return { type: 'give', card: hand.find((id) => breedOf(id) === g) }; };

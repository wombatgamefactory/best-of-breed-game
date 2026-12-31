// components.js - HTML string builders for the game screen. Pure functions of the kit's view-model `vm`, cut down first by
// vmExtra to public things and the shown player's own cards: nothing here may read more.
//
// Layout: the other players in a row, the entry in the middle between the rescue centre and the discard pile, and below it
// your own things: the entry you are building, the two other choices (take one, call the judge) and your cards.

import { cardName, getActionBlockReason, buildStatus, noteText, canEnter, needText, claimText, isCat, sortCards, aCard, BREED_NAMES } from '../engine/index.js';
import { esc, cardImg, cardBackImg, avatar, img } from './assets.js';
import {
  turnPrompt, waitingText, says, faceWords, buildSay, buildTruth, points, cardsWord, poss, obj, verb, cap, takeText, callText,
  verdictTitle, verdictAftermath,
} from './text.js';

export { avatar };

const decide = (action, html, { cls = 'btn', reason = null, label = '' } = {}) => `<button type="button" class="${cls}" data-action="decide" data-decision="${esc(JSON.stringify(action))}"${reason ? ` disabled title="${esc(reason)}"` : ''}${label ? ` aria-label="${esc(label)}"` : ''}>${html}</button>`;
const catMark = (cls = 'catmark') => img('cat-symbol', { cls, alt: 'Cat', label: 'Cat', w: 128, h: 95 });

/** ui.vmExtra: the live state, the other hands and the page's own flags are cut away. */
export function vmExtra(vm, { ctl }) {
  const st = ctl.state;
  const only = (list) => list && list.map((x, s) => (s === vm.shown ? x : null));
  return {
    state: { phase: st.phase, n: st.n, rules: st.rules, params: st.params, rulesCode: st.rulesCode, result: st.result, handLog: st.handLog.map(({ stats, ...rest }) => rest) },
    board: { ...vm.board, hands: only(vm.board.hands), downs: only(vm.board.downs) },
    frame: vm.frame && { kind: vm.frame.kind },
    ui: { selected: vm.ui.selected, note: vm.ui.note, panels: vm.ui.panels },
  };
}

// ---------- the other players ----------

function seatTags(vm, s) {
  const b = vm.board;
  const tags = [];
  if (b.toAct === s && b.phase !== 'over') tags.push(`<span class="tag tag--turn">${b.phase === 'give' ? 'Giving' : 'Their turn'}</span>`);
  if (b.entry && b.entry.seat === s) tags.push('<span class="tag tag--entry">On show</span>');
  if (b.out[s]) tags.push('<span class="tag tag--out">Out for the round</span>');
  if (b.counts[s] === 0 && b.entry && b.entry.seat === s) tags.push('<span class="tag tag--last">Last cards!</span>');
  return tags.join('');
}

/** 'Easy bot' under a bot's friendly name (not when its name already says so). */
function level(type, name) {
  if (type === 'human') return '';
  const words = `${cap(type)} bot`;
  return name.startsWith(words) ? '' : `<small class="seat__level">${esc(words)}</small>`;
}

function seatHtml(vm, s) {
  const b = vm.board;
  const turn = b.toAct === s && b.phase !== 'over';
  const name = vm.names[s];
  return `<article class="seat${turn ? ' is-turn' : ''}${b.out[s] ? ' is-out' : ''}" data-seat="${s}" aria-label="${esc(`${name}: ${cardsWord(b.counts[s])}, ${points(b.totals[s])}${b.out[s] ? ', out for the round' : ''}`)}">
    ${avatar(s)}
    <div class="seat__body">
      <b class="seat__name">${esc(name)}</b>${level(vm.types[s], name)}
      <span class="seat__nums"><span class="seat__cards"><b>${b.counts[s]}</b> ${b.counts[s] === 1 ? 'card' : 'cards'}</span><span class="seat__points">${points(b.totals[s])}</span></span>
      <span class="seat__tags">${seatTags(vm, s)}</span>
    </div>
  </article>`;
}

// ---------- the middle of the table ----------

function pile(cls, label, count, back, empty) {
  return `<div class="pile pile--${cls}" aria-label="${esc(`${label}: ${cardsWord(count)}`)}">
    <div class="pile__stack${count ? '' : ' is-empty'}">${count ? back : `<span class="pile__none">${empty}</span>`}<b class="pile__count">${count}</b></div>
    <span class="pile__label">${label}</span></div>`;
}

const slot = (inner, cls = '', tag = '') => `<li class="ecard ${cls}">${inner}${tag ? `<span class="ecard__tag">${tag}</span>` : ''}</li>`;

function entryCards(vm) {
  const b = vm.board;
  const mine = (vm.view && vm.view.entry && vm.view.entry.down) || (b.downs && vm.shown !== null && b.downs[vm.shown]) || null;
  const up = Array.from({ length: b.entry.up }, () => slot(cardImg(`dog-${b.entry.breed}`, { alt: cardName(`dog-${b.entry.breed}`) })));
  const down = Array.from({ length: b.entry.hidden }, (_, i) => {
    const card = mine && mine[i];
    // your own hidden cards are shown to you, small, on the back that everybody else sees
    const peek = card ? `<span class="peek">${cardImg(card, { alt: `You hid ${aCard(card)}` })}<small>you hid this</small></span>` : '';
    return slot(`${cardBackImg('', 'A hidden card')}${peek}`, 'ecard--hidden', card ? '' : '?');
  });
  return [...up, ...down].join('');
}

function claimHtml(who, claim) {
  return `<p class="claim" id="claim"><span class="claim__who">${esc(says(who))}:</span> <b class="claim__what">${esc(claimText(claim))}</b></p>`;
}

/** The judge at work: the entry with its hidden cards turning over, the verdict and who takes what. */
function verdictHtml(vm) {
  const v = vm.board.verdict;
  const flipping = vm.frame && vm.frame.kind === 'reveal';
  const owner = vm.names[v.owner];
  const claim = { count: v.up + v.hidden, breed: v.breed, up: v.up };
  const cards = [
    ...Array.from({ length: v.up }, () => slot(cardImg(`dog-${v.breed}`, { alt: cardName(`dog-${v.breed}`) }))),
    ...Array.from({ length: v.hidden }, (_, i) => {
      const face = v.faces[i];
      if (!face) return slot(cardBackImg('', 'A hidden card'), 'ecard--hidden', '?');
      const right = face === `dog-${v.breed}`;
      const tag = right ? 'True' : face.startsWith('cat-') ? 'Cat!' : 'Wrong!';
      return slot(cardImg(face, { alt: cardName(face) }), `${right ? 'is-right' : 'is-wrong'}${flipping && i === v.faces.length - 1 ? ' is-flipping' : ''}`, tag);
    }),
  ].join('');
  const decided = v.lie !== null;
  const stamp = decided ? `<p class="stamp ${v.lie ? 'stamp--lie' : 'stamp--truth'}${vm.frame && vm.frame.kind === 'verdict' ? ' is-landing' : ''}" id="verdict">${esc(verdictTitle(v))}</p>` : `<p class="judging" id="verdict">${esc(`${vm.names[v.caller]} ${verb(vm.names[v.caller], 'calls', 'call')} the judge!`)}</p>`;
  return `<div class="entry entry--judged">${claimHtml(owner, claim)}<div class="entry__row"><ul class="ecards" aria-label="The entry, turned over by the judge">${cards}</ul>${stamp}</div>
    ${decided ? `<p class="entry__sub entry__aftermath">${esc(verdictAftermath(v, vm.names))}</p>` : '<p class="entry__sub">The hidden cards are turned over, one by one...</p>'}</div>`;
}

function emptyHtml(vm) {
  const b = vm.board;
  const who = vm.names[b.leader];
  return `<div class="entry entry--empty"><p class="claim"><span class="claim__who">The table is clear.</span></p>
    <p class="entry__sub">${b.phase === 'over' ? 'The show is over.' : esc(`${cap(who)} ${verb(who, 'leads', 'lead')} with any entry.`)}</p></div>`;
}

/** The owner of the entry holds no cards. Beating it counts as safe, so only a right call stops them finishing. */
const lastCards = (who, hidden) => `${cap(poss(who))} last cards! ${cap(who)} ${verb(who, 'finishes', 'finish')} the show ${hidden ? 'unless the judge is called and finds a lie. Beating it won\u2019t stop that.' : 'whatever happens now.'}`;

function entryHtml(vm) {
  const b = vm.board;
  if (b.verdict) return verdictHtml(vm);
  if (!b.entry) return emptyHtml(vm);
  const who = vm.names[b.entry.seat];
  const fresh = vm.frame && vm.frame.kind === 'entry' ? ' is-new' : '';
  const last = b.counts[b.entry.seat] === 0 ? `<p class="lastcall" role="note">${esc(lastCards(who, b.entry.hidden))}</p>` : '';
  const beat = vm.myTurn && vm.view && vm.view.phase === 'play' ? ` To beat it: ${needText(b.entry)}.` : '';
  return `<div class="entry${fresh}">${claimHtml(who, b.entry)}<div class="entry__row"><ul class="ecards" aria-label="${esc(`${poss(who)} entry: ${claimText(b.entry)}, ${faceWords(b.entry)}`)}">${entryCards(vm)}</ul></div>
    <p class="entry__sub">${esc(cap(faceWords(b.entry)))}.${esc(beat)}</p>${last}</div>`;
}

/** The log without the line per card turned over, while the judge's cards are there to be seen. */
const tableLog = (vm) => (vm.board.verdict ? vm.log.filter((l) => !/^The hidden card\b/.test(l.text)) : vm.log);

/** What happened last, so that nobody has to find the log. */
function newsHtml(vm) {
  const lines = tableLog(vm).slice(vm.frame ? -3 : -2, vm.frame ? -1 : undefined);
  if (!lines.length) return '<ul class="news" aria-hidden="true"></ul>';
  return `<ul class="news" aria-label="Just now">${lines.map((l) => `<li>${esc(l.text)}</li>`).join('')}</ul>`;
}

function promptFor(vm) {
  const b = vm.board;
  if (vm.frame) return tableLog(vm).at(-1)?.text || '';
  if (vm.myTurn && vm.view) return turnPrompt(vm.view, vm.names, { stuck: stuck(vm), onlyCats: onlyCats(vm) });
  return waitingText(b, vm.names);
}

const onlyCats = (vm) => !!vm.view && vm.view.phase === 'play' && !vm.view.entry && [...vm.view.hand, ...vm.view.build.map((x) => x.card)].every(isCat);
const stuck = (vm) => !!vm.view && vm.view.phase === 'play' && !!vm.view.entry && !canEnter(vm.view);

function centreHtml(vm) {
  const b = vm.board;
  const note = b.note && b.note.seat === vm.me ? `<div class="secretflash" id="private-note"><b>Only you know:</b> ${b.note.note.faces.map((f) => `<span class="secretflash__card">${cardImg(f, { alt: cardName(f) })}</span>`).join('')}<span>${esc(noteText(b.note.note, vm.names))}</span></div>` : '';
  return `<div class="status" role="status"><p class="status__line">Show ${b.handNo + 1} &middot; Round ${b.trickNo + 1}</p><p class="status__prompt${vm.myTurn && !vm.frame ? ' is-mine' : ''}" id="prompt">${esc(promptFor(vm))}</p></div>
    <div class="ring">
      ${pile('centre', 'Rescue centre', b.centre, cardBackImg('', ''), 'empty')}
      ${entryHtml(vm)}
      ${pile('discard', 'Discard pile', b.discard, cardBackImg('', ''), 'empty')}
    </div>${note}${newsHtml(vm)}`;
}

export function tableHtml(vm) {
  const b = vm.board;
  const n = b.n;
  const hasMine = vm.hand !== null;
  const order = Array.from({ length: n }, (_, k) => (vm.me + k) % n);
  const seats = (hasMine ? order.slice(1) : order).map((s) => seatHtml(vm, s)).join('');
  return `<div class="table" data-n="${n}"><div class="seats" data-count="${hasMine ? n - 1 : n}">${seats}</div><div class="area-centre">${centreHtml(vm)}</div></div>`;
}

// ---------- building an entry ----------

function buildHtml(vm) {
  const { view } = vm;
  if (onlyCats(vm)) return `<div class="decision build"><p class="build__msg">A cat can’t go into the show without a dog. <b>Take a card from the rescue centre</b> instead.</p></div>`;
  const cannot = stuck(vm);
  if (!view.build.length) {
    const short = view.entry ? '<b>Beat it:</b> tap your cards.' : '<b>You lead:</b> tap your cards.';
    const text = cannot
      ? `<b>This entry can’t be beaten from your cards.</b> Take one${view.entry.hidden ? ', or call the judge' : ''}.`
      : view.entry ? `<b>Beat it:</b> tap cards to build a better entry. You need ${esc(needText(view.entry))}.` : '<b>You lead.</b> Tap cards to build an entry: one to four cards you say are all one breed.';
    return `<div class="decision build build--empty${cannot ? ' is-stuck' : ''}"><p class="build__msg${cannot ? '' : ' build__msg--long'}">${text}</p>${cannot ? '' : `<p class="build__msg build__msg--short">${short}</p>`}<ol class="bslots" aria-hidden="true">${'<li class="bslot"></li>'.repeat(4)}</ol></div>`;
  }
  const status = buildStatus(view);
  const items = view.build.map(({ card, up }) => {
    const turn = { type: 'turn', card };
    const turnable = getActionBlockReason(view, turn) === null;
    const name = cardName(card);
    return `<li class="bslot bslot--full ${up ? 'is-up' : 'is-down'}${isCat(card) ? ' is-cat' : ''}"><div class="bslot__card">${cardImg(card, { alt: `${name}, ${up ? 'face up' : 'face down'}` })}<span class="bslot__state">${up ? 'Face up' : 'Hidden'}</span>${isCat(card) ? `<span class="card__cat">${catMark()} CAT</span>` : ''}</div>
      <div class="bslot__btns">${turnable ? decide(turn, up ? 'Hide' : 'Show', { cls: 'btn btn--mini', label: `${up ? 'Turn face down' : 'Turn face up'}: ${name}` }) : ''}${decide({ type: 'putBack', card }, 'Back', { cls: 'btn btn--mini', label: `Put back ${name}` })}</div></li>`;
  }).join('');
  const commit = { type: 'commit' };
  const why = getActionBlockReason(view, commit);
  const label = status.claim ? `Enter: ${claimText(status.claim)}` : 'Enter';
  return `<div class="decision build"><ol class="bslots" aria-label="The entry you are building">${items}${'<li class="bslot"></li>'.repeat(4 - view.build.length)}</ol>
    <div class="build__body">
      <p class="build__say" id="build-text">${esc(buildSay(status))} <span class="build__truth${status.lie ? ' is-lie' : ''}">${esc(buildTruth(status))}</span></p>
      ${status.ready ? '' : `<p class="build__problem">${esc(view.entry && status.problem.startsWith('That does not beat') ? `Needs ${needText(view.entry)}.` : status.problem)}</p>`}
      <p class="build__buttons">${decide(commit, esc(label), { cls: 'btn btn--primary', reason: why })}${view.build.length > 1 ? decide({ type: 'putBack' }, 'Put all back', { cls: 'btn btn--quiet btn--small' }) : ''}</p>
    </div></div>`;
}

// ---------- the other two choices: always in the same place ----------

function choicesHtml(vm) {
  const { view } = vm;
  const b = vm.board;
  const me = vm.shown;
  const block = (a) => getActionBlockReason(view, a);
  const takeE = { type: 'take', from: 'entry' };
  const takeC = { type: 'take', from: 'centre' };
  const call = { type: 'call' };
  const entry = view.entry;
  const owner = entry ? vm.names[entry.seat] : '';
  const takeOut = vm.state.params.takeOut;
  const takeNote = (from) => (entry ? takeText(b, me, vm.names, takeOut, from) : '');
  const eNote = block(takeE) ? block(takeE) : takeNote('entry');
  const cNote = block(takeC) ? block(takeC) : (entry ? takeNote('centre') : 'You only hold cats, so you can’t lead.');
  const calls = entry && !block(call) ? callText(b, me, vm.names) : null;
  const same = entry && !block(takeE) && !block(takeC) && eNote === cNote;
  return `<div class="decision choices">
    <div class="choice choice--take">
      <div class="choice__pair">
        ${decide(takeE, `<b>Take the hidden card</b><small>${entry && entry.hidden ? esc(`from ${poss(owner)} entry`) : 'none to take'}</small>`, { cls: 'btn btn--choice', reason: block(takeE) })}
        ${decide(takeC, '<b>Take a new card</b><small>from the rescue centre</small>', { cls: 'btn btn--choice', reason: block(takeC) })}
      </div>
      <p class="choice__note">${esc(!entry ? cNote : same ? eNote : block(takeE) ? cNote : `Entry: ${eNote} Centre: ${cNote}`)}</p>
    </div>
    <div class="choice choice--call">
      ${decide(call, '<b>Call the judge</b><small>you think it’s a lie</small>', { cls: 'btn btn--choice btn--judge', reason: block(call) })}
      <p class="choice__note">${calls ? `<span><em class="is-lie">Lie:</em> ${esc(calls.lie)}</span> <span><em class="is-true">Truth:</em> ${esc(calls.truth)}</span>` : esc(block(call) || '')}</p>
    </div>
  </div>`;
}

// ---------- your cards ----------

/** The note's round, worked out from the event it belongs to. */
const roundOf = (view, note) => view.history.find((e) => e.seq === note.seq)?.trickNo;

function secretsHtml(vm) {
  const { view } = vm;
  if (!view) return '';
  const all = view.notes.filter((x) => x.type !== 'hid' && x.type !== 'discarded');
  if (!all.length) return '<div class="secrets secrets--none" id="learned"></div>';
  const fresh = all.filter((x) => (roundOf(view, x) ?? 0) >= view.trickNo - 1);
  const old = all.filter((x) => !fresh.includes(x));
  const item = (x) => `<li>${x.faces.map((f) => `<span class="secrets__card">${cardImg(f, { alt: '' })}</span>`).join('')}<span>${esc(noteText(x, vm.names))}</span></li>`;
  return `<div class="secrets" id="learned"><p class="secrets__title">Only you know</p><ul>${fresh.slice(-2).map(item).join('')}</ul>
    ${old.length || fresh.length > 2 ? `<details class="secrets__old" data-panel="secrets"${vm.ui.panels.secrets === true ? ' open' : ''}><summary>All this show (${all.length})</summary><ul>${all.map(item).join('')}</ul></details>` : ''}</div>`;
}

/** Ids in the hand that arrived in this round or the last one, with where from. */
function arrivals(vm) {
  const out = new Map();
  const { view } = vm;
  if (!view) return out;
  for (const n of view.notes) {
    if ((n.type !== 'took' && n.type !== 'got') || (roundOf(view, n) ?? 0) < view.trickNo - 1) continue;
    for (const c of n.cards) if (c) out.set(c, n.type === 'got' ? 'given' : 'taken');
  }
  return out;
}

function handHtml(vm) {
  const fresh = arrivals(vm);
  const giving = vm.myTurn && vm.view && vm.view.phase === 'give';
  const sorted = sortCards(vm.hand);
  const cards = sorted.map((card, i) => {
    const reason = vm.reasons.get(card) || null;
    const legal = vm.myTurn && !reason;
    const name = cardName(card);
    const cat = isCat(card);
    const title = !vm.myTurn ? `${name}: wait for your turn` : (reason || name);
    const cls = ['card', !vm.myTurn ? 'is-wait' : legal ? 'is-legal' : 'is-blocked', cat ? 'is-cat' : '', cat && i > 0 && !isCat(sorted[i - 1]) ? 'is-first' : ''].filter(Boolean).join(' ');
    const tag = fresh.has(card) ? `<span class="card__new">${fresh.get(card)}</span>` : '';
    return `<button type="button" class="${cls}" data-action="play" data-card="${card}" title="${esc(title)}" aria-label="${esc(`${giving ? 'Give ' : ''}${name}`)}"${legal ? '' : ' aria-disabled="true"'}>${cardImg(card)}${cat ? `<span class="card__cat">${catMark()} CAT</span>` : ''}${tag}</button>`;
  }).join('');
  let none = 'No cards left in your hand.';
  if (vm.view && vm.view.build.length) none = 'Every card you hold is in the entry you are building.';
  else if (vm.board.entry && vm.board.entry.seat === vm.shown) none = 'No cards left. You finish the show unless the judge finds a lie in your entry.';
  return `<div class="hand-wrap"><div class="hand${vm.hand.length > 14 ? ' hand--many' : ''}" role="group" aria-label="Your cards, small breeds first, cats last">${cards || `<p class="hand__none">${none}</p>`}</div></div>`;
}

export function handBoxHtml(vm) {
  if (vm.hand === null) {
    if (!vm.humanSeats.length) return '';
    return `<div class="handbox handbox--hidden"><p class="handbox__title">Cards are hidden</p><p id="preview" class="preview"></p><p id="note" class="note"></p></div>`;
  }
  const s = vm.shown;
  const b = vm.board;
  const many = vm.humanSeats.length > 1;
  const give = vm.myTurn && vm.view && vm.view.phase === 'give';
  let actions;
  if (give) {
    const to = vm.names[vm.view.giving.to];
    actions = `<div class="decision give"><p><b>${esc(`You win! Give ${obj(to)} one card.`)}</b></p><p>${esc(`Pick it from your cards below: click it, or on a touch screen tap it and tap again to give it. Only you and ${obj(to)} will know what it was.${vm.hand && vm.hand.some(isCat) ? ' A cat is a fine present.' : ''}`)}</p></div>`;
  } else if (vm.myTurn && vm.view) actions = `${buildHtml(vm)}${choicesHtml(vm)}`;
  else {
    const idle = b.phase === 'over' ? 'The game is over.' : vm.frame ? 'Watch the table...' : waitingText(b, vm.names);
    actions = `<div class="waiting"><p>${esc(idle)}</p>${b.out[s] ? '<p class="waiting__sub">You are out for the round. You are back in for the next one.</p>' : ''}</div>`;
  }
  const tags = `${b.out[s] ? '<span class="tag tag--out">Out for the round</span>' : ''}${vm.myTurn ? '<span class="tag tag--turn">Your turn</span>' : ''}`;
  // the hand comes before the decisions in the page (keyboard focus), and below them on screen (style.css grid areas)
  return `<div class="handbox${vm.myTurn ? ' is-turn' : ''}${give ? ' is-giving' : ''}">
    <div class="me">${avatar(s)}<div class="me__id"><h2 class="handbox__title">${many ? `${esc(vm.names[s])}’s cards` : 'Your cards'}</h2><p class="me__nums"><b>${b.counts[s]}</b> ${b.counts[s] === 1 ? 'card' : 'cards'} &middot; ${points(b.totals[s])} ${tags}</p></div></div>
    ${handHtml(vm)}
    ${actions}
    ${secretsHtml(vm)}
    <div class="foot"><p class="preview" id="preview" aria-live="polite"></p><p class="note" id="note" role="status">${esc(vm.ui.note || '')}</p></div>
  </div>`;
}

// ---------- the side ----------

function padHtml(vm, totals, { current = false } = {}) {
  const atEnd = !!vm.frame && vm.frame.kind === 'show-end'; // the show on the board is over too
  const done = vm.state.handLog.filter((h) => vm.board.phase === 'over' || h.handNo < vm.board.handNo || (atEnd && h.handNo === vm.board.handNo));
  const rows = done.map((h) => `<tr><th scope="row">Show ${h.handNo + 1}</th>${h.scores.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('');
  const none = !done.length && current ? `<tr class="is-todo"><th scope="row">Show 1</th>${vm.names.map(() => '<td>&middot;</td>').join('')}</tr>` : '';
  return `<table class="pad"><thead><tr><th></th>${vm.names.map((n, s) => `<th scope="col">${avatar(s, 'pad__avatar')}<span class="pad__name">${esc(n)}</span></th>`).join('')}</tr></thead><tbody>${rows}${none}</tbody><tfoot><tr><th scope="row">Total</th>${totals.map((t) => `<td>${t}</td>`).join('')}</tr></tfoot></table>`;
}

const beatRow = (title, a, b) => `<li><b>${title}</b><span class="beat"><span>${a}</span><i>beats</i><span>${b}</span></span></li>`;
const mini = (faces, backs) => `${faces.map((f) => cardImg(f, { alt: cardName(f) })).join('')}${Array.from({ length: backs }, () => cardBackImg('', 'hidden card')).join('')}`;

/** A reminder of what beats what, and the breeds from small to big. */
export function cheatHtml() {
  return `<ol class="cheat">${beatRow('More cards', mini(['dog-1'], 1), mini(['dog-8'], 0))}${beatRow('Or a bigger breed', mini(['dog-6'], 1), mini(['dog-5'], 1))}${beatRow('Or more face up', mini(['dog-5', 'dog-5'], 1), mini(['dog-5'], 2))}</ol>
    <p class="cheat__breeds">${BREED_NAMES.slice(1).map((n, i) => `<span><b>${i + 1}</b> ${n}</span>`).join('')}</p>`;
}

export function sideHtml(vm) {
  const open = (k) => (vm.ui.panels[k] === false ? '' : ' open');
  const log = vm.log.slice().reverse().slice(0, 80).map((l) => `<li class="log__item log__item--${l.kind || 'info'}">${esc(l.text)}</li>`).join('');
  return `<aside class="side"><details class="panel" data-panel="pad"${open('pad')}><summary>Points <small>lowest wins, ${vm.state.params.target} ends it</small></summary>${padHtml(vm, vm.board.totals, { current: true })}</details>
    <details class="panel" data-panel="beat"${open('beat')}><summary>What beats what</summary>${cheatHtml()}</details>
    <details class="panel" data-panel="log"${open('log')}><summary>What happened</summary><ol class="log__list" id="log">${log}</ol></details></aside>`;
}

// ---------- the end of a show ----------

const HOW = {
  beaten: 'the last entry was beaten, so it counted',
  truth: 'the judge found the last entry was true',
  round: 'nobody called the judge on the last entry',
  gave: 'the last card went as a present for catching a lie',
};

/** 'dogs 2 + cat 3' */
function sumWords(faces, params) {
  const cats = faces.filter((f) => f.startsWith('cat-')).length;
  const dogs = faces.length - cats;
  const parts = [];
  if (dogs) parts.push(`${dogs} dog${dogs === 1 ? '' : 's'}`);
  if (cats) parts.push(`${cats} cat${cats === 1 ? '' : 's'} × ${params.catPoints}`);
  return parts.length ? parts.join(' + ') : 'all in the show';
}

/** Everyone's cards turned up, and the points. */
export function dealEndPanel(vm, modal) {
  if (!modal) return null;
  const ev = modal.event;
  const winner = vm.names[ev.finished];
  const rows = vm.names.map((n, s) => {
    const cards = sortFacesList(ev.hands[s]).map((f) => `<span class="left__card${f.startsWith('cat-') ? ' is-cat' : ''}">${cardImg(f, { alt: cardName(f) })}</span>`).join('');
    return `<li class="left${s === ev.finished ? ' is-finished' : ''}">${avatar(s, 'left__avatar')}<div class="left__who"><b>${esc(n)}</b><small>${esc(s === ev.finished ? 'all cards in' : sumWords(ev.hands[s], vm.state.params))}</small></div>
      <div class="left__cards">${cards}</div>
      <div class="left__nums"><span class="left__score">+${ev.scores[s]}</span><span class="left__total">${ev.totals[s]} in total</span></div></li>`;
  }).join('');
  const leader = vm.names[ev.nextLeader];
  const next = ev.over ? '' : `<p class="end__note">${esc(`${leader} ${verb(leader, 'leads', 'lead')} the next show`)}: most points in this one${ev.tied ? ', picked at random from those level' : ''}.</p>`;
  return {
    kicker: `Show ${ev.handNo + 1} is over: ${HOW[ev.how] || ''}`,
    title: `${winner} got every card into the show!`,
    last: ev.over,
    html: `<ol class="lefts">${rows}</ol>${next}`,
  };
}
const sortFacesList = (faces) => [...faces].sort((a, b) => (a[0] === b[0] ? a.localeCompare(b) : a[0] === 'd' ? -1 : 1));
export const rankTotalHtml = (vm, entry) => `<b>${entry.total}</b> ${entry.total === 1 ? 'point' : 'points'}`;
export const scorePadHtml = (vm) => `<div class="pad--end"><p class="pad__title">Show by show (${vm.state.params.target} points ends the game)</p>${padHtml(vm, vm.state.result.totals)}</div>`;
/**
 * ui.onFrame: while the table is telling what happened, it must be in the window (a phone, scrolled down to the cards, would
 * miss the judge).
 */
export function onFrame(root, vm) {
  if (!vm.frame || !['take', 'call', 'reveal', 'verdict', 'collect'].includes(vm.frame.kind)) return;
  const table = root.querySelector('.area-centre');
  if (!table) return;
  const box = table.getBoundingClientRect();
  if (box.top < 0 || box.bottom > window.innerHeight) table.scrollIntoView({ block: 'start' });
}

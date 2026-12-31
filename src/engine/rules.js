// rules.js - constants and the VARIANTS table. Data only, plus resolveVariants(), rulesCode() and deriveParams().
// Rule numbers in the comments (R4.2, RV1 ...) are the numbered rules of the game.
//
// A game stores its resolved switch values at `state.rules` and the numbers they imply at `state.params`, both fixed when the
// game is created. Logic reads `state.params`, never these tables.

/** Tunable numbers, read when a game is created. */
export const CONSTANTS = {
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 5,
  BREEDS: 8, // R1.1
  COPIES: 5, // of each breed
  DOGS_BY_COUNT: { 2: 12, 3: 10, 4: 8, 5: 7 }, // R2.1
  CATS_EACH: 1,
  MAX_ENTRY: 4, // R4.1
  DOG_POINTS: 1, // R14.1
  TARGET_TWO: 15, // R14.4: the points that end a game of two players
  TARGET_MORE: 20, // and of three or more
};

/**
 * The Playtest rules: one row per open question. The setup panel, the stats filter, the CSV columns and the rules code all come
 * from this table. Values are strings, the standard one first.
 */
export const VARIANTS = [
  { id: 'RV1', name: 'CAT_POINTS', code: 'cat', values: ['3', '2', '4'], default: '3', rule: 'R14.1', label: 'Points for a cat',
    valueLabels: { 3: '3', 2: '2', 4: '4' },
    description: 'What a cat left in your hand costs you at the end of a show.' },
  { id: 'RV2', name: 'CATS', code: 'cats', values: ['8', '6'], default: '8', rule: 'R1.1', label: 'Cats in the deck',
    valueLabels: { 8: '8', 6: '6' },
    description: 'With six cats there are 46 cards. Each player still starts with one.' },
  { id: 'RV3', name: 'TAKE_OUT', code: 'take', values: ['yes', 'no'], default: 'yes', rule: 'R8.2', label: 'Taking from an entry',
    valueLabels: { yes: 'Puts you out', no: 'You stay in' },
    description: 'With “You stay in”, taking a card from an entry does not put you out for the round. Taking from the rescue centre still does. Makes no difference with two players.' },
  { id: 'RV4', name: 'DOGS', code: 'dogs', values: ['standard', 'fewer'], default: 'standard', rule: 'R2.1', label: 'Dogs dealt',
    valueLabels: { standard: 'Standard', fewer: 'Two fewer each' },
    description: 'How many dogs each player is dealt.' },
];

/** Standard-rules values by name. */
export const DEFAULT_RULES = Object.fromEntries(VARIANTS.map((v) => [v.name, v.default]));

/** Merges overrides onto the standard rules. Throws on an unknown switch or a value the switch does not allow. */
export function resolveVariants(overrides = {}) {
  const given = overrides || {};
  for (const key of Object.keys(given)) {
    if (!VARIANTS.some((v) => v.name === key)) throw new Error(`Unknown rule "${key}". Known rules: ${VARIANTS.map((v) => v.name).join(', ')}`);
  }
  const rules = {};
  for (const def of VARIANTS) {
    const raw = given[def.name] === undefined ? def.default : given[def.name];
    const value = typeof raw === 'number' ? String(raw) : raw;
    if (!def.values.includes(value)) throw new Error(`${def.name} must be one of ${def.values.join(', ')}, got ${JSON.stringify(raw)}`);
    rules[def.name] = value;
  }
  return rules;
}

/** 'std' under the standard rules, else the non-standard values joined with '+', e.g. 'cat-2+take-no'. */
export function rulesCode(rules) {
  const parts = VARIANTS.filter((v) => rules[v.name] !== v.default).map((v) => `${v.code}-${rules[v.name]}`);
  return parts.length ? parts.join('+') : 'std';
}

/** The numbers the rules imply at n players, stored at state.params. */
export function deriveParams(rules, n) {
  if (!Number.isInteger(n) || n < CONSTANTS.MIN_PLAYERS || n > CONSTANTS.MAX_PLAYERS) {
    throw new Error(`This game needs ${CONSTANTS.MIN_PLAYERS} to ${CONSTANTS.MAX_PLAYERS} players, got ${n}`);
  }
  const cats = Number(rules.CATS);
  const deck = CONSTANTS.BREEDS * CONSTANTS.COPIES + cats;
  const dogsEach = CONSTANTS.DOGS_BY_COUNT[n] - (rules.DOGS === 'fewer' ? 2 : 0);
  const handSize = dogsEach + CONSTANTS.CATS_EACH;
  return {
    n,
    cats, // in the deck
    deck, // cards in the game (R17.1)
    dogsEach,
    handSize,
    centreSize: deck - n * handSize, // the rescue centre at the start of a show
    dogPoints: CONSTANTS.DOG_POINTS,
    catPoints: Number(rules.CAT_POINTS),
    takeOut: rules.TAKE_OUT === 'yes', // taking from an entry puts you out for the round
    target: n === 2 ? CONSTANTS.TARGET_TWO : CONSTANTS.TARGET_MORE,
  };
}

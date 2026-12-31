// index.js - the bot registry, by level name.
//
// A bot is { id, label, chooseAction(view, rng, ctx) -> action, offered?, fallback? }.
//   - `view` is viewFor(state, seat), never the state; `rng` is the bot's own, derived by the driver.
//   - `ctx` is { expired() }: true once the Worker's time budget is spent.
//   - `fallback` names the level that answers when no Worker is available (Hard needs 'medium').
//   - `offered: false` keeps a bot out of the seat menus.
//   - A bot answers with a whole action (wholeActions in the engine). It never builds: play, turn and putBack end no turn.

import { easyBot } from './easy.js';
import { mediumBot } from './medium.js';
import { hardBot } from './hard.js';

const REGISTRY = new Map();

export function registerBot(bot) {
  if (!bot || typeof bot.id !== 'string' || typeof bot.chooseAction !== 'function') throw new Error('A bot needs an id and a chooseAction(view, rng) function');
  REGISTRY.set(bot.id, bot);
}

export function getBot(level) {
  const bot = REGISTRY.get(level);
  if (!bot) throw new Error(`Unknown bot level "${level}". Known: ${[...REGISTRY.keys()].join(', ')}`);
  return bot;
}

/** Every registered bot as { id, label, offered }. */
export function botLevels() {
  return [...REGISTRY.values()].map((b) => ({ id: b.id, label: b.label, offered: b.offered !== false }));
}

registerBot(easyBot);
registerBot(mediumBot);
registerBot(hardBot);

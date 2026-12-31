// index.js - the engine's public API. Import from here, not from the files behind it.

export { CONSTANTS, VARIANTS, DEFAULT_RULES, resolveVariants, rulesCode, deriveParams } from './rules.js';
export { makeRng, deriveSeed, hashSeed, cloneRng, rngNext, rngInt, rngPick, shuffle, forkRng } from './rng.js';
export { BREED_NAMES, cardInfo, isCard, isCat, breedOf, cardFace, faceInfo, fullDeck, sortCards, sortFaces, cardName, aCard, breedWord, countWord, listWords } from './cards.js';
export { entryProblem, claimOf, beatWay, beats, wrongCards, claimText, entryText, needText } from './entries.js';
export { startGame, cloneState, emptyStats } from './state.js';
export { canEnter, getValidActions, legalActionsFromView, wholeEntries, wholeActions, buildStatus, nextBuildStep, getPlayBlockReason, getActionBlockReason } from './legality.js';
export { applyAction } from './actions.js';
export { privateOf, publicEntry } from './report.js';
export { handPoints, gameResult } from './scoring.js';
export { viewFor, publicView, facesOf } from './view.js';
export { recall, determinise } from './memory.js';
export { seatName, describeAction, describeEvent, noteText } from './describe.js';

# Best of Breed

A bluffing card game for 2 to 5 players, played in the browser. About 15 to 25 minutes a game, ages 10 and up.

*Show one dog. Hide the rest. Hope nobody finds the cat.* It is the grandest dog show in the land. You show the judge one fine poodle and promise that the others are just the same. Some of the others are a very cross cat in a costume.

**Play it online: <https://www.wombatgamefactory.com/best-of-breed-game/>**

## How a show goes

- There are 40 dogs, five each of eight breeds, and 8 cats badly dressed as dogs. Each player gets one cat and some dogs.
- An **entry** is one to four cards that you say are all one breed. At least one is face up, and with two or more at least one is hidden.
- On your turn you do one of three things. **Beat it** with more cards, a bigger breed, or the same breed with more face up. **Take one** hidden card from the entry, or the top card of the rescue centre, and look at it in secret. Or **call the judge**, who turns the hidden cards over.
- A lie caught: the owner takes the entry back and you give them a card. The truth: you take the entry, and the owner gives you one.
- The show ends when somebody has no cards and their last entry is safe, or gives their last card away. Everyone else scores for the cards still held, and points are bad.
- The game ends when somebody has 15 points with two players, or 20 with three or more. The **lowest** total wins.

The page has a short how-to-play with pictures, and a link to the [full rule book](rules/best-of-breed-rule-book-v4.pdf).

## What is in the game

- Two to five seats. Each can be a person or an Easy, Medium or Hard bot. Set them all to bots to watch a game.
- Pass and play: with more than one person on one device, a cover hides each hand between turns.
- Playtest switches on the setup screen: points for a cat (3, 2 or 4), cats in the deck (8 or 6), whether taking a card from an entry puts you out, and two fewer dogs each.
- A local stats screen with CSV and JSON export: how often each choice was made, lies told and caught, calls that were right, cats hidden, picked up and given away, and how long shows run, for people and for each bot level. Results stay in your browser.
- A built-in "report a problem" button (also Ctrl+Shift+B) that saves a JSON snapshot of what you can see, for bug reports. It never holds another player's hidden cards. Nothing is sent automatically; it prepares an email to info@wombatgamefactory.com.
- The live site uses Google Analytics behind a cookie-consent banner. It counts games started, finished and left, and for each sends a short anonymous summary: the number of players, people and bots, the bot levels, the rules switches, the show number, how many rounds, how long it took, and for a finished game the kind of seat that won, the winning score and margin, and where a person finished. No names, cards or free text are sent. Neither the banner nor Analytics loads on localhost.

## The bots

- **Easy** plays simply, is honest more often than not, and calls or takes a card without much thought.
- **Medium** works out how likely an entry is to be true from what it has seen, and weighs what each choice could cost.
- **Hard** also guesses the cards it cannot see many times over and plays the show on. It runs in a Web Worker so the page never freezes.

No bot looks at another player's hidden cards.

## Run it locally

There is no build step and nothing to install. The game is plain JavaScript modules, HTML and CSS.

```sh
npm run dev
```

This serves the folder on <http://localhost:8080> (it uses `npx http-server`, so it needs Node.js and an internet connection the first time). Any other static file server works too: serve the repository root and open `index.html` through it. Opening the file directly from disk will not work in most browsers, because modules need a server.

Two URL options are handy while testing: `?seed=7` makes the deals repeatable, and `?botdelay=50` sets the pause (in milliseconds) before each bot move.

## Tests

```sh
npm test
```

Runs every Node test suite: the shared shell's checks and then this game's own (rules, secrets, bots, interface and statistics). It needs only Node.js. `npm run test:engine` runs the subset that needs only the engine and bots.

```sh
npm run test:browser
```

Drives the real page in headless Chromium. This one needs [Playwright](https://playwright.dev) (`npm install -g playwright`, then `npx playwright install chromium`); the tests look for it in the global npm folder, or in the folder named by the `PLAYWRIGHT_PATH` environment variable.

Three more scripts are for preparing a release:

```sh
npm run qa           # a longer browser run from a sub-path, with screenshots in your temp folder
npm run sweep        # checks that nothing private or oversized is in the files that would be published
npm run sweep:plant  # proves the sweep fails when a leak is planted in a scratch copy
```

`npm run sim` plays many games without a browser.

## Project layout

```text
index.html                 the page
kit.css, style.css         the shared shell's styles, then this game's theme and table
src/engine/                the rules: pure functions on a plain-JSON game state (no DOM, no clock)
src/bots/                  Easy, Medium and Hard bots
src/game/                  port.js (what the shell needs from the game) and stats.js
src/ui/                    this game's own parts of the page: table, cards, setup page, typefaces (fonts/)
src/kit/                   the shared page shell; its one module script, app.js, is the page's entry
assets/                    runtime art (manifest.json lists every image)
rules/                     the rule book (PDF, current version only)
tests/                     this game's test suites
tests/kit/                 the shared test suites
kit-lock.json              the shared files' fingerprints
```

The files under `src/kit/`, `tests/kit/` and `kit.css` are shared between games and are never edited here.

## Credits

Game design: Dean Morris, Wombat Game Factory.

The typefaces are Fredoka and Nunito, under the SIL Open Font License (`src/ui/fonts/licence.txt`).

## Copyright

© 2026 Dean Morris. All rights reserved. See [LICENSE](LICENSE.md).

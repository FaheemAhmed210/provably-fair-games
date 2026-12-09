# provably-fair-games

[![CI](https://github.com/FaheemAhmed210/provably-fair-games/actions/workflows/ci.yml/badge.svg)](https://github.com/FaheemAhmed210/provably-fair-games/actions/workflows/ci.yml)
![Tests](https://img.shields.io/badge/tests-42%20passing-brightgreen)
![Dependencies](https://img.shields.io/badge/runtime%20deps-0-blue)
![License](https://img.shields.io/badge/license-MIT-lightgrey)

**Provably fair Dice, Crash and Mines in TypeScript.** Players can check every result themselves. The house edge is exact and is tested statistically. Responsible-gaming limits are built in.

- **Commit-reveal seeds.** The server publishes a SHA-256 hash of its secret seed *before* any bet and reveals the seed afterwards, so it can't change results after the fact.
- **Player-side verification.** `verifyBet()` replays any bet from the revealed seed and flags a swapped seed or a tampered outcome.
- **Exact house edge.** Every game returns `1 − edge` of the stake on average. The test suite checks this by simulating up to 200,000 bets per game.
- **Responsible gaming.** Max bet, session and daily loss limits, bet count limits and cool-off periods are enforced *before* a bet is played.
- **Zero runtime dependencies.** It uses only `node:crypto`. TypeScript, ESM, Node 18+.

## Why

I've built backends for real-money, on-chain casino and prediction-market games (Dice, Crash, Plinko and more) where fairness had to be verifiable and every deploy was gated by a large test suite. This repository is a clean, from-scratch, open-source version of the core ideas. It contains no client code.

## How the fairness works

```mermaid
sequenceDiagram
  participant S as Server
  participant P as Player
  S->>S: serverSeed = random 32 bytes
  S->>P: commit: sha256(serverSeed)
  P->>S: clientSeed (chosen by the player)
  loop each bet (nonce = 0, 1, 2, ...)
    S->>S: HMAC-SHA256(serverSeed, "clientSeed:nonce:round") -> floats -> outcome
    S->>P: outcome + proof (hash, clientSeed, nonce)
  end
  P->>S: rotate seed
  S->>P: reveal serverSeed
  P->>P: sha256(serverSeed) == commitment? replay every bet == claimed?
```

Each float uses 4 bytes of the HMAC: `b0/256 + b1/256² + b2/256³ + b3/256⁴`, a value in `[0, 1)`. Each game turns floats into an outcome:

| Game | Outcome from float `f` | Payout |
|---|---|---|
| **Dice** | `floor(f × 10001) / 100`, a roll from 0.00 to 100.00 | `(1 − edge) / P(win)` for over/under a target |
| **Crash** | `max(1, floor((1 − edge) / (1 − f) × 100) / 100)` | The cash-out target if the round reaches it. `P(crash ≥ x) = (1 − edge) / x`, so every target pays the same RTP. |
| **Mines** | Seeded Fisher-Yates shuffle of 25 tiles, first *m* are mines | `(1 − edge) / P(k picks all safe)` |

Measured return to player with a 1% edge, from the test suite's fixed seeds: **Dice 99.03%** (200k bets), **Crash at 2x 99.00%** (200k rounds), **Mines with 3 mines and 5 picks 98.1%** (50k rounds, within sampling error of 99%).

## Quick start

```bash
npm install github:FaheemAhmed210/provably-fair-games
```

```ts
import { GameSession, verifyBet } from 'provably-fair-games';

const session = new GameSession({
  clientSeed: 'my-lucky-seed',
  limits: { maxBet: 25, sessionLossLimit: 100, coolOffMs: 30 * 60_000 },
});

session.commitment;           // { serverSeedHash, clientSeed, nextNonce }, shown to the player up front

const receipt = session.bet(10, { game: 'crash', cashOut: 2.5 });
receipt.payout;               // 25 or 0
receipt.proof;                // { serverSeedHash, clientSeed, nonce }

const { serverSeed } = session.rotate();   // reveal the old seed, commit a new one

verifyBet({
  serverSeed,
  ...receipt.proof,
  request: { game: 'crash', cashOut: 2.5 },
  claimed: receipt.outcome,
}).valid;                     // true
```

Run `npm run demo` to see a full session: commit, three games, a blocked over-limit bet, reveal and verification.

## Verify a bet without this library

Players shouldn't have to trust the server's own verifier. This standalone script uses only Node's built-in crypto:

```js
const { createHash, createHmac } = require('node:crypto');

const serverSeed = 'example-server-seed';
const clientSeed = 'example-client-seed';
const nonce = 0;

console.log(createHash('sha256').update(serverSeed).digest('hex'));
// bc312ff6586c35f1d9bf690ac74bb65b05b66a97eeb2874598ad604ace9f4b08 (must match the published hash)

const b = createHmac('sha256', serverSeed).update(`${clientSeed}:${nonce}:0`).digest();
const f = b[0] / 256 + b[1] / 256 ** 2 + b[2] / 256 ** 3 + b[3] / 256 ** 4;

console.log(Math.floor(f * 10001) / 100);                          // dice roll: 11.8
console.log(Math.max(1, Math.floor((0.99 / (1 - f)) * 100) / 100)); // crash point: 1.12
```

## Responsible-gaming limits

| Setting | Effect |
|---|---|
| `maxBet` | Blocks any single stake above the limit. |
| `sessionLossLimit` | Blocks a bet if losing it would take the session's net loss past the limit. |
| `dailyLossLimit` | Same, per UTC day. Resets at midnight. |
| `maxBetsPerSession` | Caps the number of bets. |
| `coolOffMs` | After a loss limit is reached, blocks all play for this long. |

Limits are checked before the outcome is computed, and a blocked bet doesn't use up a nonce. Winnings count against losses, so a player who is up isn't blocked early.

## Project layout

```
src/
  rng.ts          seeds, commitment hash, HMAC to floats
  games/dice.ts   roll, win chance, multiplier
  games/crash.ts  crash point, cash-out
  games/mines.ts  mine placement, multiplier table, reveal play
  verify.ts       play any game from seeds; verifyBet()
  limits.ts       responsible-gaming LimitTracker
  session.ts      GameSession: commit, bet, rotate, reveal
test/             42 tests: determinism, ranges, uniformity (chi-square), RTP, tampering, limits
examples/demo.ts
```

## Development

```bash
npm install
npm test        # tsc build, then 42 tests with node:test (about 3 seconds)
```

CI runs the suite on Node 18, 20 and 22 for every push and pull request.

## Notes

This is a reference implementation for learning and for showing how provably fair systems work. Real-money gaming is regulated. A production system also needs licensing, audited RNG certification, secure seed storage and fraud controls.

## License

MIT © [Faheem Ahmed](https://faheemahmed210.github.io)

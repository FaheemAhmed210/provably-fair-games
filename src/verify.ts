import { hashServerSeed, type SeedInput } from './rng.js';
import { playDice, type DiceBet, type DiceResult } from './games/dice.js';
import { playCrash, type CrashResult } from './games/crash.js';
import { playMines, type MinesResult } from './games/mines.js';

export type GameRequest =
  | { game: 'dice'; bet: DiceBet }
  | { game: 'crash'; cashOut: number }
  | { game: 'mines'; mines: number; picks: number[] };

export type GameOutcome =
  | { game: 'dice'; result: DiceResult }
  | { game: 'crash'; result: CrashResult }
  | { game: 'mines'; result: MinesResult };

/** Plays any supported game from seeds. Same inputs, same outcome, every time. */
export function play(input: SeedInput, request: GameRequest, houseEdge = 0.01): GameOutcome {
  switch (request.game) {
    case 'dice':
      return { game: 'dice', result: playDice(input, request.bet, houseEdge) };
    case 'crash':
      return { game: 'crash', result: playCrash(input, request.cashOut, houseEdge) };
    case 'mines':
      return { game: 'mines', result: playMines(input, request.mines, request.picks, houseEdge) };
  }
}

export interface VerifyInput extends SeedInput {
  /** The hash the server published before the bets were placed. */
  serverSeedHash: string;
  request: GameRequest;
  /** What the server said happened. */
  claimed: GameOutcome;
  houseEdge?: number;
}

export interface VerifyResult {
  valid: boolean;
  hashMatches: boolean;
  outcomeMatches: boolean;
  recomputed: GameOutcome;
}

/**
 * The player's check: the revealed seed must hash to the published commitment,
 * and replaying the bet must give exactly the claimed outcome.
 */
export function verifyBet(v: VerifyInput): VerifyResult {
  const hashMatches = hashServerSeed(v.serverSeed) === v.serverSeedHash.toLowerCase();
  const recomputed = play(v, v.request, v.houseEdge);
  const outcomeMatches = JSON.stringify(recomputed) === JSON.stringify(v.claimed);
  return { valid: hashMatches && outcomeMatches, hashMatches, outcomeMatches, recomputed };
}

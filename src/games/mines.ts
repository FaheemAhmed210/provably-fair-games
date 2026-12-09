import { floats, type SeedInput } from '../rng.js';

export const MINES_TILES = 25;

/**
 * Places `mines` mines on a 5x5 board with a seeded Fisher-Yates shuffle.
 * Returns tile indexes 0..24, in the order they were drawn.
 */
export function minePositions(input: SeedInput, mines: number): number[] {
  if (!Number.isInteger(mines) || mines < 1 || mines > MINES_TILES - 1) {
    throw new RangeError(`mines must be an integer from 1 to ${MINES_TILES - 1}`);
  }
  const tiles = Array.from({ length: MINES_TILES }, (_, i) => i);
  const fs = floats(input, mines);
  for (let i = 0; i < mines; i++) {
    const j = i + Math.floor(fs[i] * (MINES_TILES - i));
    [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
  }
  return tiles.slice(0, mines);
}

function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

/** Multiplier after revealing `safe` safe tiles: (1 - edge) / P(all of them are safe). */
export function minesMultiplier(mines: number, safe: number, houseEdge = 0.01): number {
  if (safe < 0 || safe > MINES_TILES - mines) throw new RangeError('too many tiles revealed');
  if (safe === 0) return 1;
  const pSafe = choose(MINES_TILES - mines, safe) / choose(MINES_TILES, safe);
  return Math.floor(((1 - houseEdge) / pSafe) * 10_000) / 10_000;
}

export interface MinesResult {
  mines: number[];
  /** The first picked tile that held a mine, if any. */
  hitMine: number | null;
  /** Safe tiles revealed before stopping or hitting a mine. */
  safeRevealed: number;
  /** Stake multiplier paid: 0 if a mine was hit. */
  payout: number;
}

/** Reveals `picks` in order and cashes out after the last one unless a mine is hit. */
export function playMines(input: SeedInput, mineCount: number, picks: number[], houseEdge = 0.01): MinesResult {
  if (new Set(picks).size !== picks.length) throw new RangeError('picks must be unique');
  if (picks.some((p) => !Number.isInteger(p) || p < 0 || p >= MINES_TILES)) throw new RangeError('picks must be tiles 0..24');
  const mines = minePositions(input, mineCount);
  const mineSet = new Set(mines);
  let safeRevealed = 0;
  for (const p of picks) {
    if (mineSet.has(p)) return { mines, hitMine: p, safeRevealed, payout: 0 };
    safeRevealed++;
  }
  return { mines, hitMine: null, safeRevealed, payout: minesMultiplier(mineCount, safeRevealed, houseEdge) };
}

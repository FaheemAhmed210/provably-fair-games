import { floats, type SeedInput } from '../rng.js';

export const CRASH_MAX = 1_000_000;

/**
 * The multiplier at which the round crashes, 1.00 or higher, rounded down to 0.01.
 *
 * With f uniform in [0, 1), crash = (1 - edge) / (1 - f) gives
 * P(crash >= x) = (1 - edge) / x for every x >= 1, so cashing out at any
 * target returns exactly (1 - edge) of the stake on average.
 */
export function crashPoint(input: SeedInput, houseEdge = 0.01): number {
  const [f] = floats(input, 1);
  const raw = (1 - houseEdge) / (1 - f);
  return Math.min(CRASH_MAX, Math.max(1, Math.floor(raw * 100) / 100));
}

export interface CrashResult {
  crashPoint: number;
  cashOut: number;
  win: boolean;
  /** Stake multiplier paid: cashOut on a win, 0 on a loss. */
  payout: number;
}

/** Plays a round with an automatic cash-out target. */
export function playCrash(input: SeedInput, cashOut: number, houseEdge = 0.01): CrashResult {
  if (!(cashOut >= 1.01)) throw new RangeError('cash-out must be at least 1.01');
  const point = crashPoint(input, houseEdge);
  const win = point >= cashOut;
  return { crashPoint: point, cashOut, win, payout: win ? cashOut : 0 };
}

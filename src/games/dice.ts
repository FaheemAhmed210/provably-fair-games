import { floats, type SeedInput } from '../rng.js';

export interface DiceBet {
  /** Roll threshold, 0.01 to 99.99. */
  target: number;
  /** Win if the roll is over (or under) the target. */
  direction: 'over' | 'under';
}

export interface DiceResult {
  roll: number;
  win: boolean;
  /** Chance to win, as a percent. */
  winChance: number;
  /** Payout multiplier on the stake when the bet wins. */
  multiplier: number;
}

export const DICE_MIN_TARGET = 0.01;
export const DICE_MAX_TARGET = 99.99;

/** A roll from 0.00 to 100.00 in steps of 0.01 (10,001 outcomes). */
export function diceRoll(input: SeedInput): number {
  const [f] = floats(input, 1);
  return Math.floor(f * 10_001) / 100;
}

export function diceWinChance({ target, direction }: DiceBet): number {
  if (!(target >= DICE_MIN_TARGET && target <= DICE_MAX_TARGET)) {
    throw new RangeError(`target must be between ${DICE_MIN_TARGET} and ${DICE_MAX_TARGET}`);
  }
  // Rolls are 0.00..100.00. "over 50" wins on 50.01..100.00 = 5,000 of the 10,001 outcomes.
  const winning = direction === 'over' ? Math.round((100 - target) * 100) : Math.round(target * 100);
  return (winning / 10_001) * 100;
}

/** Fair multiplier minus the house edge: (1 - edge) / P(win). */
export function diceMultiplier(bet: DiceBet, houseEdge = 0.01): number {
  return Math.floor(((1 - houseEdge) / (diceWinChance(bet) / 100)) * 10_000) / 10_000;
}

export function playDice(input: SeedInput, bet: DiceBet, houseEdge = 0.01): DiceResult {
  const roll = diceRoll(input);
  const win = bet.direction === 'over' ? roll > bet.target : roll < bet.target;
  return { roll, win, winChance: diceWinChance(bet), multiplier: diceMultiplier(bet, houseEdge) };
}

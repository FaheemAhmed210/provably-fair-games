import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  crashPoint,
  diceMultiplier,
  diceRoll,
  diceWinChance,
  minePositions,
  minesMultiplier,
  playCrash,
  playDice,
  playMines,
} from '../src/index.js';

const seed = (nonce: number) => ({ serverSeed: 'test-server-seed', clientSeed: 'test-client', nonce });

describe('dice', () => {
  it('rolls between 0.00 and 100.00 with two decimals', () => {
    for (let n = 0; n < 5_000; n++) {
      const r = diceRoll(seed(n));
      assert.ok(r >= 0 && r <= 100);
      assert.ok(Math.abs(r * 100 - Math.round(r * 100)) < 1e-9, `not two decimals: ${r}`);
    }
  });

  it('computes win chance from the 10,001 possible rolls', () => {
    assert.equal(diceWinChance({ target: 50, direction: 'over' }), (5_000 / 10_001) * 100);
    assert.equal(diceWinChance({ target: 50, direction: 'under' }), (5_000 / 10_001) * 100);
    assert.equal(diceWinChance({ target: 99.99, direction: 'under' }), (9_999 / 10_001) * 100);
  });

  it('pays the fair multiplier minus the house edge', () => {
    const bet = { target: 50, direction: 'over' as const };
    assert.ok(Math.abs(diceMultiplier(bet) * (diceWinChance(bet) / 100) - 0.99) < 1e-4);
    assert.ok(diceMultiplier(bet, 0) > diceMultiplier(bet, 0.01));
  });

  it('rejects targets outside 0.01 to 99.99', () => {
    assert.throws(() => diceWinChance({ target: 0, direction: 'over' }), RangeError);
    assert.throws(() => diceWinChance({ target: 100, direction: 'under' }), RangeError);
  });

  it('decides wins strictly over or under the target', () => {
    for (let n = 0; n < 1_000; n++) {
      const over = playDice(seed(n), { target: 50, direction: 'over' });
      assert.equal(over.win, over.roll > 50);
      const under = playDice(seed(n), { target: 50, direction: 'under' });
      assert.equal(under.win, under.roll < 50);
    }
  });

  it('returns about 99% to players over 200,000 bets', () => {
    const bet = { target: 50, direction: 'over' as const };
    let returned = 0;
    const n = 200_000;
    for (let i = 0; i < n; i++) {
      const r = playDice(seed(i), bet);
      if (r.win) returned += r.multiplier;
    }
    const rtp = returned / n;
    assert.ok(Math.abs(rtp - 0.99) < 0.01, `return to player was ${rtp.toFixed(4)}`);
  });
});

describe('crash', () => {
  it('never crashes below 1.00 and rounds down to cents', () => {
    for (let n = 0; n < 5_000; n++) {
      const c = crashPoint(seed(n));
      assert.ok(c >= 1);
      assert.ok(Math.abs(c * 100 - Math.round(c * 100)) < 1e-9, `not two decimals: ${c}`);
    }
  });

  it('crashes at 2x or above about 49.5% of the time', () => {
    const n = 200_000;
    let atLeast2 = 0;
    for (let i = 0; i < n; i++) if (crashPoint(seed(i)) >= 2) atLeast2++;
    const p = atLeast2 / n;
    assert.ok(Math.abs(p - 0.495) < 0.005, `P(crash >= 2) was ${p.toFixed(4)}`);
  });

  it('pays the cash-out multiplier only if the round reaches it', () => {
    for (let n = 0; n < 1_000; n++) {
      const r = playCrash(seed(n), 1.5);
      assert.equal(r.win, r.crashPoint >= 1.5);
      assert.equal(r.payout, r.win ? 1.5 : 0);
    }
  });

  it('rejects a cash-out below 1.01', () => {
    assert.throws(() => playCrash(seed(0), 1), RangeError);
  });

  it('returns about 99% to players at any cash-out target', () => {
    for (const target of [1.5, 3, 10]) {
      const n = 200_000;
      let returned = 0;
      for (let i = 0; i < n; i++) returned += playCrash(seed(i), target).payout;
      const rtp = returned / n;
      assert.ok(Math.abs(rtp - 0.99) < 0.03, `RTP at ${target}x was ${rtp.toFixed(4)}`);
    }
  });
});

describe('mines', () => {
  it('places the requested number of distinct mines on the board', () => {
    for (let n = 0; n < 2_000; n++) {
      const m = minePositions(seed(n), 5);
      assert.equal(m.length, 5);
      assert.equal(new Set(m).size, 5);
      assert.ok(m.every((t) => t >= 0 && t < 25));
    }
  });

  it('spreads mines evenly over all 25 tiles', () => {
    const counts = new Array(25).fill(0);
    const n = 40_000;
    for (let i = 0; i < n; i++) for (const t of minePositions(seed(i), 3)) counts[t]++;
    const expected = (n * 3) / 25;
    for (const c of counts) assert.ok(Math.abs(c - expected) / expected < 0.05, `tile count ${c} vs ${expected}`);
  });

  it('rejects impossible mine counts', () => {
    assert.throws(() => minePositions(seed(0), 0), RangeError);
    assert.throws(() => minePositions(seed(0), 25), RangeError);
  });

  it('prices each reveal from the odds of staying safe', () => {
    assert.equal(minesMultiplier(3, 0), 1);
    // 1 mine, 1 safe pick: P = 24/25, multiplier = 0.99 / 0.96
    assert.equal(minesMultiplier(1, 1), Math.floor((0.99 / 0.96) * 10_000) / 10_000);
    assert.ok(minesMultiplier(5, 3) > minesMultiplier(3, 3));
    assert.ok(minesMultiplier(3, 4) > minesMultiplier(3, 3));
  });

  it('stops at the first mine and pays nothing', () => {
    const mines = minePositions(seed(7), 3);
    const safe = [...Array(25).keys()].filter((t) => !mines.includes(t));
    const r = playMines(seed(7), 3, [safe[0], mines[1], safe[1]]);
    assert.equal(r.hitMine, mines[1]);
    assert.equal(r.safeRevealed, 1);
    assert.equal(r.payout, 0);
  });

  it('pays the multiplier for every safe tile revealed', () => {
    const mines = minePositions(seed(8), 3);
    const safe = [...Array(25).keys()].filter((t) => !mines.includes(t)).slice(0, 4);
    const r = playMines(seed(8), 3, safe);
    assert.equal(r.hitMine, null);
    assert.equal(r.payout, minesMultiplier(3, 4));
  });

  it('rejects duplicate or out-of-range picks', () => {
    assert.throws(() => playMines(seed(0), 3, [1, 1]), RangeError);
    assert.throws(() => playMines(seed(0), 3, [25]), RangeError);
  });

  it('returns about 99% to players over 50,000 rounds', () => {
    const n = 50_000;
    let returned = 0;
    for (let i = 0; i < n; i++) returned += playMines(seed(i), 3, [0, 1, 2, 3, 4]).payout;
    const rtp = returned / n;
    assert.ok(Math.abs(rtp - 0.99) < 0.02, `return to player was ${rtp.toFixed(4)}`);
  });
});

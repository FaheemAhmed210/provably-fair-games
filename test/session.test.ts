import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  GameSession,
  LimitError,
  LimitTracker,
  hashServerSeed,
  verifyBet,
  type GameOutcome,
  type GameRequest,
} from '../src/index.js';

const seeds = ['seed-one', 'seed-two', 'seed-three'];
const fixedSession = (extra = {}) => {
  let i = 0;
  return new GameSession({ clientSeed: 'player-seed', serverSeedFactory: () => seeds[i++], ...extra });
};

describe('GameSession', () => {
  it('publishes a hash of the server seed, never the seed', () => {
    const s = fixedSession();
    assert.equal(s.commitment.serverSeedHash, hashServerSeed('seed-one'));
    assert.ok(!JSON.stringify(s.commitment).includes('seed-one'));
  });

  it('uses a new nonce for every bet', () => {
    const s = fixedSession();
    const nonces = [0, 1, 2].map(() => s.bet(1, { game: 'dice', bet: { target: 50, direction: 'over' } }).proof.nonce);
    assert.deepEqual(nonces, [0, 1, 2]);
  });

  it('settles payouts and net results', () => {
    const s = fixedSession();
    for (let i = 0; i < 50; i++) {
      const r = s.bet(10, { game: 'crash', cashOut: 2 });
      assert.equal(r.outcome.game, 'crash');
      const won = r.outcome.game === 'crash' && r.outcome.result.win;
      assert.equal(r.payout, won ? 20 : 0);
      assert.equal(r.net, r.payout - 10);
    }
  });

  it('reveals a seed that matches the earlier commitment, then commits a new one', () => {
    const s = fixedSession();
    const before = s.commitment.serverSeedHash;
    s.bet(1, { game: 'crash', cashOut: 2 });
    const revealed = s.rotate();
    assert.equal(revealed.serverSeed, 'seed-one');
    assert.equal(hashServerSeed(revealed.serverSeed), before);
    assert.equal(revealed.betsPlaced, 1);
    assert.equal(s.commitment.serverSeedHash, hashServerSeed('seed-two'));
    assert.equal(s.commitment.nextNonce, 0);
  });

  it('rotates the server seed when the player changes their client seed', () => {
    const s = fixedSession();
    const revealed = s.setClientSeed('new-player-seed');
    assert.equal(revealed.clientSeed, 'player-seed');
    assert.equal(s.commitment.clientSeed, 'new-player-seed');
    assert.throws(() => s.setClientSeed(''), RangeError);
  });

  it('lets the player verify every bet after the reveal', () => {
    const s = fixedSession();
    const requests: GameRequest[] = [
      { game: 'dice', bet: { target: 30, direction: 'under' } },
      { game: 'crash', cashOut: 3 },
      { game: 'mines', mines: 3, picks: [0, 12, 24] },
    ];
    const receipts = requests.map((req) => s.bet(5, req));
    const { serverSeed } = s.rotate();
    receipts.forEach((r, i) => {
      const v = verifyBet({ serverSeed, ...r.proof, request: requests[i], claimed: r.outcome });
      assert.equal(v.valid, true);
    });
  });
});

describe('verifyBet', () => {
  const s = fixedSession();
  const receipt = s.bet(1, { game: 'dice', bet: { target: 50, direction: 'over' } });
  const { serverSeed } = s.rotate();
  const base = { serverSeed, ...receipt.proof, request: { game: 'dice' as const, bet: { target: 50, direction: 'over' as const } } };

  it('catches a server that reveals a different seed', () => {
    const v = verifyBet({ ...base, serverSeed: 'swapped', claimed: receipt.outcome });
    assert.equal(v.hashMatches, false);
    assert.equal(v.valid, false);
  });

  it('catches a tampered outcome', () => {
    const forged = structuredClone(receipt.outcome) as GameOutcome & { game: 'dice' };
    forged.result.roll = forged.result.roll > 50 ? 10 : 90;
    forged.result.win = !forged.result.win;
    const v = verifyBet({ ...base, claimed: forged });
    assert.equal(v.hashMatches, true);
    assert.equal(v.outcomeMatches, false);
  });
});

describe('responsible-gaming limits', () => {
  it('blocks a stake above the max bet', () => {
    const t = new LimitTracker({ maxBet: 50 });
    assert.doesNotThrow(() => t.check(50));
    assert.throws(() => t.check(51), (e: unknown) => e instanceof LimitError && e.reason === 'max-bet');
  });

  it('blocks a bet that could push losses past the session limit', () => {
    const t = new LimitTracker({ sessionLossLimit: 100 });
    t.record(-80);
    assert.doesNotThrow(() => t.check(20));
    assert.throws(() => t.check(21), (e: unknown) => e instanceof LimitError && e.reason === 'session-loss');
  });

  it('counts winnings against losses', () => {
    const t = new LimitTracker({ sessionLossLimit: 100 });
    t.record(-80);
    t.record(+50);
    assert.doesNotThrow(() => t.check(70));
  });

  it('resets the daily loss limit at midnight UTC', () => {
    let now = Date.UTC(2026, 11, 9, 23, 0);
    const t = new LimitTracker({ dailyLossLimit: 100 }, () => now);
    t.record(-100);
    assert.throws(() => t.check(1), (e: unknown) => e instanceof LimitError && e.reason === 'daily-loss');
    now = Date.UTC(2026, 11, 10, 0, 1);
    assert.doesNotThrow(() => t.check(1));
  });

  it('caps the number of bets per session', () => {
    const t = new LimitTracker({ maxBetsPerSession: 2 });
    t.record(-1);
    t.record(-1);
    assert.throws(() => t.check(1), (e: unknown) => e instanceof LimitError && e.reason === 'bet-count');
  });

  it('starts a cool-off when a loss limit is reached', () => {
    let now = Date.UTC(2026, 11, 9, 12, 0);
    const t = new LimitTracker({ sessionLossLimit: 50, coolOffMs: 30 * 60_000 }, () => now);
    t.record(-50);
    assert.throws(() => t.check(1), (e: unknown) => e instanceof LimitError && e.reason === 'cool-off');
    now += 31 * 60_000;
    // The cool-off has ended, but the session loss limit still applies.
    assert.throws(() => t.check(1), (e: unknown) => e instanceof LimitError && e.reason === 'session-loss');
  });

  it('enforces limits inside a game session before the bet is played', () => {
    const s = fixedSession({ limits: { maxBet: 10 } });
    assert.throws(() => s.bet(11, { game: 'crash', cashOut: 2 }), LimitError);
    assert.equal(s.commitment.nextNonce, 0);
  });
});

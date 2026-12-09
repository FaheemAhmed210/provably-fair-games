import { generateServerSeed, hashServerSeed } from './rng.js';
import { play, type GameOutcome, type GameRequest } from './verify.js';
import { LimitTracker, type LimitSettings } from './limits.js';

export interface BetReceipt {
  outcome: GameOutcome;
  stake: number;
  /** Amount returned to the player (0 on a loss). */
  payout: number;
  net: number;
  /** Everything the player needs to verify the bet once the seed is revealed. */
  proof: { serverSeedHash: string; clientSeed: string; nonce: number };
}

export interface RevealedSeed {
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  /** Number of bets placed with this seed (nonces 0..betsPlaced-1). */
  betsPlaced: number;
}

export interface SessionOptions {
  clientSeed?: string;
  houseEdge?: number;
  limits?: LimitSettings;
  /** Injected for tests. */
  serverSeedFactory?: () => string;
  now?: () => number;
}

/** Server-side game session: commits a seed, settles bets, rotates and reveals seeds. */
export class GameSession {
  private serverSeed: string;
  private clientSeed: string;
  private nonce = 0;
  private readonly houseEdge: number;
  private readonly newSeed: () => string;
  private readonly limits?: LimitTracker;

  constructor(opts: SessionOptions = {}) {
    this.newSeed = opts.serverSeedFactory ?? generateServerSeed;
    this.serverSeed = this.newSeed();
    this.clientSeed = opts.clientSeed ?? generateServerSeed().slice(0, 16);
    this.houseEdge = opts.houseEdge ?? 0.01;
    if (opts.limits) this.limits = new LimitTracker(opts.limits, opts.now);
  }

  /** Published before any bet. Never reveals the seed itself. */
  get commitment() {
    return { serverSeedHash: hashServerSeed(this.serverSeed), clientSeed: this.clientSeed, nextNonce: this.nonce };
  }

  bet(stake: number, request: GameRequest): BetReceipt {
    this.limits?.check(stake);
    const nonce = this.nonce;
    const outcome = play({ serverSeed: this.serverSeed, clientSeed: this.clientSeed, nonce }, request, this.houseEdge);
    this.nonce++;

    const multiplier =
      outcome.game === 'dice' ? (outcome.result.win ? outcome.result.multiplier : 0) : outcome.result.payout;
    const payout = Math.floor(stake * multiplier * 100) / 100;
    const net = Math.round((payout - stake) * 100) / 100;
    this.limits?.record(net);

    return {
      outcome,
      stake,
      payout,
      net,
      proof: { serverSeedHash: hashServerSeed(this.serverSeed), clientSeed: this.clientSeed, nonce },
    };
  }

  /** Player changes their client seed. Rotates the server seed too, so old bets can be verified. */
  setClientSeed(clientSeed: string): RevealedSeed {
    if (!clientSeed) throw new RangeError('client seed must not be empty');
    const revealed = this.rotate();
    this.clientSeed = clientSeed;
    return revealed;
  }

  /** Reveals the current server seed and commits a new one. The nonce restarts at 0. */
  rotate(): RevealedSeed {
    const revealed: RevealedSeed = {
      serverSeed: this.serverSeed,
      serverSeedHash: hashServerSeed(this.serverSeed),
      clientSeed: this.clientSeed,
      betsPlaced: this.nonce,
    };
    this.serverSeed = this.newSeed();
    this.nonce = 0;
    return revealed;
  }

  get limitState() {
    return this.limits?.state;
  }
}

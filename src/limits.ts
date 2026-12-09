/**
 * Responsible-gaming limits a player sets for themselves.
 * Checked before every bet. A breached limit blocks the bet; it never adjusts it.
 */

export interface LimitSettings {
  /** Largest single stake. */
  maxBet?: number;
  /** Largest net loss in one session. */
  sessionLossLimit?: number;
  /** Largest net loss per calendar day (UTC). */
  dailyLossLimit?: number;
  /** Most bets per session. */
  maxBetsPerSession?: number;
  /** After a loss limit is hit, block play for this many ms. */
  coolOffMs?: number;
}

export type LimitReason = 'max-bet' | 'session-loss' | 'daily-loss' | 'bet-count' | 'cool-off';

export class LimitError extends Error {
  constructor(readonly reason: LimitReason, message: string) {
    super(message);
    this.name = 'LimitError';
  }
}

const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export class LimitTracker {
  private sessionNet = 0;
  private dailyNet = 0;
  private day: string;
  private bets = 0;
  private coolOffUntil = 0;

  constructor(private readonly settings: LimitSettings, private readonly now: () => number = Date.now) {
    this.day = utcDay(now());
  }

  /** Throws LimitError if this stake would break a limit. Call before the bet. */
  check(stake: number): void {
    if (!(stake > 0)) throw new RangeError('stake must be positive');
    const t = this.now();
    this.rollDay(t);
    const s = this.settings;

    if (t < this.coolOffUntil) {
      throw new LimitError('cool-off', `Cool-off active for ${Math.ceil((this.coolOffUntil - t) / 60_000)} more minute(s)`);
    }
    if (s.maxBet !== undefined && stake > s.maxBet) {
      throw new LimitError('max-bet', `Stake ${stake} is above the max bet of ${s.maxBet}`);
    }
    if (s.maxBetsPerSession !== undefined && this.bets >= s.maxBetsPerSession) {
      throw new LimitError('bet-count', `Session bet limit of ${s.maxBetsPerSession} reached`);
    }
    // A bet can lose at most its stake, so block it if that loss would cross a limit.
    if (s.sessionLossLimit !== undefined && -this.sessionNet + stake > s.sessionLossLimit) {
      throw new LimitError('session-loss', `This stake could exceed the session loss limit of ${s.sessionLossLimit}`);
    }
    if (s.dailyLossLimit !== undefined && -this.dailyNet + stake > s.dailyLossLimit) {
      throw new LimitError('daily-loss', `This stake could exceed the daily loss limit of ${s.dailyLossLimit}`);
    }
  }

  /** Records a settled bet. `net` is the payout minus the stake (negative for a loss). */
  record(net: number): void {
    const t = this.now();
    this.rollDay(t);
    this.bets++;
    this.sessionNet += net;
    this.dailyNet += net;
    const s = this.settings;
    const hitLoss =
      (s.sessionLossLimit !== undefined && -this.sessionNet >= s.sessionLossLimit) ||
      (s.dailyLossLimit !== undefined && -this.dailyNet >= s.dailyLossLimit);
    if (hitLoss && s.coolOffMs) this.coolOffUntil = t + s.coolOffMs;
  }

  get state() {
    return { sessionNet: this.sessionNet, dailyNet: this.dailyNet, bets: this.bets, coolOffUntil: this.coolOffUntil };
  }

  private rollDay(t: number): void {
    const d = utcDay(t);
    if (d !== this.day) {
      this.day = d;
      this.dailyNet = 0;
    }
  }
}

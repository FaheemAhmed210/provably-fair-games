/**
 * A short session: commit, play three games, reveal, verify.
 *   npm run demo
 */
import { GameSession, LimitError, verifyBet, type GameRequest } from '../src/index.js';

const session = new GameSession({ clientSeed: 'my-lucky-seed', limits: { maxBet: 25, sessionLossLimit: 100 } });

console.log('Server commitment (published before any bet):');
console.log(session.commitment, '\n');

const plays: Array<[number, GameRequest]> = [
  [10, { game: 'dice', bet: { target: 49.5, direction: 'over' } }],
  [10, { game: 'crash', cashOut: 2.5 }],
  [10, { game: 'mines', mines: 3, picks: [0, 6, 12, 18] }],
];

const receipts = plays.map(([stake, request]) => {
  const r = session.bet(stake, request);
  console.log(`${request.game.padEnd(5)} stake ${stake} -> payout ${r.payout} (net ${r.net >= 0 ? '+' : ''}${r.net})`);
  return { r, request };
});

try {
  session.bet(50, { game: 'crash', cashOut: 2 });
} catch (err) {
  if (err instanceof LimitError) console.log(`\nBlocked by a limit: ${err.message}`);
}

const revealed = session.rotate();
console.log('\nRevealed seed:', revealed.serverSeed);

for (const { r, request } of receipts) {
  const v = verifyBet({ serverSeed: revealed.serverSeed, ...r.proof, request, claimed: r.outcome });
  console.log(`verify nonce ${r.proof.nonce}: ${v.valid ? 'valid' : 'INVALID'}`);
}

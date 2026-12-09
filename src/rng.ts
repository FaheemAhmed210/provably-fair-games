import { createHash, createHmac, randomBytes } from 'node:crypto';

/**
 * Provably fair randomness (commit-reveal).
 *
 * 1. The server picks a secret `serverSeed` and publishes only its SHA-256 hash.
 * 2. The player picks a `clientSeed`. Every bet uses the next `nonce`.
 * 3. Outcomes come from HMAC-SHA256(serverSeed, `${clientSeed}:${nonce}:${round}`).
 * 4. When the seed is rotated, the server reveals `serverSeed`. Anyone can check that
 *    it hashes to the published value and recompute every result.
 *
 * The server can't change a result after the bet (the hash is committed), and it
 * can't predict the player's client seed in advance.
 */

export interface SeedInput {
  serverSeed: string;
  clientSeed: string;
  nonce: number;
}

export function generateServerSeed(): string {
  return randomBytes(32).toString('hex');
}

export function hashServerSeed(serverSeed: string): string {
  return createHash('sha256').update(serverSeed).digest('hex');
}

/** 32 bytes of deterministic randomness for one (seed, nonce, round). */
export function hmacBytes({ serverSeed, clientSeed, nonce }: SeedInput, round: number): Buffer {
  if (!Number.isInteger(nonce) || nonce < 0) throw new RangeError('nonce must be a non-negative integer');
  return createHmac('sha256', serverSeed).update(`${clientSeed}:${nonce}:${round}`).digest();
}

/**
 * `count` floats in [0, 1). Each float uses 4 bytes:
 * b0/256 + b1/256^2 + b2/256^3 + b3/256^4, so it never reaches 1.
 * One HMAC gives 8 floats; more rounds are hashed as needed.
 */
export function floats(input: SeedInput, count: number): number[] {
  const out: number[] = [];
  for (let round = 0; out.length < count; round++) {
    const bytes = hmacBytes(input, round);
    for (let i = 0; i + 4 <= bytes.length && out.length < count; i += 4) {
      out.push(bytes[i] / 256 + bytes[i + 1] / 256 ** 2 + bytes[i + 2] / 256 ** 3 + bytes[i + 3] / 256 ** 4);
    }
  }
  return out;
}

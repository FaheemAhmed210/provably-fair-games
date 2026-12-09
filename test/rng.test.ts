import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { floats, generateServerSeed, hashServerSeed, hmacBytes } from '../src/index.js';

const seed = { serverSeed: 'test-server-seed', clientSeed: 'test-client', nonce: 0 };

describe('seeds', () => {
  it('generates 64-character hex server seeds that differ every time', () => {
    const a = generateServerSeed();
    const b = generateServerSeed();
    assert.match(a, /^[0-9a-f]{64}$/);
    assert.notEqual(a, b);
  });

  it('commits to a seed with SHA-256', () => {
    assert.equal(hashServerSeed('abc'), createHash('sha256').update('abc').digest('hex'));
  });

  it('rejects a negative or fractional nonce', () => {
    assert.throws(() => hmacBytes({ ...seed, nonce: -1 }, 0), RangeError);
    assert.throws(() => hmacBytes({ ...seed, nonce: 1.5 }, 0), RangeError);
  });
});

describe('floats', () => {
  it('is deterministic for the same seeds and nonce', () => {
    assert.deepEqual(floats(seed, 5), floats(seed, 5));
  });

  it('changes with the nonce, the client seed and the server seed', () => {
    const base = floats(seed, 1)[0];
    assert.notEqual(floats({ ...seed, nonce: 1 }, 1)[0], base);
    assert.notEqual(floats({ ...seed, clientSeed: 'other' }, 1)[0], base);
    assert.notEqual(floats({ ...seed, serverSeed: 'other' }, 1)[0], base);
  });

  it('returns values in [0, 1)', () => {
    for (let nonce = 0; nonce < 2_000; nonce++) {
      for (const f of floats({ ...seed, nonce }, 3)) assert.ok(f >= 0 && f < 1, `out of range: ${f}`);
    }
  });

  it('draws more HMAC rounds when more than 8 floats are needed', () => {
    const twenty = floats(seed, 20);
    assert.equal(twenty.length, 20);
    assert.deepEqual(twenty.slice(0, 8), floats(seed, 8));
    assert.equal(new Set(twenty).size, 20);
  });

  it('is uniform (chi-square over 20 bins, 100k draws)', () => {
    const bins = new Array(20).fill(0);
    const n = 100_000;
    for (let nonce = 0; nonce < n / 4; nonce++) {
      for (const f of floats({ ...seed, nonce }, 4)) bins[Math.floor(f * 20)]++;
    }
    const expected = n / 20;
    const chi2 = bins.reduce((s, o) => s + (o - expected) ** 2 / expected, 0);
    assert.ok(chi2 < 43.82, `chi-square ${chi2.toFixed(2)} too high for 19 degrees of freedom (p < 0.001)`);
  });
});

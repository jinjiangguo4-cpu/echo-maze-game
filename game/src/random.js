// random.js — a tiny seeded random source, so every maze is reproducible
// from its seed and a run can be replayed exactly (the screenshot staging
// and the solvability tests both lean on that).

/** Hash a string or number seed into a 32-bit integer. */
export function hashSeed(seed) {
  const text = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Mulberry32: fast, decent-quality 32-bit generator. Returns floats in [0, 1). */
export function makeRandom(seed) {
  let state = hashSeed(seed) || 0x9e3779b9;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    /** Integer in [0, n). */
    int: (n) => Math.floor(next() * n),
    /** Float in [lo, hi). */
    range: (lo, hi) => lo + next() * (hi - lo),
    /** A random element of a non-empty array. */
    pick: (items) => items[Math.floor(next() * items.length)],
    /** In-place Fisher–Yates shuffle; returns the array. */
    shuffle(items) {
      for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [items[i], items[j]] = [items[j], items[i]];
      }
      return items;
    },
  };
}

/** Derive a child seed for one level of a run, e.g. deriveSeed(runSeed, level). */
export function deriveSeed(seed, salt) {
  return `${seed}:${salt}`;
}

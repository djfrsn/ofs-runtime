/** Numbers from a seed: the same seed gives the same numbers in the same order. */

/** A function that gives the next number, from 0 up to 1 (mulberry32). */
export function randomFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** A whole number from `low` to `high`, both included. */
export const between = (random, low, high) =>
  low + Math.floor(random() * (high - low + 1));

export const oneOf = (random, values) =>
  values[between(random, 0, values.length - 1)];

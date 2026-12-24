export function randomFrom(seed: number): () => number;
export function between(random: () => number, low: number, high: number): number;
export function oneOf<Value>(
  random: () => number,
  values: readonly Value[],
): Value;

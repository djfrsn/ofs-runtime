/** Times of a scenario, judged by their 95th percentile: one slow read of a busy machine is not a promise broken. */

export function percentile(samples, part) {
  const sorted = samples.toSorted((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * part) - 1)];
}

/** What each reading that is over its limit says: `{ what, samples, limit }`, in milliseconds. */
export function readingProblems(readings) {
  return readings.flatMap(({ what, samples, limit }) => {
    const slow = percentile(samples, 0.95);
    return slow <= limit
      ? []
      : [
          `${what} took ${slow.toFixed(0)} ms (95th percentile of ${samples.length}), over the limit of ${limit} ms`,
        ];
  });
}

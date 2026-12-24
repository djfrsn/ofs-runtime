export function percentile(samples: readonly number[], part: number): number;
export function readingProblems(
  readings: readonly {
    what: string;
    samples: readonly number[];
    limit: number;
  }[],
): string[];

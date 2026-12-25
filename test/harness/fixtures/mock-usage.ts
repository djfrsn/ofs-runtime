/**
 * The usage a turn of the mock agent reports. `@tokens-only` reports tokens with a cached split and
 * no cost at all, as `codex` does; every other turn reports the small totals the cost tests expect.
 */
export function reportedUsage(tokensOnly: boolean) {
  return tokensOnly
    ? {
        inputTokens: 1000,
        outputTokens: 20,
        cachedReadTokens: 800,
        cachedWriteTokens: 100,
        totalTokens: 1920,
      }
    : { inputTokens: 10, outputTokens: 5, totalTokens: 15 };
}

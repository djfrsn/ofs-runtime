// @module-tag ordinary
/** The counts of tokens, as every page writes them. */
import { expect, test } from "vitest";
import { tokensText } from "./format.ts";

test.each([
  [0, "0"],
  [640, "640"],
  [999, "999"],
  [1000, "1k"],
  [1499, "1k"],
  [128_400, "128k"],
  [999_499, "999k"],
  // Never "1000k".
  [999_500, "1.00m"],
  [999_999, "1.00m"],
  [1_000_000, "1.00m"],
  [12_573_000, "12.57m"],
  [1_234_567_000, "1234.57m"],
])("%i tokens are %s", (count, words) => {
  expect(tokensText(count)).toBe(words);
});

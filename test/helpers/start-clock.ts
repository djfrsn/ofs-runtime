/**
 * Runs before every test file. With `OFS_TEST_NOW=<time>` the test process believes it is that
 * moment: Vitest's fake clock gives `new Date()` and `Date.now()`, starting there and going on
 * with the real one, so a wait still ends. Timers stay real. Without the variable nothing changes.
 * It shows that a test passes at any time of day without changing the machine's clock
 * (docs/quality.md, "The clock and the time zone"). A time without a zone is in the zone of the
 * tests, UTC.
 */
import { vi } from "vitest";

const start = process.env["OFS_TEST_NOW"];
if (start) {
  const now = Date.parse(start);
  if (Number.isNaN(now)) throw new Error(`OFS_TEST_NOW is no time: ${start}`);
  vi.useFakeTimers({ now, toFake: ["Date"], shouldAdvanceTime: true });
}

/**
 * For `describe(name, BESIDE, …)`: tests that mostly wait for programs run beside each other. On
 * Windows, where starting a program is what takes the time, they run one after another. Each test
 * needs folders and an environment of its own (docs/quality.md, "When a test starts a process"), and
 * one that uses `expect.poll` takes `expect` from its context: `async ({ expect }) => …`. The
 * imported one fails when a test beside it has just ended.
 *
 * Only on the forge (`CI` is set there), where a runner has one run of the suite to itself. On a
 * machine that runs several tasks' suites at once, tests that each start `git` and `node` beside
 * each other ran out of their time: the check of a task failed 9 times of 18 on such tests in the
 * hour after they began to, against 6 of 130 before (docs/history/dogfood-2026-12.md).
 */
export const BESIDE = {
  concurrent: process.platform !== "win32" && Boolean(process.env["CI"]),
};

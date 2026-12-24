/**
 * For `describe(name, BESIDE, …)`: tests that mostly wait for programs run beside each other. On
 * Windows, where starting a program is what takes the time, they run one after another. Each test
 * needs folders and an environment of its own (docs/quality.md, "When a test starts a process"), and
 * one that uses `expect.poll` takes `expect` from its context: `async ({ expect }) => …`. The
 * imported one fails when a test beside it has just ended.
 */
export const BESIDE = { concurrent: process.platform !== "win32" };

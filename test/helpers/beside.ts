/**
 * For `describe(name, BESIDE, …)`: tests that mostly wait for programs run beside each other. On
 * Windows, where starting a program is what takes the time, they run one after another. Each test
 * needs folders and an environment of its own (docs/quality.md, "When a test starts a process").
 */
export const BESIDE = { concurrent: process.platform !== "win32" };

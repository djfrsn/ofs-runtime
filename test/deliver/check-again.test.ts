// @module-tag protection
/** Which earlier pass of a check a new delivery may count (docs/delivery.md, "What is tried again"). */
import { expect, it } from "vitest";
import { passedBefore } from "../../src/exec/check-again.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { envelope, TASK } from "./sync-setup.js";

const at = { stage: "deliver", visit: 1, name: "test", command: "npm test" };

const ran = (checkedCommit?: string): OfsEvent => ({
  ...envelope(TASK, 1),
  type: "check.ran",
  stage: at.stage,
  payload: {
    ...(checkedCommit !== undefined && { checkedCommit }),
    visit: at.visit,
    attempt: 1,
    name: at.name,
    command: at.command,
    passed: true,
    exitCode: 0,
    timedOut: false,
    durationMs: 5,
    output: { sha256: "0".repeat(64), size: 0, text: "" },
  },
});

const failed: OfsEvent = {
  ...envelope(TASK, 2),
  type: "deliver.failed",
  stage: at.stage,
  payload: { visit: 1, attempt: 1, cause: "gh-failed", reason: "no network" },
};

it("is one that names its commit, with a failed delivery after it", () => {
  const pass = ran("1".repeat(40));
  expect(passedBefore([pass, failed], at)).toBe(pass);
  expect(passedBefore([pass], at)).toBeUndefined();
});

it("is never one that ran beside uncommitted changes, which names no commit", () => {
  expect(passedBefore([ran(), failed], at)).toBeUndefined();
});

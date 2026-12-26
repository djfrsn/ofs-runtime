// @module-tag protection
/**
 * The last look before the push is bound to the publication (docs/delivery.md, decision 413):
 * it is taken on the base the delivery asks for, which the update after the push gives the pull
 * request, and nothing of the pull request changes before it. A look that holds the push back
 * stops the delivery there.
 */
import { describe, expect, it } from "vitest";
import type { NewEvent } from "../../src/exec/events.js";
import { lookBeforePush, type PushLook } from "../../src/deliver/fresh.js";

const COMMIT = "1".repeat(40);

describe("the last look before the push", () => {
  it("looks at the base the delivery asks for, and goes on with its events", async () => {
    const asked: PushLook[] = [];
    const events: NewEvent[] = [];
    const looked = await lookBeforePush({
      beforePush: (l) => {
        asked.push(l);
        return Promise.resolve({ events });
      },
      base: "main",
      commit: COMMIT,
    });
    expect(asked).toEqual([{ base: "main", commit: COMMIT }]);
    expect("events" in looked && looked.events).toBe(events);
  });

  it("stops the delivery when the look holds the push back, and does nothing without a look", async () => {
    const problem = { cause: "target-moved" as const, reason: "moved" };
    const held = await lookBeforePush({
      beforePush: () => Promise.resolve({ events: [], problem }),
      base: "main",
      commit: COMMIT,
    });
    expect(held).toEqual({ problem });
    const skipped = await lookBeforePush({
      beforePush: undefined,
      base: "main",
      commit: COMMIT,
    });
    expect(skipped).toEqual({ events: [] });
  });
});

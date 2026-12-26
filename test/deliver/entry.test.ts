// @module-tag protection
/**
 * Where a task may be started when the factory delivers (decision 296, docs/delivery.md): not at a
 * delivering stage, and not at a stage from which a delivering stage is reached without passing
 * a review stage or a gate.
 */
import { describe, expect, it } from "vitest";
import { deliveryEntryRefusal } from "../../src/deliver/entry.js";
import { makeFactory, type StageSpec } from "../exec/helpers.js";

const DELIVERS: StageSpec = {
  worker: "worker",
  to: "end",
  x: { deliver: true },
};

/** implement -> review (a review stage) -> deliver -> end. */
function reviewed() {
  return makeFactory({
    name: "reviewed",
    root: "/tmp/reviewed",
    workers: { boss: { role: "foreman" }, worker: {} },
    blueprint: {
      worker: "boss",
      start: "implement",
      stages: {
        implement: { worker: "worker", to: "review" },
        review: { worker: "worker", to: "deliver", x: { review: true } },
        deliver: DELIVERS,
      },
    },
  });
}

/** implement -> ship (a gate) -> deliver -> end, and a side stage with neither. */
function gated() {
  return makeFactory({
    name: "gated",
    root: "/tmp/gated",
    workers: { boss: { role: "foreman" }, worker: {} },
    blueprint: {
      worker: "boss",
      start: "implement",
      stages: {
        implement: { worker: "worker", to: "ship" },
        ship: {
          worker: "worker",
          to: "deliver",
          gates: { approve: { prompt: "Ship it?", outputs: "yes or no" } },
        },
        deliver: DELIVERS,
        polish: { worker: "worker", to: "deliver" },
      },
    },
  });
}

describe("the entry stage of a factory that delivers", () => {
  it("refuses the delivering stage itself", () => {
    const refusal = deliveryEntryRefusal(reviewed(), "deliver");
    expect(refusal).toContain("stage deliver");
    expect(refusal).toContain("x-ofs.deliver");
  });

  it("allows a stage whose path to the delivery passes a review stage", () => {
    expect(deliveryEntryRefusal(reviewed(), "implement")).toBeUndefined();
    // The review stage itself guards: its review still runs before the delivery.
    expect(deliveryEntryRefusal(reviewed(), "review")).toBeUndefined();
  });

  it("allows a stage whose path to the delivery passes a gate", () => {
    expect(deliveryEntryRefusal(gated(), "implement")).toBeUndefined();
    expect(deliveryEntryRefusal(gated(), "ship")).toBeUndefined();
  });

  it("does not count a gate that opens only when an agent asks for it", () => {
    const factory = makeFactory({
      name: "asks",
      root: "/tmp/asks",
      workers: { boss: { role: "foreman" }, worker: {} },
      blueprint: {
        worker: "boss",
        start: "implement",
        stages: {
          implement: {
            worker: "worker",
            to: "deliver",
            gates: {
              blocked: {
                prompt: "Only when you cannot go on.",
                outputs: "go-on or stop",
                x: { openIf: "requested" },
              },
            },
          },
          deliver: DELIVERS,
        },
      },
    });
    expect(deliveryEntryRefusal(factory, "implement")).toContain(
      "without passing a review stage or a gate",
    );
  });

  it("refuses a stage that reaches the delivery with neither", () => {
    const refusal = deliveryEntryRefusal(gated(), "polish");
    expect(refusal).toContain("stage polish");
    expect(refusal).toContain("deliver");
    expect(refusal).toContain("without passing a review stage or a gate");
  });

  it("says nothing about a factory that delivers nothing, or an unknown stage", () => {
    const plain = makeFactory({
      name: "plain",
      root: "/tmp/plain",
      workers: { boss: { role: "foreman" }, worker: {} },
      blueprint: {
        worker: "boss",
        start: "implement",
        stages: { implement: { worker: "worker", to: "end" } },
      },
    });
    expect(deliveryEntryRefusal(plain, "implement")).toBeUndefined();
    expect(deliveryEntryRefusal(plain, "nosuch")).toBeUndefined();
  });

  it("follows the end of a nested scope to the stages after it", () => {
    const nested = makeFactory({
      name: "nested",
      root: "/tmp/nested",
      workers: { boss: { role: "foreman" }, worker: {} },
      blueprint: {
        worker: "boss",
        start: "work",
        stages: {
          work: {
            worker: "worker",
            to: "deliver",
            scope: {
              start: "inner",
              stages: { inner: { worker: "worker", to: "end" } },
            },
          },
          deliver: DELIVERS,
        },
      },
    });
    // `inner` leaves the scope and the task goes straight on to the delivering stage.
    expect(deliveryEntryRefusal(nested, "inner")).toContain("deliver");
  });

  /**
   * A scope with two entries: `safe` ends the scope, `risky` goes on to a delivering stage inside
   * it. Leaving the scope is not a way back into its other entries, and the holder's gate guards
   * what follows it.
   */
  function twoEntries() {
    return makeFactory({
      name: "two-entries",
      root: "/tmp/two-entries",
      workers: { boss: { role: "foreman" }, worker: {} },
      blueprint: {
        worker: "boss",
        start: "work",
        stages: {
          work: {
            worker: "worker",
            to: "ship",
            gates: { approve: { prompt: "Leave it?", outputs: "yes or no" } },
            scope: {
              start: [
                { to: "safe", when: "Nothing to deliver." },
                { to: "risky", when: "Deliver it." },
              ],
              stages: {
                safe: { worker: "worker", to: "end" },
                risky: { worker: "worker", to: "handover" },
                handover: { ...DELIVERS, to: "end" },
              },
            },
          },
          ship: { worker: "worker", to: "end" },
        },
      },
    });
  }

  it("does not reach another entry of a scope the task has left", () => {
    // `safe` ends the scope, so the task goes on past the holder's gate and never to `risky`.
    expect(deliveryEntryRefusal(twoEntries(), "safe")).toBeUndefined();
    // The other entry does reach the delivery, with nothing in between.
    expect(deliveryEntryRefusal(twoEntries(), "risky")).toContain("handover");
  });

  it("counts a gate of a scope stage for what follows it, not for what is inside it", () => {
    // Entering the scope stage goes to its `start` edges; its gate opens only when the scope has
    // ended, so it guards nothing on the way to a delivering stage inside the scope.
    expect(deliveryEntryRefusal(twoEntries(), "work")).toContain("handover");
  });
});

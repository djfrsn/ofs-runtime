/** The words of the events of a benchmark trial. */
import { expect, test } from "vitest";
import { said } from "./event-said.ts";

test("a setup step of a benchmark trial says in which copy it ran and how it ended", () => {
  const step = { step: "install", copy: "agent", durationMs: 2000 };
  expect(
    said("bench.setup.ran", { ...step, result: "success", exitCode: 0 }),
  ).toContain("Benchmark setup step install (agent copy) ended");
  const failed = said("bench.setup.ran", {
    ...step,
    copy: "exam",
    result: "failed",
    exitCode: 1,
    reason: "no network",
  });
  expect(failed).toContain("Benchmark setup step install (exam copy) failed");
  expect(failed).toContain("no network");
});

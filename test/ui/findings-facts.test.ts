/** The counts of a task's last run of guarantees, as the list of tasks has them (docs/guarantees.md). */
import { describe, expect, it } from "vitest";
import {
  foldFindings,
  type GuaranteeRow,
} from "../../src/ui/server/api/findings-facts.js";

const ran = (...statuses: string[]) => ({
  type: "findings.recorded",
  payload: { findings: statuses.map((status) => ({ status })), errors: [] },
});

const folded = (...events: Parameters<typeof foldFindings>[2][]) => {
  const all = new Map<string, GuaranteeRow>();
  for (const event of events) foldFindings(all, "t-1", event);
  return all.get("t-1")?.guarantees;
};

describe("the counts of the last run", () => {
  it("are of that run alone", () => {
    expect(
      folded(ran("kept", "broken", "broken"), ran("kept", "error", "kept")),
    ).toEqual({ kept: 2, broken: 0, error: 1 });
  });

  it("are none of each where the last answer had no finding, or is not one", () => {
    const none = { kept: 0, broken: 0, error: 0 };
    expect(folded(ran("broken"), ran())).toEqual(none);
    expect(
      folded(ran("broken"), { type: "findings.recorded", payload: null }),
    ).toEqual(none);
  });

  it("are absent for a task no guarantee was run for", () => {
    expect(folded({ type: "stage.started", payload: {} })).toBeUndefined();
  });
});

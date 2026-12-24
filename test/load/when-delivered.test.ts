/**
 * `ofs validate` on an edge that reads what a delivering stage delivered (docs/delivery.md,
 * "Nothing to deliver"): the runtime writes one value there, so a comparison with another one is
 * refused and the diagnostic names the edge. `triage` of the `full` fixture leaves two edges, and
 * `wrapup` is made to deliver.
 */
import { afterEach, describe, expect, it } from "vitest";
import { validateFactory } from "../../src/load/index.js";
import type { JsonObject } from "../../src/model/types.js";
import { Fixture } from "../helpers/fixture.js";
import { F, STAGES } from "./rule-cases/support.js";

const made: Fixture[] = [];
afterEach(() => made.splice(0).forEach((f) => f.cleanup()));

/** The diagnostics with this condition on the first edge of `triage`, which leads to `deliver`. */
async function validate(when: JsonObject) {
  const f = Fixture.copy("full");
  made.push(f);
  // A delivery needs one repository, and the fixture drives two.
  f.set(F, ["repositories", 2, "deferred"], true);
  f.set(F, [...STAGES, "wrapup", "x-ofs"], { deliver: true });
  f.set(F, [...STAGES, "triage", "to", 0, "x-ofs"], { when });
  f.set(F, [...STAGES, "triage", "to", 1, "x-ofs"], {
    when: { output: "risk", equals: "high" },
  });
  return (await validateFactory(f.root)).diagnostics;
}

const READS = { output: "delivered", of: "wrapup" };

describe("the output delivered in x-ofs.when", () => {
  it("is valid compared with nothing, and with anything where no stage delivers", async () => {
    for (const when of [
      { ...READS, equals: "nothing" },
      { ...READS, in: ["nothing"] },
      { output: "delivered", of: "triage", equals: "by-hand" },
    ])
      expect(await validate(when)).toEqual([]);
  });

  it.each([
    { when: { ...READS, equals: "none" }, wrong: '"none"' },
    { when: { ...READS, equals: true }, wrong: "true" },
    { when: { ...READS, in: ["nothing", "all"] }, wrong: '"all"' },
  ])("is refused compared with $wrong, naming the edge", async (c) => {
    const diagnostics = await validate(c.when);
    expect(diagnostics.map((d) => d.code)).toEqual(["x-ofs/when-delivered"]);
    expect(diagnostics[0]?.severity).toBe("error");
    expect(diagnostics[0]?.message).toContain(
      `the edge to "deliver": x-ofs.when compares the output delivered of stage "wrapup" with ${c.wrong};`,
    );
    expect(diagnostics[0]?.pointer).toBe(
      "/blueprint/stages/triage/to/0/x-ofs/when",
    );
  });
});

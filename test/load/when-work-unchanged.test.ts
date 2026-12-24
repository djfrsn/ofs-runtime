/**
 * `ofs validate` on `workUnchanged` in an edge's `x-ofs.when` (docs/execution.md): the diagnostic
 * names the edge and says what is wrong. `triage` of the `full` fixture leaves two edges.
 */
import { afterEach, describe, expect, it } from "vitest";
import { validateFactory } from "../../src/load/index.js";
import type { JsonObject } from "../../src/model/types.js";
import { Fixture } from "../helpers/fixture.js";
import { F, STAGES } from "./rule-cases/support.js";

const EDGES = [...STAGES, "triage", "to"];
const ASKS: JsonObject = { output: "risk", equals: "low" };
const STUCK: JsonObject = { ...ASKS, workUnchanged: true };

const made: Fixture[] = [];
afterEach(() => made.splice(0).forEach((f) => f.cleanup()));

/** The diagnostics of the fixture with these conditions on the edges of `triage`, and its first target. */
async function validate(first: JsonObject, second: JsonObject) {
  const f = Fixture.copy("full");
  made.push(f);
  f.set(F, [...EDGES, 0, "x-ofs"], { when: first });
  f.set(F, [...EDGES, 1, "x-ofs"], { when: second });
  const { diagnostics, effective } = await validateFactory(f.root);
  const triage = effective?.blueprint?.root.stages["triage"];
  return { diagnostics, targets: triage?.to.map((edge) => edge.to) };
}

describe("workUnchanged in x-ofs.when", () => {
  it("is valid before the edge that takes the same value however the work is", async () => {
    expect((await validate(STUCK, ASKS)).diagnostics).toEqual([]);
  });

  const targets = async () => (await validate(STUCK, ASKS)).targets ?? [];

  it.each<{ name: string; when: JsonObject; says: string }>([
    {
      name: "a value that is not true",
      when: { ...ASKS, workUnchanged: false },
      says: "takes true and nothing else, not false",
    },
    {
      name: "beside a gate",
      when: { gate: "signoff", equals: "yes", workUnchanged: true },
      says: "stands beside an output",
    },
    {
      name: "with of",
      when: { ...STUCK, of: "triage" },
      says: "takes no `of`",
    },
  ])("is refused: $name", async ({ when, says }) => {
    const [first] = await targets();
    const { diagnostics } = await validate(when, {
      output: "risk",
      equals: "high",
    });
    const found = diagnostics.filter(
      (d) => d.code === "x-ofs/when-work-unchanged",
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.severity).toBe("error");
    expect(found[0]?.message).toContain(
      `the edge to ${JSON.stringify(first)}: x-ofs.when.workUnchanged ${says}`,
    );
    expect(found[0]?.pointer).toBe(
      "/blueprint/stages/triage/to/0/x-ofs/when/workUnchanged",
    );
  });

  it("is refused behind an edge that takes the same value, where it is never reached", async () => {
    const [, second] = await targets();
    const { diagnostics } = await validate(
      { output: "risk", in: ["low", "none"] },
      STUCK,
    );
    expect(diagnostics.map((d) => d.code)).toEqual([
      "x-ofs/when-work-unchanged",
    ]);
    expect(diagnostics[0]?.message).toContain(
      `the edge to ${JSON.stringify(second)}: x-ofs.when.workUnchanged is never reached`,
    );
  });
});

/**
 * Rule cases: edges decided by the answer a person gave at a gate (`x-ofs.when: { gate }`).
 * See docs/execution.md and docs/validation.md. The `check` stage of the `full` fixture declares
 * the gate `signoff` with the answers `yes` and `no`, and leaves two edges. The answers a gate
 * declares as a rework (`x-ofs.rework`) and the factory's limit on criteria
 * (`x-ofs.request.maxCriteria`, docs/cli.md) are here too.
 */
import type { JsonObject } from "../../../src/model/types.js";
import type { Fixture } from "../../helpers/fixture.js";
import { F, CHECK, STAGES, type Case } from "./support.js";

/** The `x-ofs` of a leaf stage of the root scope, for the stage that proposes criteria. */
const PROPOSE = [...STAGES, "wrapup", "x-ofs"];

/** Covers both answers of `signoff`, so only the condition under test differs. */
const BOTH = { gate: "signoff", in: ["yes", "no"] };

/**
 * A condition on both edges of `check`: the one under test first, and one that covers every
 * answer of the gate second, so neither a mixed list nor an uncovered answer is reported beside
 * what the case is about.
 */
function conditions(f: Fixture, first: JsonObject): void {
  f.set(F, [...CHECK, "to", 0, "x-ofs"], { when: first });
  f.set(F, [...CHECK, "to", 1, "x-ofs"], { when: BOTH });
}

export const EDGE_GATE_CASES: Case[] = [
  {
    name: "gate: x-ofs.rework names an answer the gate does not declare",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "gates", "signoff", "x-ofs", "rework"], ["maybe"]),
    expect: [["gate/rework-unknown-answer", F]],
  },
  {
    name: "gate: x-ofs.rework names one of the gate's answers",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "gates", "signoff", "x-ofs", "rework"], ["no"]),
    expect: [],
  },
  {
    name: "gate: x-ofs.rework on a gate that declares no answers",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "gates", "conditional", "x-ofs"], {
        rework: ["no"],
      }),
    expect: [["gate/rework-unknown-answer", F]],
  },
  {
    name: "gate: x-ofs.cancel names an answer the gate does not declare",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "gates", "signoff", "x-ofs", "cancel"], ["maybe"]),
    expect: [["gate/cancel-answer", F]],
  },
  {
    name: "gate: x-ofs.cancel names an answer x-ofs.rework names too",
    base: "full",
    mutate: (f) => {
      f.set(F, [...CHECK, "gates", "signoff", "x-ofs", "rework"], ["no"]);
      f.set(F, [...CHECK, "gates", "signoff", "x-ofs", "cancel"], ["no"]);
    },
    expect: [["gate/cancel-answer", F]],
  },
  {
    name: "gate: an answer in x-ofs.cancel needs no condition on an edge",
    base: "full",
    mutate: (f) => {
      f.set(F, [...CHECK, "gates", "signoff", "x-ofs", "cancel"], ["no"]);
      const yes = { when: { gate: "signoff", equals: "yes" } };
      f.set(F, [...CHECK, "to", 0, "x-ofs"], yes);
      f.set(F, [...CHECK, "to", 1, "x-ofs"], yes);
    },
    expect: [],
  },
  {
    name: "gate: requested is the only word x-ofs.openIf takes",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "gates", "auto", "x-ofs", "openIf"], "never"),
    expect: [["schema/pattern", F]],
  },
  {
    name: "request: maxCriteria is a count from 1 to 50",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "request"], { maxCriteria: 0 }),
    expect: [["schema/minimum", F]],
  },
  {
    name: "request: maxCriteria within the range is valid",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "request"], { maxCriteria: 8 }),
    expect: [],
  },
  {
    name: "request: criteria proposed with a stage that proposes them is valid",
    base: "full",
    mutate: (f) => {
      f.set(F, ["x-ofs", "request"], { criteria: "proposed" });
      f.set(F, [...PROPOSE, "proposeCriteria"], { approval: "none" });
    },
    expect: [],
  },
  {
    name: "request: criteria proposed and no stage proposes them",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "request"], { criteria: "proposed" }),
    expect: [["x-ofs/invalid-propose-criteria", F]],
  },
  {
    name: "proposeCriteria: in a factory that does not have criteria proposed",
    base: "full",
    mutate: (f) =>
      f.set(F, [...PROPOSE, "proposeCriteria"], { approval: "none" }),
    expect: [["x-ofs/invalid-propose-criteria", F]],
  },
  {
    name: "proposeCriteria: a gate the stage does not declare",
    base: "full",
    mutate: (f) => {
      f.set(F, ["x-ofs", "request"], { criteria: "proposed" });
      f.set(F, [...PROPOSE, "proposeCriteria"], { gate: "approve" });
    },
    expect: [["x-ofs/invalid-propose-criteria", F]],
  },
  {
    name: "proposeCriteria: neither a gate nor approval none",
    base: "full",
    mutate: (f) => {
      f.set(F, ["x-ofs", "request"], { criteria: "proposed" });
      f.set(F, [...PROPOSE, "proposeCriteria"], {});
    },
    expect: [
      ["schema/one-of", F],
      ["x-ofs/invalid-propose-criteria", F],
    ],
  },
  {
    name: "gate: conditions on a gate's answer on every edge of a list are valid",
    base: "full",
    mutate: (f) => conditions(f, { gate: "signoff", equals: "yes" }),
    expect: [],
  },
  {
    name: "gate: a gate the stage does not declare",
    base: "full",
    mutate: (f) => conditions(f, { gate: "nosuch", equals: "yes" }),
    expect: [["x-ofs/when-unknown-gate", F]],
  },
  {
    name: "gate: of names another stage, whose gate it is not",
    base: "full",
    mutate: (f) =>
      conditions(f, { gate: "signoff", of: "code", equals: "yes" }),
    expect: [["x-ofs/when-unknown-gate", F]],
  },
  {
    name: "gate: a value that is not one of the gate's answers",
    base: "full",
    mutate: (f) => conditions(f, { gate: "signoff", equals: "maybe" }),
    expect: [["x-ofs/when-unknown-answer", F]],
  },
  {
    name: "gate: an in list with a value that is not one of the gate's answers",
    base: "full",
    mutate: (f) => conditions(f, { gate: "signoff", in: ["yes", "later"] }),
    expect: [["x-ofs/when-unknown-answer", F]],
  },
  {
    name: "gate: both a gate and an output",
    base: "full",
    mutate: (f) =>
      conditions(f, { gate: "signoff", output: "risk", equals: "yes" }),
    expect: [["x-ofs/when-gate-or-output", F]],
  },
  {
    name: "gate: neither a gate nor an output",
    base: "full",
    mutate: (f) => conditions(f, { equals: "yes" }),
    expect: [["x-ofs/when-gate-or-output", F]],
  },
  {
    name: "gate: a declared answer no condition covers, with no edge without a condition",
    base: "full",
    mutate: (f) => {
      f.set(F, [...CHECK, "to", 0, "x-ofs"], {
        when: { gate: "signoff", equals: "yes" },
      });
      f.set(F, [...CHECK, "to", 1, "x-ofs"], {
        when: { gate: "signoff", in: ["yes"] },
      });
    },
    expect: [["x-ofs/when-answers-uncovered", F]],
    warningsOnly: true,
  },
  {
    // The edge without a condition is the one taken when the gate did not open at all.
    name: "gate: an answer no condition covers is no warning when the last edge carries none",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "to", 0, "x-ofs"], {
        when: { gate: "signoff", equals: "yes" },
      }),
    expect: [],
  },
];

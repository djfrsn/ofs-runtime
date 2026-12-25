/**
 * Rule cases: the gate a stage opens when it reaches its visit limit
 * (`x-ofs.atVisitLimit`) and the gate name the runtime keeps for it. See docs/execution.md and
 * docs/validation.md. `code` and `check` are the two stages of the `deliver` scope of the `full`
 * fixture, and `wrapup` is a stage of the root scope.
 */
import { CHECK, CODE, F, type Case } from "./support.js";

const AT_LIMIT = [...CODE, "x-ofs", "atVisitLimit"];

export const VISIT_LIMIT_CASES: Case[] = [
  {
    name: "atVisitLimit: a gate with a forward edge of the same scope",
    base: "full",
    mutate: (f) => f.set(F, AT_LIMIT, { gate: true, accept: "check" }),
    expect: [],
  },
  {
    name: "atVisitLimit: a gate whose forward edge is end",
    base: "full",
    mutate: (f) => f.set(F, AT_LIMIT, { gate: true, accept: "end" }),
    expect: [],
  },
  {
    name: "atVisitLimit: an accept target alone opens the gate",
    base: "full",
    mutate: (f) => f.set(F, AT_LIMIT, { accept: "check" }),
    expect: [],
  },
  {
    name: "atVisitLimit: an accept target alone is held to the same rules",
    base: "full",
    mutate: (f) => f.set(F, AT_LIMIT, { accept: "wrapup" }),
    expect: [["x-ofs/at-visit-limit-accept-unknown", F]],
  },
  {
    name: "atVisitLimit: neither a gate nor an accept target",
    base: "full",
    mutate: (f) => f.set(F, AT_LIMIT, {}),
    expect: [["schema/min-properties", F]],
  },
  {
    name: "atVisitLimit: the default, written out",
    base: "full",
    mutate: (f) => f.set(F, AT_LIMIT, { gate: false }),
    expect: [],
  },
  {
    name: "atVisitLimit: a gate without an accept target",
    base: "full",
    mutate: (f) => f.set(F, AT_LIMIT, { gate: true }),
    expect: [["x-ofs/at-visit-limit-gate-accept", F]],
  },
  {
    name: "atVisitLimit: an accept target beside gate: false",
    base: "full",
    mutate: (f) => f.set(F, AT_LIMIT, { gate: false, accept: "check" }),
    expect: [["x-ofs/at-visit-limit-gate-accept", F]],
  },
  {
    name: "atVisitLimit: an accept target outside the stage's scope",
    base: "full",
    mutate: (f) => f.set(F, AT_LIMIT, { gate: true, accept: "wrapup" }),
    expect: [["x-ofs/at-visit-limit-accept-unknown", F]],
  },
  {
    name: "atVisitLimit: an accept target that is the limited stage itself",
    base: "full",
    mutate: (f) => f.set(F, AT_LIMIT, { gate: true, accept: "code" }),
    expect: [["x-ofs/at-visit-limit-accept-self", F]],
  },
  {
    name: "atVisitLimit: an unknown key",
    base: "full",
    mutate: (f) =>
      f.set(F, AT_LIMIT, { gate: true, accept: "check", otherwise: "fail" }),
    expect: [["schema/unknown-property", F]],
  },
  {
    name: "atVisitLimit: a gate that is not a boolean",
    base: "full",
    mutate: (f) => f.set(F, AT_LIMIT, { gate: "yes", accept: "check" }),
    expect: [["schema/type", F]],
  },
  {
    name: "maxTargetRounds: a bound of the rounds the target causes",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "maxTargetRounds"], 1),
    expect: [],
  },
  {
    name: "maxTargetRounds: below 1",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "maxTargetRounds"], 0),
    expect: [["schema/minimum", F]],
  },
  {
    name: "targetMoved: an edge the target's new commits send the task back along",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "to", 0, "x-ofs"], { targetMoved: true }),
    expect: [],
  },
  {
    name: "targetMoved: anything but true",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "to", 0, "x-ofs"], { targetMoved: false }),
    expect: [["schema/const", F]],
  },
  {
    // `visit-limit` is the gate the runtime opens at a stage's visit limit, and nothing else.
    name: "gates: a gate named visit-limit",
    base: "full",
    mutate: (f) => {
      f.set(F, [...CHECK, "gates", "visit-limit"], {
        prompt: "Sign off on the change?",
        outputs: "'yes' or 'no'.",
      });
      f.del(F, [...CHECK, "gates", "signoff"]);
    },
    expect: [["x-ofs/gate-name-reserved", F]],
  },
];

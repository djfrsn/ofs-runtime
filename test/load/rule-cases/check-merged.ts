/**
 * Rule cases: the stage that checks a merged change (`x-ofs.checkMerged`) and the poll that has
 * merged changes checked (`x-ofs.poll.landed`), docs/review.md.
 */
import type { Json, JsonObject } from "../../../src/model/types.js";
import type { Fixture } from "../../helpers/fixture.js";
import { F, NIGHTLY, STAGES, type Case } from "./support.js";

const stage: JsonObject = {
  worker: "implementer",
  prompt: "Use the merged change as its user would.",
  outputs: "What was found.",
  "x-ofs": { checkMerged: true, turn: { stallSeconds: 300, maxSeconds: 600 } },
  to: "end",
};

/** The stage in the `full` factory. */
const withStage = (f: Fixture) => f.set(F, [...STAGES, "qa"], stage);
/** The stage, changed at one place. */
const changed = (path: (string | number)[], value: Json) => (f: Fixture) =>
  withStage(f).set(F, [...STAGES, "qa", ...path], value);
const poll = (f: Fixture, value: JsonObject) =>
  f.set(NIGHTLY, ["x-ofs"], { loop: "qa", poll: value });

const INVALID: Case["expect"] = [["x-ofs/invalid-check-merged", F]];

export const CHECK_MERGED_CASES: Case[] = [
  {
    name: "checkMerged: a stage no edge leads to, and an automation for it, are valid",
    base: "full",
    mutate: (f) =>
      poll(withStage(f), { landed: { oneIn: 5, days: 7 }, maxOpen: 1 }),
    expect: [],
  },
  {
    name: "checkMerged: on two stages",
    base: "full",
    mutate: (f) => withStage(f).set(F, [...STAGES, "again"], stage),
    expect: INVALID,
  },
  {
    name: "checkMerged: beside a setting that has the stage do something else",
    base: "full",
    mutate: changed(["x-ofs", "readOnly"], true),
    expect: INVALID,
  },
  {
    name: "checkMerged: with a gate, where a check would wait for somebody",
    base: "full",
    mutate: changed(["gates"], {
      look: { prompt: "Read it.", outputs: "An answer." },
    }),
    expect: INVALID,
  },
  {
    name: "checkMerged: an edge to a stage that works",
    base: "full",
    mutate: changed(["to"], "wrapup"),
    expect: INVALID,
  },
  {
    name: "checkMerged: the start of the factory leads to it",
    base: "full",
    mutate: (f) => withStage(f).set(F, ["blueprint", "start"], { to: "qa" }),
    expect: INVALID,
  },
  {
    name: "a poll of landed changes in a factory where no stage checks them",
    base: "full",
    mutate: (f) => poll(f, { landed: {} }),
    expect: [["automations/landed-without-stage", NIGHTLY]],
  },
  {
    name: "a poll of landed changes beside a command",
    base: "full",
    mutate: (f) => poll(withStage(f), { run: "./list.sh", landed: {} }),
    expect: [["automations/poll-run-and-watch", NIGHTLY]],
  },
  {
    name: "a poll of landed changes with a claim",
    base: "full",
    mutate: (f) => poll(withStage(f), { claim: "./claim.sh", landed: {} }),
    expect: [["automations/watch-with-claim", NIGHTLY]],
  },
  {
    name: "a poll of one in none of the landed changes",
    base: "full",
    mutate: (f) => poll(withStage(f), { landed: { oneIn: 0 } }),
    expect: [["schema/minimum", NIGHTLY]],
  },
];

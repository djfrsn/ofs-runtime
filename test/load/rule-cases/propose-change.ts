/** Rule cases: the stage that proposes a change (`x-ofs.proposeChange`, docs/improve.md). */
import type { Json, JsonObject } from "../../../src/model/types.js";
import type { Fixture } from "../../helpers/fixture.js";
import { F, STAGES, type Case } from "./support.js";

const stage = (name = "propose"): JsonObject => ({
  worker: "implementer",
  prompt: "Find the cause the problems share.",
  outputs: "What was found, and one request.",
  "x-ofs": { proposeChange: { gate: "proposal" } },
  gates: {
    proposal: {
      prompt: "Read the proposal.",
      outputs: "An answer.",
      "x-ofs": { answers: ["approve", "send-back", "reject"] },
    },
  },
  to: [
    {
      stage: name,
      when: "The proposal was sent back.",
      "x-ofs": { when: { gate: "proposal", equals: "send-back" } },
    },
    { stage: "end", when: "The proposal was answered." },
  ],
});

/** The stage in the `full` factory, changed at one place. */
const withStage = (f: Fixture, path: (string | number)[], value: Json) =>
  f
    .set(F, [...STAGES, "propose"], stage())
    .set(F, [...STAGES, "propose", ...path], value);

const INVALID: Case["expect"] = [["x-ofs/invalid-propose-change", F]];

export const PROPOSE_CHANGE_CASES: Case[] = [
  {
    name: "proposeChange: a stage no edge leads to is valid",
    base: "full",
    mutate: (f) => f.set(F, [...STAGES, "propose"], stage()),
    expect: [],
  },
  {
    name: "proposeChange: on two stages",
    base: "full",
    mutate: (f) =>
      f
        .set(F, [...STAGES, "propose"], stage())
        .set(F, [...STAGES, "again"], stage("again")),
    expect: INVALID,
  },
  {
    name: "proposeChange: a gate with other answers",
    base: "full",
    mutate: (f) =>
      withStage(
        f,
        ["gates", "proposal", "x-ofs", "answers"],
        ["approve", "send-back", "later"],
      ),
    expect: INVALID,
  },
  {
    name: "proposeChange: a gate the stage does not declare",
    base: "full",
    mutate: (f) =>
      withStage(f, ["x-ofs", "proposeChange"], { gate: "missing" }),
    expect: INVALID,
  },
  {
    name: "proposeChange: each visit in a session of its own",
    base: "full",
    mutate: (f) => withStage(f, ["x-ofs", "session"], "fresh"),
    expect: INVALID,
  },
  {
    name: "proposeChange: a rejection that leads to a stage that works",
    base: "full",
    mutate: (f) => withStage(f, ["to", 1, "stage"], "wrapup"),
    expect: INVALID,
  },
  {
    name: "proposeChange: the start of the factory leads to it",
    base: "full",
    mutate: (f) =>
      f
        .set(F, [...STAGES, "propose"], stage())
        .set(F, ["blueprint", "start"], { to: "propose" }),
    expect: INVALID,
  },
];

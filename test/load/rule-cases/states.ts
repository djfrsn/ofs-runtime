/**
 * Rule cases: the states a factory names (`x-ofs.states`). See docs/execution.md, "States of a
 * task", and docs/validation.md. `check` is a stage inside the `deliver` scope of the `full`
 * fixture, `wrapup` one after it.
 */
import { F, type Case } from "./support.js";

const STATES = ["x-ofs", "states"];

/** `check` has two ways out: back to `code`, and the end of its scope. */
const CHECKED = { stage: "check", to: ["end"] };

export const STATE_CASES: Case[] = [
  {
    name: "states: stages at any depth, and marks",
    base: "full",
    mutate: (f) =>
      f.set(F, STATES, [
        { name: "Tested", stages: [CHECKED] },
        {
          name: "Done",
          stages: ["wrapup"],
          marks: ["ci"],
          personMarks: ["tried"],
        },
      ]),
    expect: [],
  },
  {
    name: "states: a stage the blueprint does not have",
    base: "full",
    mutate: (f) => f.set(F, STATES, [{ name: "Tested", stages: ["chekc"] }]),
    expect: [["x-ofs/state-unknown-stage", F]],
  },
  {
    name: "states: a stage with several ways out that does not say which count",
    base: "full",
    mutate: (f) => f.set(F, STATES, [{ name: "Tested", stages: ["check"] }]),
    expect: [["x-ofs/state-ways", F]],
  },
  {
    name: "states: a way out that the stage does not have",
    base: "full",
    mutate: (f) =>
      f.set(F, STATES, [
        { name: "Done", stages: [{ stage: "wrapup", to: ["hotfix"] }] },
      ]),
    expect: [["x-ofs/state-ways", F]],
  },
  {
    name: "states: one stage in two states",
    base: "full",
    mutate: (f) =>
      f.set(F, STATES, [
        { name: "Tested", stages: [CHECKED] },
        { name: "Done", stages: ["wrapup", CHECKED] },
      ]),
    expect: [["x-ofs/state-part-twice", F]],
  },
  {
    name: "states: a mark that anybody and only a person may give",
    base: "full",
    mutate: (f) =>
      f.set(F, STATES, [{ name: "Done", marks: ["ok"], personMarks: ["ok"] }]),
    expect: [["x-ofs/state-part-twice", F]],
  },
  {
    name: "states: a state without a part",
    base: "full",
    mutate: (f) => f.set(F, STATES, [{ name: "Tested", stages: [] }]),
    expect: [["x-ofs/state-empty", F]],
  },
  {
    name: "states: two of one name",
    base: "full",
    mutate: (f) =>
      f.set(F, STATES, [
        { name: "Tested", stages: [CHECKED] },
        { name: "Tested", stages: ["wrapup"] },
      ]),
    expect: [["x-ofs/state-name", F]],
  },
];

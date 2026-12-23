/**
 * Rule cases: running to a checkpoint (`x-ofs.checkpoints` of the blueprint and a gate's
 * `x-ofs.preApprovable`). See docs/execution.md and docs/validation.md. `check` is a stage of the
 * `deliver` scope of the `full` fixture and its gate `signoff` takes the answers yes and no.
 */
import { CHECK, F, type Case } from "./support.js";

const CHECKPOINTS = ["blueprint", "x-ofs", "checkpoints"];
const SIGNOFF = [...CHECK, "gates", "signoff", "x-ofs"];

export const CHECKPOINT_CASES: Case[] = [
  {
    name: "checkpoints: stages at any depth, and a pre-approvable gate",
    base: "full",
    mutate: (f) =>
      f
        .set(F, CHECKPOINTS, [
          { name: "checked", stage: "check" },
          { name: "done", stage: "wrapup" },
        ])
        .set(F, [...SIGNOFF, "preApprovable"], "yes"),
    expect: [],
  },
  {
    name: "checkpoints: a stage the blueprint does not have",
    base: "full",
    mutate: (f) => f.set(F, CHECKPOINTS, [{ name: "checked", stage: "chekc" }]),
    expect: [["x-ofs/checkpoint-unknown-stage", F]],
  },
  {
    name: "checkpoints: two of one name",
    base: "full",
    mutate: (f) =>
      f.set(F, CHECKPOINTS, [
        { name: "checked", stage: "check" },
        { name: "checked", stage: "wrapup" },
      ]),
    expect: [["x-ofs/checkpoint-name", F]],
  },
  {
    name: "checkpoints: the name of a target every factory has",
    base: "full",
    mutate: (f) =>
      f.set(F, CHECKPOINTS, [{ name: "pull-request", stage: "check" }]),
    expect: [["x-ofs/checkpoint-name", F]],
  },
  {
    name: "checkpoints: an entry without a stage",
    base: "full",
    mutate: (f) => f.set(F, CHECKPOINTS, [{ name: "checked" }]),
    expect: [["schema/required", F]],
  },
  {
    name: "preApprovable: an answer the gate does not take",
    base: "full",
    mutate: (f) => f.set(F, [...SIGNOFF, "preApprovable"], "approve"),
    expect: [["gate/pre-approvable-answer", F]],
  },
  {
    name: "preApprovable: an answer that sends the task back to work",
    base: "full",
    mutate: (f) =>
      f
        .set(F, [...SIGNOFF, "rework"], ["no"])
        .set(F, [...SIGNOFF, "preApprovable"], "no"),
    expect: [["gate/pre-approvable-answer", F]],
  },
  {
    name: "preApprovable: the gate that approves a proof plan",
    base: "full",
    mutate: (f) =>
      f
        .set(F, [...CHECK, "x-ofs"], { proofPlan: { gate: "signoff" } })
        .set(F, [...SIGNOFF, "preApprovable"], "yes"),
    expect: [["gate/pre-approvable-not-allowed", F]],
  },
  {
    // `run-to` is the gate the runtime opens where a task stops, and nothing else.
    name: "gates: a gate named run-to",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "gates", "run-to"], {
        prompt: "Go on?",
        outputs: "'yes' or 'no'.",
      }),
    expect: [["x-ofs/gate-name-reserved", F]],
  },
];

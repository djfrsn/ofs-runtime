/** Rule cases: the policy of a gate (`x-ofs.autonomy`, docs/autonomy.md). */
import type { JsonObject } from "../../../src/model/types.js";
import type { Fixture } from "../../helpers/fixture.js";
import { F, CHECK, STAGES, type Case } from "./support.js";

const POLICY = "scorers/no-person-needed/scorer.md";

/** Gives gate `signoff` a policy, and the factory the scorer that holds it. */
function policy(
  f: Fixture,
  settings: JsonObject = {},
  scorer = "labels:\n  - { value: no-person, score: 1 }\n  - { value: person, score: 0 }\nmodel: cheap-judge\n",
): void {
  f.write(
    POLICY,
    `---\nname: No person needed\nscopeMode: task\npassingScore: 1\nsamplingRate: 0\n${scorer}---\nSend changes to money to a person.\n`,
  );
  f.set(F, [...CHECK, "gates", "signoff", "x-ofs", "rework"], ["no"]);
  f.set(F, [...CHECK, "gates", "signoff", "x-ofs", "autonomy"], {
    judge: "no-person-needed",
    ...settings,
  });
}

export const AUTONOMY_CASES: Case[] = [
  {
    name: "autonomy: every setting of a policy is valid",
    base: "full",
    mutate: (f) =>
      policy(f, {
        require: [
          "checks-passed-first-run",
          "criteria-proven",
          "review-approved",
          "no-rework",
        ],
        never: [
          { paths: ["migrations/**"], testFilesChanged: false },
          { dependencyChange: true },
          { minDiffLines: 800 },
        ],
        votes: 3,
      }),
    expect: [],
  },
  {
    name: "autonomy: the removed mode is accepted and reported",
    base: "full",
    mutate: (f) => policy(f, { mode: "shadow" }),
    expect: [["x-ofs/removed-setting", F]],
  },
  {
    name: "autonomy: mode enforce does not exist yet",
    base: "full",
    mutate: (f) => policy(f, { mode: "enforce" }),
    expect: [
      ["schema/enum", F],
      ["x-ofs/removed-setting", F],
    ],
  },
  {
    name: "autonomy: a never rule with no condition",
    base: "full",
    mutate: (f) => policy(f, { never: [{}] }),
    expect: [["schema/min-properties", F]],
  },
  {
    name: "autonomy: the judge is not a scorer of the factory",
    base: "full",
    mutate: (f) => policy(f, { judge: "nobody" }),
    expect: [["x-ofs/invalid-autonomy", F]],
  },
  {
    name: "autonomy: the judge has other labels",
    base: "full",
    mutate: (f) => policy(f, { judge: "task-outcome" }),
    expect: [["x-ofs/invalid-autonomy", F]],
  },
  {
    name: "autonomy: the gate does not say which answers ask for changes",
    base: "full",
    mutate: (f) => {
      policy(f);
      f.set(F, [...CHECK, "gates", "signoff", "x-ofs"], {
        answers: ["yes", "no"],
        autonomy: { judge: "no-person-needed" },
      });
    },
    expect: [["x-ofs/invalid-autonomy", F]],
  },
  {
    name: "autonomy: a gate that approves proposed criteria has no change to judge",
    base: "full",
    mutate: (f) => {
      policy(f);
      f.set(F, ["x-ofs", "request"], { criteria: "proposed" });
      f.set(F, [...STAGES, "wrapup", "gates"], {
        criteria: {
          prompt: "Approve the criteria?",
          outputs: "approve",
          "x-ofs": {
            answers: ["approve"],
            autonomy: { judge: "no-person-needed" },
          },
        },
      });
      f.set(F, [...STAGES, "wrapup", "x-ofs", "proposeCriteria"], {
        gate: "criteria",
      });
    },
    expect: [["x-ofs/invalid-autonomy", F]],
  },
];

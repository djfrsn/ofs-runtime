/** The made-up factory's map, as the page of a task reads it. */
import type { MapData } from "./reads.ts";

/** What each made-up stage is for, as its factory's file would say. */
const ABOUT = new Map(
  Object.entries({
    plan: "Reads the request and writes the plan",
    implement: "Changes the code as the plan says",
    "unit-tests": "Runs the tests of what changed",
    review: "Reads the change against the plan",
    deliver: "Opens the pull request",
  }),
);

const stage = (
  name: string,
  gates: string[] = [],
  kind: "leaf" | "scope" = "leaf",
) => ({
  name,
  description: ABOUT.get(name),
  worker: `${name}-worker`,
  model: "sonnet",
  kind,
  maxVisits: 3,
  maxAttempts: 2,
  gates: gates.map((gate) => ({ name: gate })),
});

/** Of the map, what the page reads: a blueprint with one scope inside it. */
export const MAP = {
  blueprint: {
    scopes: [
      {
        name: "root",
        stages: ["plan", "build", "review", "deliver"],
        start: [{ to: "plan" }],
      },
      { name: "build", stages: ["implement", "unit-tests"] },
    ],
    stages: [
      stage("plan", ["approve-plan"]),
      stage("build", [], "scope"),
      stage("implement"),
      stage("unit-tests"),
      stage("review", ["ship"]),
      stage("deliver"),
    ],
  },
} satisfies MapData;

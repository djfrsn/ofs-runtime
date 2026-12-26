/**
 * The made-up answer of `GET /api/factory/<id>/checkpoints` for the design's blueprint (`NESTED` in
 * `layout/blueprints.ts`). Every name is made up.
 */
import type { BlueprintCheckpointsResponse } from "../../../../src/ui/server/api/checkpoint-types.ts";

/** One after a gate, one at a stage, two at one stage, and one where the scope ends. */
export const BLUEPRINT_CHECKPOINTS: BlueprintCheckpointsResponse = {
  checkpoints: [
    {
      name: "scoped",
      after: "triage",
      gate: "scoping",
      before: "spec",
      tasks: 2,
    },
    { name: "spec-done", after: "spec", before: "implement", tasks: 0 },
    {
      name: "ready-for-review",
      after: "security-check",
      before: "review",
      tasks: 5,
    },
    {
      name: "checked",
      after: "security-check",
      before: "review",
      tasks: 1,
    },
    { name: "change-made", after: "work", tasks: 0 },
  ],
  gates: [{ gate: "scoping", stage: "triage", answer: "approve" }],
  source: {
    file: "factory.yaml",
    text: [
      "checkpoints:",
      "  - name: scoped",
      "    stage: triage",
      "  - name: spec-done",
      "    stage: spec",
      "  - name: ready-for-review",
      "    stage: security-check",
      "  - name: checked",
      "    stage: security-check",
      "  - name: change-made",
      "    stage: work",
    ].join("\n"),
  },
};

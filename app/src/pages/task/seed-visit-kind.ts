/** What a made-up visit of any kind is written with, and what an agent's work in one has. */
import type { StageVisitView } from "../../../../src/ui/server/api-types.ts";
import type { CourseVisitView } from "../../../../src/ui/server/api/course-types.ts";
import type { TaskVisitResponse } from "../../../../src/ui/server/api/visit-types.ts";
import { madeUpCost } from "../../data/made-up.ts";
import { asked, type Made, ref } from "./seed-visit-events.ts";
import { at } from "./seed-visit-time.ts";

/** One visit: when it was, what its events are, and what each read of the server adds to that. */
export interface Kind {
  readonly stage: string;
  readonly from: number;
  readonly to: number;
  readonly events: readonly Made[];
  readonly depth?: Partial<TaskVisitResponse>;
  readonly visit?: Partial<StageVisitView>;
  readonly course?: Partial<CourseVisitView>;
}

export const TOOK = 90;

/** The events of an agent's one turn. */
export const turn = (id: string, prompt: string, reply: string): Made[] => [
  ["turn.started", 2, { kind: "stage", attempt: 1 }],
  asked(20, "read"),
  asked(40, "execute", "git diff --stat"),
  [
    "turn.completed",
    TOOK,
    {
      kind: "stage",
      attempt: 1,
      toolCalls: 2,
      usage: { inputTokens: 58_000, outputTokens: 3_900, costUsd: 0.12 },
      durationMs: (TOOK - 2) * 1000,
      prompt: ref(2_048, prompt),
      reply: ref(1_024, reply),
    },
    id,
  ],
];

/** What an agent's visit has in the task's own answer, and in depth. */
export const agent = (
  from: number,
  id: string,
  summary: string,
  model: Pick<StageVisitView, "adapter" | "model">,
) => ({
  visit: {
    ...model,
    worker: "lifecycle-worker",
    turns: 1,
    cost: madeUpCost(0.12, { inputTokens: 58_000, outputTokens: 3_900 }),
    attempts: [
      {
        attempt: 1,
        startedAt: at(from),
        endedAt: at(from + TOOK),
        outcome: "accepted" as const,
        summary,
      },
    ],
  },
  depth: {
    allowed: 2,
    turns: [
      {
        kind: "stage" as const,
        attempt: 1,
        startedAt: at(from + 2),
        endedAt: at(from + TOOK),
        toolCalls: 2,
        inputTokens: 58_000,
        outputTokens: 3_900,
        usd: 0.12,
        durationMs: (TOOK - 2) * 1000,
        event: id,
      },
    ],
  },
});

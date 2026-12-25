/** A made-up task in its fourth round, with a request and a stage longer than a window. */
import { minutesAgo } from "../../data/made-up.ts";
import type { PageState } from "../bench.ts";
import type { Acted } from "../../../../src/app/act.ts";
import { SENT, writing } from "./seed-messages.ts";
import { made, task, visit } from "./seed.ts";

const WORDS = [
  "The old index stays until the new one is whole.",
  "The swap is one step: a search between the two finds the old one.",
  "A build that is stopped halfway leaves nothing behind.",
  "The job has a clock of its own, which a test can set.",
];

/** Notes a person left while the stage ran, the last of them that many minutes ago. */
const notes = (count: number, last: number) =>
  Array.from({ length: count }, (_, at) => ({
    kind: "note" as const,
    at: minutesAgo(last + (count - 1 - at) / 4),
    by: "human" as const,
    actor: { kind: "person" as const, name: "sam", via: "cli" as const },
    text: WORDS[at % WORDS.length] ?? "",
  }));

const REQUEST = `Build the search index at night instead of on every save, and keep the old index until the new one is whole.

Rules for this work:

${WORDS.map((words) => `- ${words}`).join("\n")}

The job is \`src/search/night.ts\`. ${WORDS.join(" ").repeat(6)}`;

const EARLY = notes(12, 2);

const ROUNDS = task("t-window1", {
  title: "Build the search index at night",
  request: REQUEST,
  stage: "implement",
  position: { scopes: [], phase: "stage", stage: "implement" },
  visits: { plan: 1, implement: 4, review: 3 },
  stageVisits: [
    visit("plan", 61, 55),
    visit("implement", 54, 46),
    visit("review", 46, 42),
    visit("implement", 42, 34, { visit: 2 }),
    visit("review", 34, 30, { visit: 2 }),
    visit("implement", 30, 20, { visit: 3 }),
    visit("review", 20, 12, { visit: 3 }),
    visit("implement", 12, undefined, { visit: 4, turns: 1 }),
  ],
  steppedIn: EARLY,
});

export const WINDOW_STATES: readonly (readonly [string, PageState])[] = [
  [
    "window-rounds",
    {
      name: "Timeline: the fourth round, and three rows come once a message is sent",
      ...writing(ROUNDS, [], {
        status: 200,
        says: {
          task: {
            id: ROUNDS.id,
            factory: ROUNDS.factory.id,
            status: ROUNDS.status,
          },
          runnerAlive: true,
        } satisfies Acted,
        after: {
          task: ROUNDS.id,
          answers: made(
            { ...ROUNDS, steppedIn: [...EARLY, ...notes(3, 0)] },
            undefined,
            [SENT],
          ).answers,
        },
      }),
    },
  ],
];

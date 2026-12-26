/**
 * Made-up tasks whose time went to work or to waiting, one for each state of the design of Elapsed
 * time, with its lengths. Every name is made up.
 */
import type { TaskElapsedResponse } from "../../../../src/ui/server/api/elapsed-types.ts";
import { madeUpGate, minutesAgo } from "../../data/made-up.ts";
import type { PageState } from "../bench.ts";
import type { MapData } from "./reads.ts";
import { made, task, taskPath, visit } from "./seed.ts";
import { MET_EVIDENCE } from "./seed-evidence.ts";
import type { TaskDetailView } from "./seed-types.ts";

/*
 * The visits of a task in their order. A letter is a kind of time and the number its seconds; `|` is
 * between two attempts, and `!` begins one that failed.
 */
/** Sent back once, landed on a forge. */
const COMPLETED = [
  "setup: s22",
  "implement: ! t4 c2 t8 c1 t34 c1 t4 c1 t1 c1 t57 c1 t2 c2 t6 c3 t98 c1 t3 c1 t58 c1 t14 c5 t4 c1 t83 c4 t3 c84 t5 c1 t27 c1 t9 c36 t4 c4 t12 c25 t7 c77 t3 c3 t10 c47 t21 m55 k504 | ! t2 c42 t67 m171 c73 t5 c46 t10 m189 k644 | t3 c36 t13 c2 t3 c77 t8 c203 m10 c75 t9 m305 c36 m72 c25 t6 c5 t13 m120 k573 s1",
  "early_checks: t5 c6 t7",
  "early_started:",
  "review: s1 t3 c5 t12 c1 t8 c1 t5 c1 t60 c1 t79",
  "early_result: h629",
  "implement: t3 c6 t9 c30 t5 c26 t18 c197 t2 c11 t5 c53 t13 k490 s1",
  "early_checks: t8",
  "early_started: s1",
  "review: t3 c5 t2 c1 t13 c2 t9 c1 t15",
  "early_result: h2 s1 h319",
  "pages_changed: s1",
  "deliver: t3 c3 t13 s9 k86",
  "ship_note: ! t6 | t3 s1",
  "ship: s1 a463",
  "land: h93 m261 h587",
];
/** Sent back five times, and its last approval waited half a day. */
const FAILED = [
  "setup: s8",
  "implement: t10 c1 t10 c1 t379 c2 t1 c6 t6 c5 t4 c15 t31 c1 t25 c5 t13 c4 t3 c3 t10 c4 t2 c10 t230 c3 t94 c4 t20 c1 t4 c2 t39 c2 t3 c1 t20 c4 t40 c22 t42 c93 t16 c1 t11 c20 t35 c10 t6 c3 t13 s1 k70",
  "review: t3 c1 t180 c1 t104",
  "implement: t37 c7 t31 c39 t12 k67",
  "review: t3 c1 t31 c1 t26 c15 t39",
  "deliver: ! t2 c1 t29 | t7 s9 k85",
  "ship: ! t15 | t5 a109",
  "implement: t11 c1 t1 c1 t168 c2 t26 c1 t4 c16 t73 c1 t40 c4 t93 c3 t2 c163 t38 c2 t2 c1 t24 c30 t15 c24 t17 k69",
  "review: t4 c1 t66 c3 t6 c1 t91 c1 t122",
  "implement: t94 c5 t3 c1 t2 c67 t10 k68",
  "review: t139",
  "deliver: ! t4 c1 t2 c1 t25 | t6 s7 k84",
  "ship: t20 a2 m1",
  "implement: t3 c1 t2 c1 t190 c3 t3 c19 t252 c1 t61 c1 t125 c1 t36 c1 t38 c4 t54 c21 t6 c7 t22 c3 t2 c4 t2 c4 t15 c166 t4 c4 t20 c163 t86 c8 t3 c2 t18 c169 t19 c176 t9 c168 t4 c198 t15 k70",
  "review: t273",
  "implement: t106 c9 t5 c192 t10 c5 t12 k70",
  "review: t3 c1 t5 c1 t24 c1 t92 s1",
  "deliver: t3 c1 t17 s8 k85",
  "ship: t10 a35692",
];
/** Little work, and an approval that waited a night. */
const LONG_APPROVAL = [
  "setup: s10",
  "implement: ! t3 c1 t116 c1 t303 c1 t8 c4 t106 c2 t19 c1 t4 c3 t27 c4 t75 c1 t15 c9 t8 c7 t109 c9 t19 k64 | t12 c1 t10 k79",
  "review: t3 c1 t219 c1 t123",
  "deliver: t2 c1 t14 s8 k86",
  "ship: ! t10 | t5 a31671",
];
/** From before the calls of an agent had times. */
const OLDER = [
  "implement: u842 k22",
  "review: u88",
  "implement: u129 k24",
  "review: u71",
  "implement: u160 k23",
  "review: u100",
  "ship: u34 a3427 u5",
];

type Visits = TaskElapsedResponse["visits"];
type Stretch = Visits[number]["attempts"][number]["stretches"][number];

const KINDS = new Map<string, Pick<Stretch, "kind" | "group">>([
  ["k", { kind: "checks", group: "work" }],
  ["c", { kind: "commands", group: "work" }],
  ["t", { kind: "thinking", group: "work" }],
  ["u", { kind: "agent", group: "work" }],
  ["m", { kind: "machine-wait", group: "waiting" }],
  ["h", { kind: "forge-wait", group: "waiting" }],
  ["a", { kind: "approval", group: "waiting" }],
  ["s", { kind: "setup", group: "setup" }],
]);

const MINUTE = 60_000;
const NOW = Date.parse(minutesAgo(0));

const secondsIn = (lines: readonly string[]) =>
  lines
    .flatMap((line) => [...line.matchAll(/\b[a-z](\d+)\b/g)])
    .reduce((sum, [, seconds]) => sum + Number(seconds), 0);

/** The last visits up to the one named, and the seconds its last stretch has so far. */
function upTo(lines: readonly string[], last: number, tail: string): string[] {
  const line = lines[last] ?? "";
  return [
    ...lines.slice(0, last),
    line.replace(/ [a-z]\d+(?: s1)?$/, ` ${tail}`),
  ];
}

interface Read {
  readonly visits: Visits;
  readonly failed: ReadonlySet<string>;
  readonly start: number;
}

/** The answer of the server for those visits, which ended so many minutes ago or go on. */
function readOf(
  lines: readonly string[],
  endedAgo: number,
  live: boolean,
): Read {
  const start = NOW - endedAgo * MINUTE - secondsIn(lines) * 1000;
  let at = start;
  const seen = new Map<string, number>();
  const failed = new Set<string>();
  const visits = lines.map((line, place) => {
    const [name = "", rest = ""] = line.split(":");
    const isStage = name !== "setup";
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    const attempts = rest.split("|").map((text, n) => {
      if (text.includes("!")) failed.add(`${place}/${n + 1}`);
      const begun = at;
      const stretches = [...text.matchAll(/([a-z])(\d+)/g)].flatMap(
        ([, letter = "", seconds]): Stretch[] => {
          const of = KINDS.get(letter);
          const ms = Number(seconds) * 1000;
          const from = new Date(at).toISOString();
          at += ms;
          // What goes on ends now, and says no length.
          const goesOn = live && at >= NOW;
          return of === undefined
            ? []
            : [{ ...of, start: from, ...(!goesOn && { ms }) }];
        },
      );
      const ms = at - begun;
      return { attempt: n + 1, ms, stretches };
    });
    return {
      ...(isStage && { stage: name, visit: count }),
      ms: attempts.reduce((sum, { ms }) => sum + ms, 0),
      attempts,
    };
  });
  return { visits, failed, start };
}

const WORKED = new Set(["implement", "review", "deliver", "ship_note"]);

/** The visits of the task's own answer, at the same times. */
function visitsOf({ visits, failed, start }: Read, live: boolean) {
  let at = start;
  return visits.flatMap(({ stage, visit: n = 1, attempts, ms }, place) => {
    const from = at;
    at += ms;
    if (stage === undefined) return [];
    let begun = from;
    const last = live && place === visits.length - 1;
    const tried = attempts.map((one, index) => {
      const startedAt = new Date(begun).toISOString();
      begun += one.ms;
      const goesOn = last && index === attempts.length - 1;
      const isFailed = failed.has(`${place}/${one.attempt}`);
      return {
        attempt: one.attempt,
        startedAt,
        ...(!goesOn && {
          endedAt: new Date(begun).toISOString(),
          outcome: isFailed ? ("check-failed" as const) : ("accepted" as const),
        }),
        ...(isFailed && {
          check: {
            name: "tests",
            command: "npm test",
            exitCode: 1,
            timedOut: false,
          },
        }),
      };
    });
    const ago = (time: number) => (NOW - time) / MINUTE;
    const { worker, ...own } = visit(
      stage,
      ago(from),
      last ? undefined : ago(at),
      {
        visit: n,
        attempts: tried,
      },
    );
    return [
      WORKED.has(stage) && worker !== undefined ? { ...own, worker } : own,
    ];
  });
}

const STAGES = [
  "implement",
  "early_checks",
  "early_started",
  "review",
  "early_result",
  "pages_changed",
  "deliver",
  "ship_note",
  "ship",
  "land",
];

const MAP = {
  blueprint: {
    scopes: [{ name: "root", stages: STAGES, start: [{ to: "implement" }] }],
    stages: STAGES.map((name) => ({
      name,
      kind: "leaf" as const,
      maxVisits: 6,
      maxAttempts: 3,
      gates: name === "ship" ? [{ name: "ship" }] : [],
    })),
  },
} satisfies MapData;

/** A task with those visits, on its page. */
function timed(
  name: string,
  id: string,
  lines: readonly string[],
  /** Minutes since it ended; without it the task goes on. */
  endedAgo: number | undefined,
  other: Partial<TaskDetailView>,
): PageState {
  const live = endedAgo === undefined;
  const read = readOf(lines, endedAgo ?? 0, live);
  const stageVisits = visitsOf(read, live);
  const stage = stageVisits.at(-1)?.stage ?? "";
  const ms = secondsIn(lines) * 1000;
  const ended = minutesAgo(endedAgo ?? 0);
  const startedAt = new Date(read.start).toISOString();
  const view = task(id, {
    stage,
    position: { scopes: [], phase: "stage", stage },
    createdAt: startedAt,
    durationMs: ms,
    visits: Object.fromEntries(
      stageVisits.map(({ stage: at, visit: n }) => [at, n]),
    ),
    stageVisits,
    ...(!live && { statusSince: ended, finishedAt: ended }),
    ...other,
  });
  const page = made(view, MAP);
  const elapsed: TaskElapsedResponse = {
    now: minutesAgo(0),
    startedAt,
    ms,
    running: live,
    visits: read.visits,
  };
  return {
    name,
    at: page.at,
    answers: new Map<string, object>([
      ...page.answers,
      [`${taskPath(id)}/elapsed`, elapsed],
      [`${taskPath(id)}/evidence`, MET_EVIDENCE],
      // Nothing is ahead of what waits to be landed, and little of what is at work.
      [`${taskPath(id)}/steps-ahead`, { steps: [] }],
    ]),
  };
}

const SHOP = { id: "storefront-00000001", name: "storefront" };

/** Each state of the design's switch. */
export const ELAPSED_STATES: readonly (readonly [string, PageState])[] = [
  [
    "elapsed-waiting",
    timed(
      "Elapsed time: waiting on you",
      "t-time1",
      upTo(COMPLETED, 14, "a459"),
      undefined,
      {
        status: "waiting_gate",
        position: { scopes: [], phase: "gate", stage: "ship" },
        openGates: [
          madeUpGate(SHOP, "time1", {
            id: "g-time1",
            taskId: "t-time1",
            stage: "ship",
            gate: "ship",
            question: "Ship this change?",
            answers: ["approve", "reject"],
            openedAt: minutesAgo(7.65),
          }),
        ],
      },
    ),
  ],
  [
    "elapsed-running",
    timed(
      "Elapsed time: running",
      "t-time2",
      upTo(COMPLETED, 6, "k148"),
      undefined,
      {},
    ),
  ],
  [
    "elapsed-completed",
    timed("Elapsed time: completed", "t-time3", COMPLETED, 12, {
      status: "completed",
    }),
  ],
  [
    "elapsed-failed",
    timed("Elapsed time: failed", "t-time4", FAILED, 3 * 24 * 60, {
      status: "failed",
      failureReason: "the change was rejected at ship",
    }),
  ],
  [
    "elapsed-long-approval",
    timed(
      "Elapsed time: a long approval",
      "t-time5",
      LONG_APPROVAL,
      3 * 24 * 60,
      {
        status: "completed",
      },
    ),
  ],
  [
    "elapsed-older",
    timed("Elapsed time: an older task", "t-time6", OLDER, 8 * 24 * 60, {
      status: "completed",
    }),
  ],
];

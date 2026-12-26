// @module-tag ordinary
/**
 * What the landing sent back (`factory/poll/send-backs.mjs`; docs/improve.md, "What the landing sent
 * back"): what is copied from the logs, that nothing is handed on twice, and the list. A task of the
 * loop from its poll to its end is in `test/runtime/own-factory-send-backs.test.ts`.
 */
import { describe, expect, it } from "vitest";
import {
  type Answer,
  batchOf,
  failedIn,
  type Finding,
  findingsOf,
  itemsOf,
  listOf,
  listText,
  type LogEvent,
  ranBefore,
  roundOf,
  wrongWith,
} from "../../factory/poll/send-backs.mjs";
import { expectOutcomes } from "../quality/outcomes.ts";

const DAY = Date.parse("2026-03-30T00:00:00Z");
const at = (minute: number) => new Date(DAY + minute * 60_000).toISOString();
/** A look long after all that happens here, so nothing waits for more. */
const SINCE = { now: Date.parse(at(5 * 24 * 60)), since: DAY };
const HEAD = "a".repeat(40);
const LANDED = "b".repeat(40);
const RED = "c".repeat(40);

const REASON =
  "the landing check failed twice on main at 0123456789ab with this change, and passes there without it. The end of the output: … [31mexpected[39m 3 to be 4 recheck: run alone, these failed: test/a.test.ts, test/b.test.ts";

const event = (
  minute: number,
  type: string,
  payload: LogEvent["payload"] = {},
  stage?: string,
): LogEvent => ({
  id: `e-${type}-${minute}`,
  type,
  time: at(minute),
  payload,
  ...(stage !== undefined && { stage }),
});
const accepted = (
  minute: number,
  stage: string,
  outputs: LogEvent["payload"],
) => event(minute, "output.accepted", { outputs }, stage);
const turn = (minute: number, commands: string[], costUsd = 1) => [
  event(minute, "turn.started", { kind: "stage" }, "implement"),
  event(
    minute + 1,
    "turn.completed",
    { kind: "stage", toolCalls: commands.length, usage: { costUsd } },
    "implement",
  ),
  ...commands.map((command) =>
    event(
      minute + 1,
      "permission.decided",
      { command, decision: "allowed" },
      "implement",
    ),
  ),
];

/** A change that the landing sent back at minute 20, delivered again at 32 and landed at 40. */
const SENT_BACK = [
  event(0, "task.created"),
  ...turn(1, ["npx vitest run test/first.test.ts"]),
  ...turn(5, [
    "cat a.ts; npx vitest run test/near.test.ts 2>&1 | tail -5",
    "npm --prefix app test -- src/a.test.tsx && npm run checkpoint",
    "npm run checkpoint",
    "grep -rn 'npx vitest run' docs | head",
    "git diff vitest.config.ts",
  ]),
  event(10, "deliver.pushed", { commit: HEAD }, "deliver"),
  accepted(10, "deliver", { title: "x" }),
  accepted(20, "land", { result: "broken", reason: REASON }),
  ...turn(21, ["npx vitest run test/a.test.ts"], 1.25),
  accepted(32, "deliver", { title: "x" }),
  accepted(40, "land", { result: "merged", commit: LANDED }),
  event(41, "task.completed"),
];
const BROKEN = "e-output.accepted-20";

const REPAIRED = [
  event(50, "task.created"),
  accepted(55, "mend", {
    result: "fix",
    reason: "the change stays",
    facts: {
      red: RED,
      failures: [
        { system: "Windows", name: "test/c.test.ts > c", error: "it broke" },
      ],
      landing: { sha: LANDED, title: "Change it", task: "t-change" },
    },
  }),
  ...turn(56, ["npx vitest run test/c.test.ts"]),
  accepted(60, "deliver", {}),
  accepted(80, "mend", { result: "helped", reason: "it helped" }),
  event(80, "task.completed"),
];
const FLAKY = [
  event(90, "task.created"),
  accepted(96, "mend", {
    result: "flaky",
    reason: "flaky: it passed when it was run again",
    flaky: ["test/d.test.ts > d (Linux)"],
  }),
  event(96, "task.completed"),
];

/** A factory whose tasks have these logs; a task is as its log says it is. */
function world(logs: Record<string, LogEvent[]>) {
  const tasks = Object.entries(logs).map(([id, log]) => ({
    id,
    status: /^task\.(completed|failed|cancelled)$/.exec(log.at(-1)?.type ?? "")
      ? "completed"
      : "running",
    updatedAt: log.at(-1)?.time ?? at(0),
    request: "Change it.",
    ticket: `X-${id.slice(2)}`,
    ...(id.startsWith("t-heal") && {
      trigger: { automation: "self-healing", key: id },
    }),
  }));
  return { tasks, readLog: (id: string) => logs[id] ?? [] };
}
const handed = (
  item: { key: string; request: string } | undefined,
  status = "completed",
  id = "t-batch",
) => ({
  id,
  status,
  updatedAt: at(100),
  request: `The automation's text.\n\n${item?.request}`,
  trigger: { automation: "send-backs", key: item?.key ?? "" },
});

describe("what is copied from the logs", () => {
  it("AC1: names the task, what failed, where, and what the implementer ran in its last turn before", () => {
    const { tasks, readLog } = world({ "t-change": SENT_BACK });
    const { item } = batchOf(tasks, readLog, SINCE);
    expect(itemsOf(item?.request ?? "")).toEqual([
      {
        id: BROKEN,
        caught: "landing",
        at: at(20),
        task: "t-change",
        ticket: "X-change",
        commit: HEAD,
        failed: ["test/a.test.ts", "test/b.test.ts"],
        output:
          "… expected 3 to be 4 recheck: run alone, these failed: test/a.test.ts, test/b.test.ts",
        ran: [
          "npx vitest run test/near.test.ts 2>&1",
          "npm --prefix app test -- src/a.test.tsx",
          "npm run checkpoint",
        ],
        round: { until: "delivery", minutes: 12, costUsd: 1.25 },
        stat: `git diff --stat 0123456789ab...${HEAD}`,
      },
    ]);
    expectOutcomes(item?.criteria);
  });

  it("AC2: takes a repair of main when it has ended, with the landing that brought it, and says when it was flaky", () => {
    const open = world({ "t-heal1": REPAIRED.slice(0, -1) });
    expect(batchOf(open.tasks, open.readLog, SINCE).item).toBeUndefined();
    const { tasks, readLog } = world({
      "t-change": SENT_BACK,
      "t-heal1": REPAIRED,
      "t-heal2": FLAKY,
    });
    const items = itemsOf(batchOf(tasks, readLog, SINCE).item?.request ?? "");
    expect(items.map(({ id }) => id)).toEqual([BROKEN, "t-heal1", "t-heal2"]);
    expect(items[1]).toMatchObject({
      caught: "main",
      task: "t-change",
      ticket: "X-change",
      commit: LANDED,
      repair: "t-heal1",
      flaky: false,
      result: "helped",
      failed: ["test/c.test.ts > c (Windows)"],
      output: "it broke | the change stays",
      // Of the change that broke main, not of its repair.
      ran: ["npx vitest run test/a.test.ts"],
      round: { until: "delivery", minutes: 10, costUsd: 1 },
    });
    expect(items[2]).toMatchObject({
      task: null,
      flaky: true,
      failed: ["test/d.test.ts > d (Linux)"],
      ran: "not recorded",
      round: { until: "end", minutes: 6, costUsd: null },
    });
  });

  it("AC1: lists no text that a command wrote, quoted or only named as a command that was run", () => {
    const line = [
      "cat > test/x.test.ts <<'END' && npx vitest run test/x.test.ts",
      'const ran = ["npx vitest run test/no.test.ts"]; // it\'s a file',
      "npm run no",
      "END",
      "python3 - <<EOF",
      "npm test",
      "EOF",
      "node -e 'a;",
      "npx vitest run test/no.test.ts",
      "'",
      'git commit -m "say; npm test" # don\'t; npm run no',
      "grep -rn 'npm run' docs; pgrep -f \"vitest run\"",
      "for i in 1 2; do A=1 B='x y' ofs exec -- npx vitest run test/y.test.ts -t \"a; b\" 2>&1 | tail -3; done",
      'ofs exec --weight 3 -- "npm ci && npm run build"',
      "(timeout 60 node_modules/.bin/vitest run) &",
      "npm --prefix app test",
    ].join("\n");
    const log = turn(1, [line]);
    expect(ranBefore(log, log.length)).toEqual([
      "npx vitest run test/x.test.ts",
      "do A=1 B='x y' ofs exec -- npx vitest run test/y.test.ts -t \"a; b\" 2>&1",
      'ofs exec --weight 3 -- "npm ci && npm run build"',
      "timeout 60 node_modules/.bin/vitest run",
      "npm --prefix app test",
    ]);
  });

  it("says that commands were not recorded, and that none was run", () => {
    const [started, ended] = turn(1, ["npm test"]);
    if (started === undefined || ended === undefined) throw new Error("turn");
    expect(ranBefore([started, ended], 2)).toBe("not recorded");
    const none = { ...ended, payload: { ...ended.payload, toolCalls: 0 } };
    expect(ranBefore([started, none], 2)).toEqual([]);
    expect(ranBefore([], 0)).toBe("not recorded");
  });

  it.each([
    ["recheck: npm run pins failed in .", "npm run pins"],
    ["recheck: npm run lint failed in app", "npm run lint (app)"],
    [
      "recheck: npm run test:coverage in app failed and names no failed test",
      "npm run test:coverage (app)",
    ],
    ["it did not end within 2700 seconds", "the landing check"],
  ])("names the check of: %s", (reason, name) => {
    expect(failedIn(reason)).toEqual([name]);
  });
});

describe("the next batch", () => {
  it("AC4: is none when nothing was sent back, or only before the first day", () => {
    const quiet = world({ "t-quiet": [event(5, "task.completed")] });
    expect(batchOf(quiet.tasks, quiet.readLog, SINCE)).toEqual({
      why: "nothing was sent back",
    });
    const { tasks, readLog } = world({ "t-change": SENT_BACK });
    const later = { ...SINCE, since: Date.parse(at(30)) };
    expect(batchOf(tasks, readLog, later).item).toBeUndefined();
  });

  it("X-loop-quiet AC2: waits until there are three, or until the oldest has waited a day", () => {
    const { tasks, readLog } = world(
      Object.fromEntries(
        [0, 10, 20].map((minute) => [
          `t-heal${minute}`,
          [event(minute, "task.created"), event(minute, "task.failed")],
        ]),
      ),
    );
    const look = (count: number, minute: number) => {
      const now = Date.parse(at(minute));
      const said = batchOf(tasks.slice(0, count), readLog, { now, since: DAY });
      return said.why ?? itemsOf(said.item?.request ?? "").length;
    };
    const wait = "sent back, which wait for more, for a day at most";
    expect(look(1, 30)).toBe(`1 ${wait}`);
    expect(look(2, 24 * 60 - 1)).toBe(`2 ${wait}`);
    expect(look(3, 30)).toBe(3);
    expect(look(1, 24 * 60)).toBe(1);
    expect(look(2, 24 * 60)).toBe(2);
  });

  it("AC4: never holds what was handed on, whatever became of that task", () => {
    const { tasks, readLog } = world({
      "t-change": SENT_BACK,
      "t-heal1": REPAIRED,
    });
    const first = batchOf(tasks.slice(0, 1), readLog, SINCE).item;
    const open = [...tasks, handed(first, "running")];
    expect(batchOf(open, readLog, SINCE).why).toContain("t-batch is still at");
    const failed = [...tasks, handed(first, "failed")];
    const second = batchOf(failed, readLog, SINCE).item;
    expect(itemsOf(second?.request ?? "").map(({ id }) => id)).toEqual([
      "t-heal1",
    ]);
    expect(second?.key).not.toBe(first?.key);
    const all = [...failed, handed(second, "completed", "t-batch2")];
    expect(batchOf(all, readLog, SINCE).item).toBeUndefined();
  });

  it("goes on with what did not fit, the oldest first", () => {
    const logs = Object.fromEntries(
      Array.from({ length: 13 }, (_, n) => [
        `t-heal${n}`,
        [event(n * 90, "task.created"), event(n * 90 + 1, "task.failed")],
      ]),
    );
    const { tasks, readLog } = world(logs);
    const first = batchOf(tasks, readLog, SINCE).item;
    const second = batchOf([...tasks, handed(first)], readLog, SINCE).item;
    const ids = [first, second].flatMap((item) =>
      itemsOf(item?.request ?? "").map(({ id }) => id),
    );
    expect(itemsOf(first?.request ?? "")).toHaveLength(10);
    expect(ids).toEqual(Object.keys(logs));
  });
});

const answer = (id: string, more: Partial<Answer> = {}): Answer => ({
  id,
  cause: "far-test",
  earlier: "The checkpoint could run the list of events.",
  belongs: "checkpoint",
  ...more,
});

describe("the findings", () => {
  const { tasks, readLog } = world({
    "t-change": SENT_BACK,
    "t-heal2": FLAKY,
  });
  const items = itemsOf(batchOf(tasks, readLog, SINCE).item?.request ?? "");

  it("AC3: need exactly one answer for each item", () => {
    expect(
      wrongWith(items, [answer(BROKEN), answer(BROKEN), answer("e-other")]),
    ).toEqual([
      "t-heal2 has no answer",
      "e-other is no item of the request",
      `${BROKEN} has more than one answer`,
    ]);
    expect(() => findingsOf(items, [])).toThrow("has no answer");
  });

  /** Two batches: the change of the first was not delivered again when its finding was recorded. */
  const listed = () => {
    const [sent, flaky] = items;
    if (sent === undefined || flaky === undefined) throw new Error("items");
    const open = { until: "open", minutes: null, costUsd: null } as const;
    const recorded = (...found: Finding[]) => [
      accepted(100, "send_backs_record", { findings: found }),
    ];
    const machine = answer("t-heal2", { cause: "machine", belongs: "nowhere" });
    const [one] = findingsOf([{ ...sent, round: open }], [answer(BROKEN)]);
    const [two] = findingsOf([flaky], [machine]);
    if (one === undefined || two === undefined) throw new Error("findings");
    const logs = new Map([
      ["t-change", SENT_BACK],
      ["t-batch", recorded(one)],
      ["t-batch2", recorded(two, { ...two, id: "t-heal3", at: at(-3000) })],
    ]);
    const batches = ["t-batch", "t-batch2"].map((id) =>
      handed({ key: id, request: "" }, "completed", id),
    );
    return (from: number) =>
      listOf([...tasks, ...batches], (id) => logs.get(id) ?? [], from);
  };

  it("AC5: are grouped by cause with a count, for the days asked for", () => {
    const all = listed()(DAY - 3 * 86_400_000);
    expect(all.total).toBe(3);
    expect(all.causes).toMatchObject([
      { cause: "machine", count: 2 },
      { cause: "far-test", count: 1, findings: [{ id: BROKEN }] },
    ]);
    expect(listed()(DAY).causes.map(({ count }) => count)).toEqual([1, 1]);
  });

  it("AC5: read as text, with a round that ended since", () => {
    const text = listText(listed()(DAY), 2);
    expect(text).toContain("2 findings in the last 2 days");
    expect(text).toContain(`far-test: 1
  2026-03-30 00:20  X-change t-change, caught at landing
    failed: test/a.test.ts, test/b.test.ts
    earlier (checkpoint): The checkpoint could run the list of events.
    ran: npx vitest run test/near.test.ts 2>&1 ; npm --prefix app test -- src/a.test.tsx ; npm run checkpoint
    12 minutes to the next delivery, $1.25`);
    expect(text).toContain("caught at main (repair t-heal2, flaky)");
  });
});

it("reads a round that nothing has ended yet as open", () => {
  expect(roundOf(SENT_BACK.slice(0, -3), SENT_BACK.length - 5)).toMatchObject({
    until: "open",
  });
});

// @module-tag ordinary
/**
 * The order of work beside the plans (`next.yaml`), and how each task of it stands, as
 * `GET /api/factory/<id>/plans` gives them from a real repository and a real store.
 */
import { describe, expect, it } from "vitest";
import type { NewEvent } from "../../src/exec/events.js";
import type { Phase } from "../../src/exec/position.js";
import type { TaskStatus } from "../../src/exec/store.js";
import type { PlansResponse } from "../../src/ui/server/plans/types.js";
import { useTemp } from "../runtime/helpers.js";
import { commit, FIRST, planned as plannedIn, SECOND } from "./plans-home.js";

const temp = useTemp();
const FILES = { "02-first.yaml": FIRST, "10-second.yaml": SECOND };
const planned = (order?: string, files = FILES) =>
  plannedIn(temp("queue"), files, order);

const ORDER = `
# What a person writes for the reader is no matter of the page.
lanes:
- lane: Search
  area: ignored
  tasks: [X-swap, X-index, by-hand, X-never]
- lane: Other
  tasks:
  - key: X-page
    on: Windows PC
  - key: choose
- lane: Nothing yet
  tasks:
`;

const step = (status: TaskStatus, phase: Phase): NewEvent => ({
  type: "step.committed",
  payload: { step: "made-up", status, position: { stack: [], phase } },
});
const turn: Phase = {
  kind: "turn",
  stage: "implement",
  visit: 1,
  attempt: 1,
  requested: [],
};
const RUNS = [step("running", turn)];
const AT_GATE = [step("waiting_gate", turn)];
/** A command that runs again later, for the reason it gives. */
const again = (note: string): NewEvent[] => [
  {
    type: "command.started",
    payload: {
      visit: 1,
      shell: "sh",
      command: "node step.mjs",
      outputsFile: "out.json",
      run: 1,
    },
    context: { stage: "land" },
  },
  {
    type: "command.retry_scheduled",
    payload: {
      visit: 1,
      run: 1,
      exitCode: 75,
      intervalSeconds: 30,
      dueAt: "2026-12-25T10:00:30.000Z",
      firstStartedAt: "2026-12-25T10:00:00.000Z",
      note,
    },
    context: { stage: "land" },
  },
  step("waiting_retry", { kind: "command", stage: "land", visit: 1 }),
];
/** Holds a task: no agent that may do its next turn is named. */
const HELD: NewEvent = {
  type: "agent.passed_over",
  payload: {
    passed: [{ harness: "test-agent", model: "test-model" }],
    reason: "no agent is named",
  },
};

const tasksOf = ({ plans }: PlansResponse) =>
  new Map(
    (plans ?? [])
      .flatMap(({ groups }) => groups)
      .flatMap(({ tasks }) => tasks)
      .map((task) => [task.key, task]),
  );
const stateOf = (answer: PlansResponse, key: string) =>
  tasksOf(answer).get(key)?.state;

describe("the order of work", () => {
  it("AC1: gives the lanes in the written order, without what is done or dropped", async () => {
    const shop = await planned(ORDER);
    const { queue, queueUnread } = await shop.read(await shop.open());
    expect(queueUnread).toBeUndefined();
    expect(queue?.lanes).toEqual([
      { lane: "Search", tasks: ["X-swap", "X-index"] },
      { lane: "Other", tasks: ["X-page", "choose"] },
      { lane: "Nothing yet", tasks: [] },
    ]);
  });

  it("AC7: is absent where none is written, or it has no lane", async () => {
    for (const order of [undefined, "lanes:\n"]) {
      const shop = await planned(order);
      const answer = await shop.read(await shop.open());
      expect(answer).not.toHaveProperty("queue");
      expect(answer).not.toHaveProperty("queueUnread");
      expect(answer.plans).toHaveLength(2);
    }
  });

  it("AC8: follows a task that lands and an order that is changed", async () => {
    const shop = await planned(ORDER);
    const r = await shop.open();
    const first = async () => (await shop.read(r)).queue?.lanes[0]?.tasks;
    expect(await first()).toEqual(["X-swap", "X-index"]);
    shop.lands("The index\n\nTicket: X-index");
    expect(await first()).toEqual(["X-swap"]);
    const order = "lanes:\n- lane: Search\n  tasks: [X-later, X-swap]\n";
    commit(shop.remote, "plans", "Another order", FILES, order);
    shop.fetch();
    expect(await first()).toEqual(["X-later", "X-swap"]);
  });

  it.each([
    [
      "a key no plan has",
      "lanes:\n- lane: a\n  tasks:\n  - X-index\n  - on: Windows PC\n    key: X-gone\n",
      { line: 6, key: "X-gone", reason: "isn’t in the plan" },
    ],
    [
      "a key twice",
      "lanes:\n- lane: a\n  tasks: [X-index]\n- lane: b\n  tasks:\n  - X-index\n",
      { line: 6, key: "X-index", reason: "is in the order twice" },
    ],
    [
      "a task without a key",
      "lanes:\n- lane: a\n  tasks:\n  - X-index\n  - on: Windows PC\n",
      { line: 5, reason: expect.stringMatching(/^lanes\.0\.tasks\.1/) },
    ],
    [
      "another file",
      "tasks: [X-index]\n",
      { reason: expect.stringMatching(/^lanes: /) },
    ],
    [
      "no YAML",
      "lanes: [never closed\n",
      { reason: expect.stringMatching(/line \d+/) },
    ],
    ["nothing", "", { reason: "is empty; expected a mapping" }],
  ])(
    "AC6: names the file and the place of %s, and gives the plans",
    async (_, order, says) => {
      const shop = await planned(order);
      const answer = await shop.read(await shop.open());
      expect(answer.queueUnread).toEqual({ file: "next.yaml", ...says });
      expect(answer).not.toHaveProperty("queue");
      expect(answer.plans).toHaveLength(2);
    },
  );

  it("AC6: does not say that a task is in no plan while a plan cannot be read", async () => {
    const files = { "02-first.yaml": FIRST, "10-second.yaml": "" };
    const order = "lanes:\n- lane: a\n  tasks: [X-later]\n";
    const shop = await planned(order, files);
    const answer = await shop.read(await shop.open());
    expect(answer.queueUnread).toEqual({
      file: "next.yaml",
      line: 3,
      key: "X-later",
      reason: "isn’t in a plan that can be read",
    });
  });
});

describe("how a task stands", () => {
  it("AC1: a task here needs a person at a gate, at a merge and while it is held, and else it runs", async () => {
    const shop = await planned(ORDER);
    const stop = shop.startRunner();
    const r = await shop.open();
    try {
      await shop.task("X-index", AT_GATE);
      await shop.task(
        "X-swap",
        again("waiting: a person must merge https://example.org/pull/7"),
      );
      await shop.task("X-page", [...RUNS, HELD]);
      await shop.task("X-later", again("landing: another change is landing"));
      await shop.task("choose", RUNS);
      const answer = await shop.read(r);
      expect(
        ["X-index", "X-swap", "X-page", "X-later", "choose"].map((key) =>
          stateOf(answer, key),
        ),
      ).toEqual(["person", "person", "person", "running", "running"]);
      expect(answer.queue).not.toHaveProperty("runnerStopped");
      // The count of those that run has none that needs a person.
      expect(answer.plans?.[0]?.count.running).toBe(1);
    } finally {
      stop();
    }
  });

  it("AC5: with the runner stopped, what had begun is paused and the others keep their state", async () => {
    const shop = await planned(ORDER);
    await shop.task("X-index", AT_GATE);
    await shop.task("X-later", RUNS);
    const answer = await shop.read(await shop.open());
    expect(answer.queue?.runnerStopped).toBe(true);
    expect(
      ["X-index", "X-later", "X-swap", "X-page", "choose"].map((key) =>
        stateOf(answer, key),
      ),
    ).toEqual(["paused", "paused", "waiting", "away", "person"]);
  });

  it("AC1: a task of another machine says which, until it is known here or has landed", async () => {
    const shop = await planned(ORDER);
    const stop = shop.startRunner();
    const r = await shop.open();
    try {
      expect(tasksOf(await shop.read(r)).get("X-page")).toEqual({
        key: "X-page",
        title: "The page",
        state: "away",
        on: "Windows PC",
      });
      await shop.task("X-page", RUNS);
      const known = tasksOf(await shop.read(r)).get("X-page");
      expect(known).toMatchObject({ state: "running" });
      expect(known).not.toHaveProperty("on");
      shop.lands("The page\n\nTicket: X-page");
      expect(stateOf(await shop.read(r), "X-page")).toBe("done");
    } finally {
      stop();
    }
  });

  it("AC3: one that needs a person says how many unfinished tasks of all plans wait for it", async () => {
    const shop = await planned(ORDER);
    const stop = shop.startRunner();
    const r = await shop.open();
    try {
      await shop.task("X-index", AT_GATE);
      const holdsUp = async (key: string) =>
        tasksOf(await shop.read(r)).get(key)?.holdsUp;
      // X-swap of its own plan, and X-later of the other.
      expect(await holdsUp("X-index")).toBe(2);
      expect(await holdsUp("choose")).toBeUndefined();
      // One that has begun waits no more, and neither does one that landed.
      await shop.task("X-later", RUNS);
      expect(await holdsUp("X-index")).toBe(1);
      shop.lands("Swap\n\nTicket: X-swap");
      expect(await holdsUp("X-index")).toBeUndefined();
    } finally {
      stop();
    }
  });
});

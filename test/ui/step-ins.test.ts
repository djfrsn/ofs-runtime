/**
 * What the control room's API says of the people who stepped into a task (docs/decisions/step-in.md):
 * the acts of one task in their order, how often in the list, and whether a person finished it.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reply } from "../../src/exec/fake-agent.js";
import { updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { foundNote, readFoundNote } from "../../src/runtime/found-note.js";
import { ReadHome } from "../../src/runtime/read.js";
import type {
  FrameResponse,
  TaskResponse,
  TasksResponse,
} from "../../src/ui/server/api-types.js";
import {
  foldStepIn,
  type StepInFacts,
} from "../../src/ui/server/api/step-in-facts.js";
import { stepInRow } from "../../src/ui/server/api/step-ins.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  personEnv,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { json, PAGE_ROOT, startUiServer } from "./helpers.js";

const temp = useTemp();
const FACTORY = "step-factory";
const COMMIT = "9f1c2b4e7a08d3c5b6a19f2e4d7c8b0a1f3e5d79";
const TAGS = "<b>not bold</b> **nor this**";

/** One task that failed, or completed, and what runs `ofs` in its home. */
async function ended(fails: boolean) {
  const home = join(temp("home"), "home");
  const env = personEnv({ OFS_HOME: home });
  await registerFactory(
    writeFactory(join(temp("factory"), "factory"), {
      name: FACTORY,
      repositories: [],
    }),
    { env },
  );
  updateConfig(env, (config) => {
    config.actor = { name: "sam" };
    config.delegates = {
      "foreman-bot": {
        commands: [{ factory: FACTORY, commands: ["retry", "resolve"] }],
      },
    };
  });
  const drivers = fakeDrivers(
    sampleRules(
      fails
        ? [
            {
              kind: "stage",
              stage: "implement",
              reply: reply.done({ summary: "nothing" }),
            },
          ]
        : [],
    ),
  );
  const run = (args: string[], options: Parameters<typeof cli>[1] = { home }) =>
    cli(args, { cwd: home, driverFactory: drivers.factory, ...options });
  const started = await run(["run", "make a change", "--factory", FACTORY]);
  const id = taskIdFrom(started.out);
  return { home, id, run, started };
}

/** The task and its row in the list, as the server of `home` answers. */
async function served(home: string, id: string) {
  const reader = new ReadHome({ env: personEnv({ OFS_HOME: home }) });
  const server = await startUiServer({
    home: reader,
    port: 0,
    webRoot: PAGE_ROOT,
  });
  try {
    const { tasks } = await json<TasksResponse>(server.port, "/api/tasks");
    const { task } = await json<TaskResponse>(server.port, `/api/task/${id}`);
    const { recent } = await json<FrameResponse>(server.port, "/api/frame");
    const isIt = (one: { id: string }) => one.id === id;
    return { task, row: tasks.find(isIt), recent: recent.find(isIt) };
  } finally {
    await server.close();
    reader.close();
  }
}

describe("the step-ins of a task", () => {
  it("are in the order they were recorded, with who and the words as they were written", async () => {
    const { home, id, run } = await ended(true);
    const before = await served(home, id);
    expect(before.task).not.toHaveProperty("steppedIn");
    expect(before.row).not.toHaveProperty("stepIns");
    expect(before.row).not.toHaveProperty("finishedByHand");
    for (const args of [
      ["note", id, TAGS],
      ["note", id, "x".repeat(2_001), "--kind", "push"],
      ["resolve", id, "--note", "by hand"],
    ]) {
      const done = await run(args);
      expect(done.code, done.err).toBe(0);
    }
    const { task, row, recent } = await served(home, id);
    const sam = { by: "human", actor: { kind: "person", name: "sam" } };
    expect(task.steppedIn).toMatchObject([
      { kind: "note", text: TAGS, ...sam },
      { kind: "push", text: "x".repeat(2_000), textCut: true, ...sam },
    ]);
    // The note is not counted, and the resolution is.
    expect(row).toMatchObject({ status: "failed", stepIns: 2 });
    expect(row?.finishedByHand).toEqual({ at: row?.resolved?.at });
    expect(task.finishedByHand).toEqual(row?.finishedByHand);
    expect(recent?.finishedByHand).toEqual(row?.finishedByHand);
    expect(row).not.toHaveProperty("steppedIn");
  });

  it("name a delegate and the person a retry was for, and a retry ends that it was finished", async () => {
    const { home, id, run } = await ended(true);
    expect((await run(["resolve", id, "--note", "done"])).code).toBe(0);
    await run(
      ["retry", id, "--note", "the disk was full", "--as", "foreman-bot"],
      {
        home,
        env: { CLAUDECODE: "1", OFS_ACTOR: "foreman-bot" },
        interactive: false,
      },
    );
    const { task } = await served(home, id);
    expect(task.steppedIn).toMatchObject([
      {
        kind: "retry",
        by: "delegate",
        delegate: "foreman-bot",
        for: "sam",
        text: "the disk was full",
      },
    ]);
    expect(task).not.toHaveProperty("finishedByHand");
  });

  it("say of a completed task with a merge by hand that a person finished it", async () => {
    const { home, id, run, started } = await ended(false);
    await run(["answer", gateIdFrom(started.out), "approve"]);
    const note = ["note", id, "merged it", "--kind", "merge"];
    expect((await run(note)).code).toBe(0);
    const { task, row } = await served(home, id);
    expect(task.status).toBe("completed");
    expect(row?.finishedByHand).toEqual({ at: task.steppedIn?.[0]?.at });
  });
});

/** What the list keeps of a task after these events. */
const fold = (...events: [type: string, payload: object][]) => {
  const all = new Map<string, StepInFacts>();
  for (const [at, [type, payload]] of events.entries())
    foldStepIn(all, "t-1", { type, payload, time: `t${at}` });
  return all.get("t-1");
};

describe("the facts the list folds", () => {
  it("leave out notes, other events and what the runtime did", () => {
    const runtime = { by: "runtime" };
    expect(
      fold(
        ["task.intervened", { kind: "note", by: "human" }],
        ["task.retried", runtime],
        ["task.resolved", runtime],
        ["gate.answered", { by: "human" }],
      ),
    ).toBeUndefined();
  });

  it("forget a merge once the task is retried after it", () => {
    const merge: [string, object] = [
      "task.intervened",
      { kind: "merge", by: "human" },
    ];
    expect(fold(merge)).toEqual({ count: 1, mergedAt: "t0" });
    expect(fold(merge, ["task.retried", { by: "human" }])).toEqual({
      count: 2,
    });
  });
});

describe("a task the runtime resolved", () => {
  it("is not finished by hand, and its note says where the work is and by which signal", () => {
    const note = foundNote("main at 9f1c2b4e7a08", "no-change");
    expect(readFoundNote(note)).toEqual({
      branch: "main",
      signal: "no-change",
    });
    expect(
      readFoundNote(foundNote("rel/1 at 9f1c2b4e7a08 and x at 1", "named")),
    ).toEqual({ branch: "rel/1", signal: "named" });
    expect(readFoundNote("finished by hand")).toBeUndefined();
    expect(readFoundNote("its work is in main at 9f1c2b4e: no")).toBe(
      undefined,
    );
    const resolved = { note, by: "runtime", at: "2026-01-01T00:00:00.000Z" };
    const task = { status: "failed" as const, resolved };
    expect(stepInRow(task, undefined)).toEqual({});
  });

  it("differs from one a person resolved, whose commit and repository are served", () => {
    const at = "2026-01-01T00:00:00.000Z";
    const where = { commit: COMMIT, repo: "acme-test/app" };
    const resolved = { note: "by hand", by: "human", at, ...where };
    const task = { status: "cancelled" as const, resolved };
    expect(stepInRow(task, { count: 1 })).toEqual({
      stepIns: 1,
      finishedByHand: { at, ...where },
    });
  });
});

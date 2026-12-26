/**
 * A task whose worker stopped in the middle of its work to ask for a decision, run by the scripted
 * agent up to its question: the list of tasks, the overview and `GET /api/task/<id>/blocked` call it
 * blocked while the question is open, and none of them once it is answered.
 */
import { expect, it } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { registerFactory } from "../../src/registry/registry.js";
import type {
  OverviewResponse,
  TasksResponse,
} from "../../src/ui/server/api-types.js";
import type { TaskBlockedResponse } from "../../src/ui/server/api/blocked-types.js";
import { atShipGate, PERSON, room, type Room } from "../app/act-helpers.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  personEnv,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";

const temp = useTemp();
const QUESTION = "Which of the two tables is the right one?";

/** The implementer asks for the gate `ship` before its work is done, and is done after the answer. */
const RULES: FakeRule[] = [
  {
    kind: "stage",
    stage: "implement",
    reply: (turn) =>
      turn.meta.gate === "ship"
        ? reply.done({ summary: "done" }, { files: { "change.txt": "x\n" } })
        : reply.needsGate("ship", QUESTION),
  },
  { kind: "stage", stage: "report", reply: reply.done({ summary: "said" }) },
];

/** What each of the three reads says of the task. */
async function saidOf(r: Room, taskId: string) {
  const read = async <Answer>(path: string): Promise<Answer> => {
    const got = await r.get(path);
    expect(got.status, got.body).toBe(200);
    return JSON.parse(got.body);
  };
  const { tasks } = await read<TasksResponse>("/api/tasks");
  const task = tasks.find(({ id }) => id === taskId);
  const { factories } = await read<OverviewResponse>("/api/overview");
  const listed = factories[0]?.listed;
  return {
    status: task?.status,
    blocked: task?.blocked,
    counted: listed?.blocked,
    waiting: listed?.waiting,
    gates: (await read<TaskBlockedResponse>(`/api/task/${taskId}/blocked`))
      .gates,
  };
}

/** A task whose worker asked for the gate `ship`, which has these lines in its `x-ofs`. */
async function askedAt(prefix: string, shipGateXOfs?: string) {
  const home = temp(`${prefix}-home`);
  await registerFactory(
    writeFactory(temp(prefix), {
      name: "asks",
      repositories: [],
      ...(shipGateXOfs !== undefined && { shipGateXOfs }),
    }),
    { env: personEnv({ OFS_HOME: home }) },
  );
  const { factory: driverFactory } = fakeDrivers(RULES);
  const started = await cli(["run", "build the index", "--factory", "asks"], {
    home,
    env: PERSON,
    driverFactory,
  });
  expect(started.code, started.err).toBe(0);
  const taskId = taskIdFrom(started.out);
  const gateId = gateIdFrom(started.out);
  return { home, taskId, gateId, driverFactory, r: await room(home) };
}

it("a task whose worker asked is blocked, and counted once, until the question is answered", async () => {
  const { home, taskId, gateId, driverFactory, r } = await askedAt(
    "blocked",
    "            openIf: requested\n",
  );
  expect(await saidOf(r, taskId)).toEqual({
    status: "waiting_gate",
    blocked: true,
    counted: 1,
    // It is not among those that wait at any other gate as well.
    waiting: [],
    gates: [gateId],
  });
  const answered = await cli(["answer", gateId, "approve"], {
    home,
    env: PERSON,
    driverFactory,
  });
  expect(answered.code, answered.err).toBe(0);
  const after = await saidOf(r, taskId);
  expect(after).toMatchObject({ counted: 0, gates: [] });
  expect(after.blocked).toBeUndefined();
});

it("a gate the factory opens by itself waits on a person, once, also where the worker asked for it", async () => {
  const { taskId, gateId, r } = await askedAt("asked-early");
  expect(await saidOf(r, taskId)).toEqual({
    status: "waiting_gate",
    blocked: undefined,
    counted: 0,
    waiting: [taskId],
    // The page of the task draws it as the gate it is, and not as the worker's question.
    gates: [],
  });
  // What the sidebar counts.
  const overview: OverviewResponse = JSON.parse(
    (await r.get("/api/overview")).body,
  );
  expect(overview.gates.map(({ id }) => id)).toEqual([gateId]);
});

it("a gate the factory opens at the end of a stage blocks nobody: its task waits for a person", async () => {
  const g = await atShipGate("not-blocked");
  const r = await room(g.home);
  expect(await saidOf(r, g.taskId)).toEqual({
    status: "waiting_gate",
    blocked: undefined,
    counted: 0,
    waiting: [g.taskId],
    gates: [],
  });
  expect((await r.get("/api/task/t-nobody/blocked")).status).toBe(404);
});

// @module-tag protection
/**
 * The two answers to a near match from the control room (docs/cli.md, "A near match";
 * docs/decisions/looks-finished.md): `POST /api/act/task/<confirm | refuse>` writes what
 * `ofs resolve --confirm` and `--refuse` write, for the commit the person was shown and no other,
 * and what the lists of tasks say before and after.
 */
import { describe, expect, it } from "vitest";
import {
  Acted,
  TASK_ACT_PATH,
  TASK_RIGHTS_PATH,
  TaskRights,
} from "../../src/app/act.js";
import type { NearMatchFound } from "../../src/exec/events/task.js";
import { recordNearMatch } from "../../src/exec/resolve-task.js";
import type { DelegableCommand } from "../../src/registry/delegates.js";
import { locateTask } from "../../src/runtime/records.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import type {
  OverviewResponse,
  TaskResponse,
  TasksResponse,
} from "../../src/ui/server/api-types.js";
import { logOf } from "../review/helpers.js";
import { cli, personEnv } from "../runtime/helpers.js";
import { json } from "../ui/helpers.js";
import {
  AGENT,
  declare,
  PERSON,
  refusal,
  room,
  type Room,
} from "./act-helpers.js";
import { scratchTask, type Scratch } from "./act-task-helpers.js";

const FIRST = "9c41e7a05b1d3f7788990011223344556677aabb";
const BETTER = "1d7c9e2b5a6f8c3d0e1f2a3b4c5d6e7f80910a1b";

const found = (commit: string, matching: number): NearMatchFound => ({
  kind: "found",
  repo: "acme-test/app",
  branch: "trunk",
  commit,
  title: "Add the lines",
  committedAt: "2026-03-08T11:04:00.000Z",
  matching,
  total: 42,
  files: [],
  filesTotal: 0,
});

/** Records near matches as the runner does. */
async function offer(s: Scratch, ...matches: NearMatchFound[]) {
  const runtime = openRuntime({ env: personEnv({ OFS_HOME: s.home }) });
  try {
    const { store } = locateTask(runtime, s.taskId);
    for (const match of matches)
      expect(recordNearMatch(store, s.taskId, match)).toBe(true);
  } finally {
    await runtime.close();
  }
}

/** A failed task whose near match waits, and the control room over its home. */
async function waiting(prefix: string) {
  const s = await scratchTask(prefix, "failed");
  await offer(s, found(FIRST, 41));
  return { s, r: await room(s.home) };
}

interface Answer {
  task: string;
  commit?: string | undefined;
}

const give = (r: Room, act: "confirm" | "refuse", body: Answer) =>
  r.act(`${TASK_ACT_PATH}/${act}`, body);

const typesOf = async (s: Scratch) =>
  (await logOf(s.home, s.taskId)).map((event) => event.type);

const lastOf = async (s: Scratch) => {
  const event = (await logOf(s.home, s.taskId)).at(-1);
  return { type: event?.type, payload: event?.payload };
};

/** What the task's page, its row and the Dashboard say of it. */
async function said({ port }: Room, id: string) {
  const { task } = await json<TaskResponse>(port, `/api/task/${id}`);
  const { tasks } = await json<TasksResponse>(port, "/api/tasks");
  const overview = await json<OverviewResponse>(port, "/api/overview");
  return { task, row: tasks.find((one) => one.id === id), overview };
}

const BY_SAM = {
  by: "human",
  channel: "control-room",
  interactive: false,
  actor: { kind: "person", name: "sam", via: "control-room" },
};
const SHARE = { commit: FIRST, matching: 41, total: 42, branch: "trunk" };

describe("a near match answered from the control room", () => {
  it("yes resolves the task with the commit, as the command does, and nobody finished it by hand", async () => {
    const { s, r } = await waiting("match-yes");
    const before = await said(r, s.taskId);
    expect(before.row?.looksFinished).toMatchObject(SHARE);
    expect(before.overview.looksFinished).toMatchObject([
      { id: s.taskId, status: "failed", match: SHARE },
    ]);
    expect(before.task).not.toHaveProperty("nearMatchSteps");

    const sent = await give(r, "confirm", { task: s.taskId, commit: FIRST });
    expect(sent.status, sent.body).toBe(200);
    expect(Acted.parse(JSON.parse(sent.body)).task).toMatchObject({
      id: s.taskId,
      status: "failed",
    });
    expect(await lastOf(s)).toEqual({
      type: "task.resolved",
      payload: {
        ...BY_SAM,
        commit: FIRST,
        repo: "acme-test/app",
        note: "near match confirmed by a person: the commit holds 41 of the 42 lines the task changed",
      },
    });
    const after = await said(r, s.taskId);
    for (const view of [after.task, after.row]) {
      expect(view).toMatchObject({ status: "failed", confirmed: SHARE });
      expect(view).not.toHaveProperty("looksFinished");
      expect(view).not.toHaveProperty("finishedByHand");
      expect(view).not.toHaveProperty("stepIns");
    }
    expect(after.task.nearMatchSteps).toMatchObject([
      { kind: "found", ...SHARE },
    ]);
    expect(after.overview.looksFinished).toEqual([]);
  });

  it("no leaves the task failed and says who said it, and a second answer is told that none waits", async () => {
    const { s, r } = await waiting("match-no");
    const sent = await give(r, "refuse", { task: s.taskId, commit: FIRST });
    expect(sent.status, sent.body).toBe(200);
    expect(await lastOf(s)).toEqual({
      type: "task.near_match",
      payload: {
        ...BY_SAM,
        kind: "refused",
        commit: FIRST,
        repo: "acme-test/app",
      },
    });
    const { task, row, overview } = await said(r, s.taskId);
    expect(row).not.toHaveProperty("looksFinished");
    expect(row).not.toHaveProperty("resolved");
    expect(overview.looksFinished).toEqual([]);
    expect(task.nearMatchSteps).toMatchObject([
      { kind: "found", ...SHARE },
      { kind: "refused", ...SHARE, by: "human", actor: { name: "sam" } },
    ]);

    const types = await typesOf(s);
    for (const act of ["confirm", "refuse"] as const) {
      const again = await give(r, act, { task: s.taskId, commit: FIRST });
      expect(again.status).toBe(409);
      expect(refusal(again)).toEqual({
        error: `no near match waits for an answer on task ${s.taskId}`,
        command: `ofs resolve ${s.taskId} --${act} ${FIRST}`,
      });
    }
    expect(await typesOf(s)).toEqual(types);
  });

  it("counts for the commit it names alone: not for a better one found since, and not for a short id", async () => {
    const { s, r } = await waiting("match-moved");
    await offer(s, found(BETTER, 42));
    const late = await give(r, "confirm", { task: s.taskId, commit: FIRST });
    expect(late.status).toBe(409);
    expect(refusal(late).error).toContain(`that is ${BETTER}`);
    for (const commit of [BETTER.slice(0, 12), "main", undefined]) {
      const vague = await give(r, "confirm", { task: s.taskId, commit });
      expect(vague.status).toBe(400);
    }
    expect((await lastOf(s)).type).toBe("task.near_match");
    const { task } = await said(r, s.taskId);
    expect(task.looksFinished?.commit).toBe(BETTER);
    // The one nobody answered is among what happened; the one that waits is not.
    expect(task.nearMatchSteps?.map(({ commit }) => commit)).toEqual([FIRST]);
  });
});

describe("a near match and who may answer it", () => {
  it.each(["confirm", "refuse"] as const)(
    "%s is a delegate's where the config gives it resolve, as at the command line, and never a read-only room's",
    async (act) => {
      const { s } = await waiting(`match-agent-${act}`);
      const agent = await room(s.home, AGENT);
      const readOnly = await room(s.home, PERSON, { readOnly: true });
      const body = { task: s.taskId, commit: FIRST };
      const right = async () => {
        const rights = await agent.get(`${TASK_RIGHTS_PATH}/${s.taskId}`);
        return TaskRights.parse(JSON.parse(rights.body))[act];
      };
      const gives = (commands: DelegableCommand[]) =>
        declare(s.home, {
          "foreman-bot": { commands: [{ factory: s.factory, commands }] },
        });

      gives(["retry", "cancel", "say"]);
      const refused = await give(agent, act, body);
      expect(refused.status).toBe(403);
      const { error } = refusal(refused);
      expect(await right()).toEqual({ may: false, reason: error });
      const command = await cli(
        ["resolve", s.taskId, `--${act}`, FIRST, "--as", "foreman-bot"],
        { home: s.home, env: AGENT, interactive: false },
      );
      expect(command.code).toBe(2);
      expect(command.err).toContain(error);
      const path = `${TASK_ACT_PATH}/${act}`;
      expect((await readOnly.act(path, body, "x")).status).toBe(403);
      expect((await lastOf(s)).payload).toMatchObject({ kind: "found" });

      gives(["resolve"]);
      expect(await right()).toEqual({ may: true });
      const sent = await give(agent, act, body);
      expect(sent.status, sent.body).toBe(200);
      expect(await lastOf(s)).toMatchObject({
        type: act === "confirm" ? "task.resolved" : "task.near_match",
        payload: {
          by: "delegate",
          delegate: "foreman-bot",
          rule: { factory: s.factory, commands: ["resolve"] },
          channel: "control-room",
          actor: { kind: "delegate", name: "foreman-bot", via: "control-room" },
          commit: FIRST,
        },
      });
    },
  );
});

describe("a near match that another command ends", () => {
  it("ends with a retry, which leaves what was found among what happened", async () => {
    const { s, r } = await waiting("match-retry");
    const sent = await r.act(`${TASK_ACT_PATH}/retry`, { task: s.taskId });
    expect(sent.status, sent.body).toBe(200);
    const { task, overview } = await said(r, s.taskId);
    expect(task).not.toHaveProperty("looksFinished");
    expect(task).not.toHaveProperty("nearMatch");
    expect(overview.looksFinished).toEqual([]);
    expect(task.nearMatchSteps).toMatchObject([{ kind: "found" }]);
  });

  it("that names another commit is a person's own resolution: finished by hand", async () => {
    const s = await scratchTask("match-other", "failed");
    await offer(s, found(FIRST, 41));
    const r = await room(s.home);
    const sent = await r.act(`${TASK_ACT_PATH}/resolve`, {
      task: s.taskId,
      note: "I did it",
    });
    expect(sent.status, sent.body).toBe(200);
    const { task } = await said(r, s.taskId);
    expect(task).toHaveProperty("finishedByHand");
    expect(task).toMatchObject({ stepIns: 1 });
    expect(task).not.toHaveProperty("confirmed");
  });
});

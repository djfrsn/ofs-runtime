// @module-tag protection
/**
 * A finished task opened again from the control room and by a delegate (`ofs reopen`,
 * docs/execution.md, "Rounds"): what `GET /api/task/<id>/reopen` says would run again, that a
 * message for a worker of an ended task opens it only once the page says so, and who may.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { TASK_ACT_PATH } from "../../src/app/act.js";
import { newEvent } from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import { Store } from "../../src/exec/store.js";
import { readConfig } from "../../src/registry/config.js";
import { logOf } from "../review/helpers.js";
import { cli, fakeDrivers, personEnv } from "../runtime/helpers.js";
import {
  AGENT,
  atShipGate,
  declare,
  PERSON,
  refusal,
  room,
  type Room,
} from "./act-helpers.js";
import { scratchTask } from "./act-task-helpers.js";

const SAY = `${TASK_ACT_PATH}/say`;
const REOPEN = `${TASK_ACT_PATH}/reopen`;
const WORDS = "The flag is ignored on Windows.";

/** A task whose person approved its gate, so it completed. */
async function completed(prefix: string) {
  const g = await atShipGate(prefix);
  const ended = await cli(["answer", g.gateId, "approve"], {
    home: g.home,
    env: PERSON,
    driverFactory: fakeDrivers().factory,
  });
  expect(ended.code, ended.err).toBe(0);
  return g;
}

const reopenings = async (g: { home: string; taskId: string }) =>
  (await logOf(g.home, g.taskId))
    .filter(({ type }) => type === "task.reopened")
    .map(({ payload }) => payload);

const Planned = z.object({
  reopen: z.unknown().optional(),
  refused: z.string().optional(),
});

const planOf = async (r: Room, taskId: string, query = "") => {
  const got = await r.get(`/api/task/${taskId}/reopen${query}`);
  expect(got.status, got.body).toBe(200);
  return Planned.parse(JSON.parse(got.body));
};

describe("a person at the page", () => {
  it("is told what runs again, and a message opens the task at its worker's stage only then", async () => {
    const g = await completed("reopen-say");
    const r = await room(g.home);
    expect(await planOf(r, g.taskId, "?worker=implementer")).toEqual({
      reopen: {
        stage: "implement",
        worker: "implementer",
        visit: 1,
        maxVisits: expect.any(Number),
        runsAgain: [
          { name: "implement", kind: "stage", visit: 1 },
          { name: "ship", kind: "gate" },
          { name: "report", kind: "stage" },
        ],
        kept: expect.objectContaining({
          worktree: `workspaces/${g.taskId}`,
        }),
      },
    });
    const message = { task: g.taskId, to: "implementer", text: WORDS };
    // Words alone never open it: the person was not told what follows.
    expect((await r.act(SAY, message)).status).toBe(409);
    expect(await reopenings(g)).toEqual([]);

    const sent = await r.act(SAY, { ...message, reopen: true });
    expect(sent.status, sent.body).toBe(200);
    expect(await reopenings(g)).toEqual([
      expect.objectContaining({
        round: 2,
        from: "implement",
        reason: WORDS,
        ended: "completed",
        by: "human",
        channel: "control-room",
        actor: { kind: "person", name: "sam", via: "control-room" },
      }),
    ]);
    const { refused } = await planOf(r, g.taskId);
    expect(refused).toContain("only a completed or a failed task");
    // Sent once more, it is refused with the read's sentence and the command that does the same.
    const twice = await r.act(SAY, { ...message, reopen: true });
    expect(twice.status).toBe(409);
    expect(refusal(twice).error).toBe(refused);
    expect(refusal(twice).command).toBe(
      `ofs reopen ${g.taskId} --reason '${WORDS}' --to implementer`,
    );
    expect(await reopenings(g)).toHaveLength(1);
  });

  it("is told what only the forge can say, and that the factory's files have a stage no more", async () => {
    const g = await completed("reopen-read");
    const [entry] = readConfig(personEnv({ OFS_HOME: g.home })).factories;
    const root = entry?.path ?? "";
    const store = Store.open(
      { name: g.factory, root },
      { env: { OFS_HOME: g.home } },
    );
    try {
      const pull = {
        visit: 1,
        attempt: 1,
        action: "opened",
        url: "https://github.com/example/demo-app/pull/11",
        number: 11,
        base: "main",
        head: `ofs/${g.taskId}`,
        commit: "1".repeat(40),
        draft: false,
      } as const;
      store.append(g.taskId, [newEvent("deliver.pull_request", pull)], {
        runId: rootRunId(g.taskId),
      });
    } finally {
      store.close();
    }
    const r = await room(g.home);
    expect(await planOf(r, g.taskId, "?from=implement")).toMatchObject({
      reopen: { kept: { pullRequest: 11, unlessMerged: true } },
    });
    const yaml = join(root, "factory.yaml");
    const text = readFileSync(yaml, "utf8");
    writeFileSync(yaml, text.replaceAll(/\bimplement\b/g, "build"));
    const { refused } = await planOf(r, g.taskId, "?from=implement");
    expect(refused).toContain("no longer has the stage implement");
  });

  it("names the stage and the check that failed, and is refused a stage there is not", async () => {
    const g = await completed("reopen-check");
    const r = await room(g.home);
    const check = { name: "browser", url: "https://ci.example.test/run/7" };
    const act = { task: g.taskId, reason: "Main is red.", check };
    const wrong = await r.act(REOPEN, { ...act, from: "polish" });
    expect(wrong.status).toBe(409);
    expect(refusal(wrong).error).toContain('has no stage "polish"');
    expect(await planOf(r, g.taskId, "?from=polish")).toEqual({
      refused: refusal(wrong).error,
    });
    expect(await reopenings(g)).toEqual([]);
    const sent = await r.act(REOPEN, { ...act, from: "report" });
    expect(sent.status, sent.body).toBe(200);
    expect(await reopenings(g)).toMatchObject([
      { from: "report", again: ["report"], check, reason: "Main is red." },
    ]);
  });
});

describe("an agent", () => {
  it("is refused without a delegate's right, at the command line and at the page", async () => {
    const s = await scratchTask("reopen-agent", "failed");
    const asAgent = (...args: string[]) =>
      cli(["reopen", s.taskId, "--reason", WORDS, "--no-run", ...args], {
        home: s.home,
        cwd: s.home,
        env: AGENT,
        interactive: false,
      });
    const bare = await asAgent();
    expect(bare.code).toBe(2);
    expect(bare.err).toContain("reopen a task");

    // The right to write to a task and to retry it is not the right to open one again.
    declare(s.home, {
      "foreman-bot": {
        commands: [{ factory: s.factory, commands: ["say", "retry"] }],
      },
    });
    const missing = 'no rule of delegate "foreman-bot" gives it reopen';
    const named = await asAgent("--as", "foreman-bot");
    expect(named.code).toBe(2);
    expect(named.err).toContain(missing);
    const r = await room(s.home, AGENT);
    const said = await r.act(SAY, {
      task: s.taskId,
      text: WORDS,
      reopen: true,
    });
    expect(said.status).toBe(403);
    expect(refusal(said).error).toContain(missing);
    expect(await reopenings(s)).toEqual([]);
  });
});

describe("ofs reopen", () => {
  it("takes one place to begin, and a link only with its check", async () => {
    const s = await scratchTask("reopen-usage", "failed");
    const run = (...args: string[]) =>
      cli(["reopen", s.taskId, ...args], { home: s.home, env: PERSON });
    const both = ["--from", "implement", "--to", "implementer"];
    for (const [args, words] of [
      [["--reason", WORDS, ...both], "--from or --to, not both"],
      [["--reason", WORDS, "--link", "https://x.test"], "only with --check"],
      [["--from", "implement"], "--reason"],
    ] as const) {
      const refused = await run(...args);
      expect(refused.code, words).toBe(2);
      expect(refused.err).toContain(words);
    }
    expect(await reopenings(s)).toEqual([]);
  });

  it("is kept off a task whose folders ofs clean removes, and clean off one that is held", async () => {
    const s = await scratchTask("reopen-clean", "failed");
    const store = Store.open(
      { name: s.factory, root: s.dir },
      { env: { OFS_HOME: s.home } },
    );
    try {
      expect(store.acquireLease(s.taskId, "another", 60_000).ok).toBe(true);
      const clean = await cli(["clean", s.taskId], {
        home: s.home,
        env: PERSON,
      });
      expect(clean.code).not.toBe(0);
      expect(clean.err).toContain("nothing was removed");
      const all = await cli(["clean", "--finished"], {
        home: s.home,
        env: PERSON,
      });
      expect(all.code, all.err).toBe(0);
      expect(all.out).toContain(s.taskId);
      expect(all.out).toContain("held by a live process");
      const refused = await cli(
        ["reopen", s.taskId, "--reason", WORDS, "--no-run"],
        { home: s.home, env: PERSON },
      );
      expect(refused.code).not.toBe(0);
      expect(refused.err).toContain("its workspace is being removed");
    } finally {
      store.close();
    }
    expect(await reopenings(s)).toEqual([]);
  });
});

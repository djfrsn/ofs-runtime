/**
 * `GET /api/pool`: the machine's work pool for the control room. It answers on a home where
 * nothing has used the pool, shows who holds units and who waits, and holds no process id and no
 * folder of this machine.
 */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ReadHome } from "../../src/runtime/read.js";
import { WorkPool } from "../../src/runtime/work-pool.js";
import type { PoolResponse } from "../../src/ui/server/api/pool-types.js";
import { http, PAGE_ROOT, startUiServer } from "./helpers.js";

const ends: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const end of ends.splice(0).toReversed()) await end();
});

async function served(): Promise<{ home: string; port: number }> {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "ofs-pool-api-")));
  ends.push(() => rmSync(home, { recursive: true, force: true }));
  const readHome = new ReadHome({ env: { OFS_HOME: home } });
  const server = await startUiServer({
    home: readHome,
    port: 0,
    webRoot: PAGE_ROOT,
  });
  ends.push(async () => {
    await server.close();
    readHome.close();
  });
  return { home, port: server.port };
}

async function pool(port: number, query = ""): Promise<[string, PoolResponse]> {
  const reply = await http(port, `/api/pool${query}`);
  expect(reply.status).toBe(200);
  // The body is this server's own answer; its shape is what the assertions below read.
  const answer: PoolResponse = JSON.parse(reply.body);
  return [reply.body, answer];
}

const ask = (label: string, weight: number | "all") =>
  ({ kind: "exec", label, key: label, weight }) as const;

describe("GET /api/pool", () => {
  it("answers before anything has used the pool, and makes nothing", async () => {
    const { port } = await served();
    const [, answer] = await pool(port);
    expect(answer).toMatchObject({
      present: false,
      inUse: 0,
      holders: [],
      waiters: [],
    });
    expect(answer.size).toBeGreaterThan(0);
  });

  it("shows who holds units and who waits, without process ids or folders", async () => {
    const { home, port } = await served();
    const work = WorkPool.open(
      { OFS_HOME: home },
      {
        settings: { units: 4, size: "fixed", weights: "declared" },
        timing: { pollMs: 5 },
      },
    );
    ends.push(() => work.close());
    const script = join(home, "scripts", "suite.mjs");
    const held = await work.enter({
      kind: "exec",
      label: `node ${script} --fast`,
      key: `exec - node ${script} --fast`,
      weight: 3,
      taskId: "t-one",
    });
    const stop = new AbortController();
    const waiting = work
      .enter(
        {
          kind: "check",
          label: "check suite",
          key: "f check suite",
          weight: 2,
        },
        stop.signal,
      )
      .catch(() => undefined);

    const [body, answer] = await pool(port);
    expect(answer).toMatchObject({ present: true, size: 4, inUse: 3 });
    expect(answer.holders).toMatchObject([
      { kind: "exec", label: "node <path> --fast", units: 3, taskId: "t-one" },
    ]);
    expect(answer.waiters).toMatchObject([
      { kind: "check", label: "check suite", units: 2 },
    ]);
    expect(body).not.toContain(home);
    expect(body).not.toContain("pid");
    expect(answer.history).toBeUndefined();

    stop.abort(new Error("stopped"));
    await waiting;
    held.done({ wallMs: 10, exitCode: 0 });
    const [historyBody, after] = await pool(port, "?history=1");
    expect(after.holders).toEqual([]);
    expect(after.history).toMatchObject([
      { key: "exec - node <path> --fast", kind: "exec", runs: 1 },
    ]);
    expect(historyBody).not.toContain(home);
  });

  it("says why a command was let through, without the folder in the other's words", async () => {
    const { home, port } = await served();
    // The heavy command asked 61 s ago, past the pass limit.
    let now = Date.now() - 61_000;
    const work = WorkPool.open(
      { OFS_HOME: home },
      {
        settings: { units: 4, size: "fixed", weights: "declared" },
        timing: { pollMs: 5, staleMs: 600_000, now: () => now },
      },
    );
    ends.push(() => work.close());
    const times = { suite: 200_000, light: 9_000 };
    for (const [label, wallMs] of Object.entries(times))
      for (let run = 0; run < 3; run += 1)
        (await work.enter(ask(label, 1))).done({ wallMs, exitCode: 0 });
    const suite = await work.enter(ask("suite", 3));
    const stop = new AbortController();
    const heavy = work
      .enter(ask(`node ${home}/all.mjs`, "all"), stop.signal)
      .catch(() => undefined);
    now += 61_000;
    const light = await work.enter(ask("light", 1));

    const [body, answer] = await pool(port);
    expect(answer.holders).toContainEqual(
      expect.objectContaining({
        label: "light",
        wentBefore: {
          label: "node <path>",
          longestMs: 9_000,
          startsInMs: 139_000,
        },
      }),
    );
    expect(body).not.toContain(home);
    stop.abort(new Error("stopped"));
    await heavy;
    light.done();
    suite.done();
  });
});

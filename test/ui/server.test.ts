/**
 * The control room's HTTP server over the fixture home: routes, the read-only surface (GET only,
 * 405 with Allow), the Host check, blob ids and paths, security headers, no CORS, loopback only,
 * and the live stream.
 */
import { readdirSync } from "node:fs";
import { get } from "node:http";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { connect } from "node:net";
import { z } from "zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rootRunId } from "../../src/exec/ids.js";
import { Store } from "../../src/exec/store.js";
import type {
  EventsPageResponse,
  OverviewResponse,
  TaskResponse,
  TasksResponse,
} from "../../src/ui/server/api-types.js";
import { UiPortBusyError } from "../../src/ui/server/loopback.js";
import { DEFAULT_UI_PORT } from "../../src/ui/server/port.js";
import { ReadHome } from "../../src/runtime/read.js";
import { MARKUP_SCRIPT } from "../../src/ui/fixture/make-fixture-home.js";
import {
  http,
  json,
  makeFixture,
  serve,
  startUiServer,
  PAGE_ROOT,
  type Fixture,
  type Running,
  idOf,
  itemAt,
  FIXTURE_HOOK_MS,
} from "./helpers.js";

let fixture: Fixture;
let ui: Running;
let port: number;

beforeAll(async () => {
  fixture = await makeFixture();
  ui = await serve(fixture);
  port = ui.server.port;
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

const task = (role: string) => idOf(fixture.manifest.tasks, role);
const gate = (role: string) => idOf(fixture.manifest.gates, role);

describe("routes", () => {
  it("overview: the gates that need a person (oldest first), failed tasks, factory cards, slots", async () => {
    const o = await json<OverviewResponse>(port, "/api/overview");
    expect(o.now).toBe("2026-03-08T15:00:00.000Z");
    expect(o.gates.map((g) => g.id)).toEqual([
      gate("waitingShip"),
      gate("proofWaitingPublish"),
      gate("docsWaitingPlan"),
    ]);
    expect(o.gates[0]?.answerCommands).toEqual([
      `ofs answer ${gate("waitingShip")} approve`,
      `ofs answer ${gate("waitingShip")} reject`,
    ]);
    expect(o.failed.map((f) => f.id)).toEqual([task("failed")]);
    expect(
      o.factories.map((f) => [f.name, f.counts, f.openGates, f.repositories]),
    ).toEqual([
      [
        "storefront",
        {
          queued: 1,
          running: 1,
          waiting_gate: 1,
          waiting_retry: 0,
          completed: 3,
          failed: 1,
          cancelled: 1,
        },
        1,
        ["example-org/storefront"],
      ],
      [
        "docs-site",
        {
          queued: 0,
          running: 0,
          waiting_gate: 2,
          waiting_retry: 0,
          completed: 2,
          failed: 0,
          cancelled: 0,
        },
        2,
        ["example-org/docs"],
      ],
      // Registered, never run: a card with no task at all.
      [
        "release-train",
        {
          queued: 0,
          running: 0,
          waiting_gate: 0,
          waiting_retry: 0,
          completed: 0,
          failed: 0,
          cancelled: 0,
        },
        0,
        ["example-org/platform"],
      ],
    ]);
    expect(o.registered).toBe(3);
    expect(o.factories[0]?.cost.today).toEqual({
      usd: 0.096,
      reported: 3,
      estimatedUsd: null,
      estimated: 0,
      notReported: 0,
      inputTokens: 10000,
      outputTokens: 1110,
    });
    expect(o.machine).toEqual({ slotsUsed: 0, limit: 2, runtimeAlive: false });
    expect(o.queued).toBe(1);
    expect(o.problems).toEqual([]);
  });

  it("tasks: every task with its row numbers; filters by factory and status; bad filters are refused", async () => {
    const all = await json<TasksResponse>(port, "/api/tasks");
    expect(all.tasks).toHaveLength(12);
    const waiting = task("waiting");
    const row = all.tasks.find((t) => t.id === waiting);
    const header = await json<TaskResponse>(port, `/api/task/${waiting}`);
    expect(row?.factoryDigest).toBeDefined();
    expect(row?.factoryDigest).toBe(header.task.factoryDigest);
    expect(row?.holds).toEqual(header.task.holds);
    expect(row?.cost).toEqual(header.task.cost);
    const kickback = all.tasks.find((t) => t.id === task("kickback"));
    expect(kickback).toMatchObject({
      status: "completed",
      rework: 1,
      title: "Show the delivery estimate on the cart page",
    });
    // The task's page has the same count, beside the visits of each stage.
    const page = await json<TaskResponse>(
      port,
      `/api/task/${task("kickback")}`,
    );
    expect(page.task.rework).toBe(1);
    expect(page.task.visits).toMatchObject({ plan: 2, implement: 2 });
    const queued = all.tasks.find((t) => t.id === task("queued"));
    expect(queued?.cost).toEqual({
      usd: null,
      reported: 0,
      estimatedUsd: null,
      estimated: 0,
      notReported: 0,
      inputTokens: null,
      outputTokens: null,
    });
    // The list carries no prompt, reply or check output.
    expect(JSON.stringify(all)).not.toContain("ofs-result");
    const failed = await json<TasksResponse>(port, "/api/tasks?status=failed");
    expect(failed.tasks.map((t) => t.id)).toEqual([task("failed")]);
    const docs = await json<TasksResponse>(
      port,
      `/api/tasks?factory=${fixture.manifest.factories.docs.id}`,
    );
    expect(docs.tasks).toHaveLength(4);
    expect((await http(port, "/api/tasks?status=nonsense")).status).toBe(400);
    expect((await http(port, "/api/tasks?factory=nope-00000000")).status).toBe(
      404,
    );
  });
});

describe("routes", () => {
  it("task: header, events in pages, one event by id, text on demand; the list payload holds previews only", async () => {
    const id = task("waiting");
    const t = await json<TaskResponse>(port, `/api/task/${id}`);
    expect(t.task.status).toBe("waiting_gate");
    expect(t.task.openGates.map((g) => g.id)).toEqual([gate("waitingShip")]);
    const page1 = await json<EventsPageResponse>(
      port,
      `/api/task/${id}/events?limit=10`,
    );
    expect(page1.events).toHaveLength(10);
    expect(page1.done).toBe(false);
    const rest = await json<EventsPageResponse>(
      port,
      `/api/task/${id}/events?after=${page1.next}`,
    );
    expect(rest.done).toBe(true);
    expect(page1.events.length + rest.events.length).toBe(t.task.eventCount);
    const turn = rest.events.find(
      (e) => e.type === "turn.completed" && e.stage === "implement",
    );
    if (turn === undefined) throw new Error("no implement turn on the page");
    const { reply } = z
      .object({
        reply: z.object({
          $text: z.literal(true),
          preview: z.string(),
          sha256: z.string(),
          size: z.number(),
        }),
      })
      .parse(turn.payload);
    expect(reply.$text).toBe(true);
    expect(reply.preview.length).toBeLessThanOrEqual(161);
    expect(JSON.stringify(turn.payload)).not.toContain('"text"');
    const text = await http(
      port,
      `/api/task/${id}/text/${turn.id}?path=payload.reply`,
    );
    expect(text.status).toBe(200);
    expect(text.headers["content-type"]).toBe("text/plain; charset=utf-8");
    expect(text.body).toContain(MARKUP_SCRIPT);
    const one = await json<{ seq: number; event: { id: string } }>(
      port,
      `/api/task/${id}/event/${turn.id}`,
    );
    expect(one.event.id).toBe(turn.id);
    expect(
      (
        await http(
          port,
          `/api/task/${id}/text/${turn.id}?path=payload.reply/../../x`,
        )
      ).status,
    ).toBe(400);
    expect(
      (await http(port, `/api/task/${id}/event/${task("failed")}`)).status,
    ).toBe(400);
    expect((await http(port, `/api/task/t-zzzzzz`)).status).toBe(404);
    expect((await http(port, `/api/task/not-a-task`)).status).toBe(400);
  });

  it("task: the turn in flight, while the task runs and nothing runs it; the task list is unchanged", async () => {
    // The fixture's running task died mid-turn: a `turn.started` with no answer after it.
    const running = await json<TaskResponse>(
      port,
      `/api/task/${task("running")}`,
    );
    expect(running.task.status).toBe("running");
    const turn = running.task.turnInProgress;
    expect(turn).toMatchObject({
      kind: "stage",
      stage: "implement",
      worker: "implementer",
      attempt: 1,
      visit: 1,
    });
    expect(turn?.sessionKey).toBe(`${task("running")}:implementer`);
    expect(turn?.adapter).toEqual(expect.any(String));
    expect(turn?.model).toEqual(expect.any(String));
    // No `ofs start` process holds the lock on the fixture home: it was started, nothing runs it.
    expect(turn?.runtimeAlive).toBe(false);
    expect(Date.parse(turn?.startedAt ?? "")).toBeLessThanOrEqual(
      Date.parse(running.now),
    );
    // A task whose turns all answered, and one that never ran, have none.
    expect(
      (await json<TaskResponse>(port, `/api/task/${task("waiting")}`)).task
        .turnInProgress,
    ).toBeUndefined();
    expect(
      (await json<TaskResponse>(port, `/api/task/${task("completed")}`)).task
        .turnInProgress,
    ).toBeUndefined();
    expect(
      (await json<TaskResponse>(port, `/api/task/${task("queued")}`)).task
        .turnInProgress,
    ).toBeUndefined();
    // The task list says nothing about it: its "In status" cell is the status change, as before.
    const list = await json<TasksResponse>(port, "/api/tasks");
    const row = list.tasks.find((t) => t.id === task("running"));
    expect(row).not.toHaveProperty("turnInProgress");
    expect(row?.statusSince).toBe(running.task.statusSince);
  });

  it("tasks: when each finished, and whether a runtime process is alive", async () => {
    const all = await json<TasksResponse>(port, "/api/tasks");
    // No `ofs start` process holds the lock on the fixture home.
    expect(all.runtimeAlive).toBe(false);
    expect(all.definitions.rework).toContain("how often a task was sent back");
    const finished = all.tasks.find((t) => t.id === task("completed"));
    // A finished task's terminal event is the one that set its current status.
    expect(finished?.finishedAt).toBe(finished?.statusSince);
    expect(Date.parse(finished?.finishedAt ?? "")).toBeGreaterThan(0);
    for (const row of all.tasks) {
      const over = ["completed", "failed", "cancelled"].includes(row.status);
      expect(row.finishedAt === undefined, `${row.id} (${row.status})`).toBe(
        !over,
      );
    }
  });
});

describe("routes", () => {
  it("task: one row per stage visit, with who ran it, its checks, its cost and the event to scroll to", async () => {
    const kickback = (
      await json<TaskResponse>(port, `/api/task/${task("kickback")}`)
    ).task;
    // The task went round: plan and implement were each entered twice, in the order it made them.
    expect(kickback.stageVisits.map((v) => [v.stage, v.visit])).toEqual([
      ["plan", 1],
      ["implement", 1],
      ["plan", 2],
      ["implement", 2],
      ["report", 1],
    ]);
    const first = kickback.stageVisits[0];
    expect(first?.worker).toBe("planner");
    expect(first?.adapter).toEqual(expect.any(String));
    expect(first?.model).toEqual(expect.any(String));
    // The link target is the `stage.started` event of that visit.
    expect(first?.eventId).toMatch(/^e-/);
    expect(first?.turns).toBeGreaterThan(0);
    const withCheck = kickback.stageVisits.find((v) => v.checks.length > 0);
    expect(withCheck?.checks[0]).toMatchObject({
      name: "change-file",
      passed: true,
      failedBefore: false,
    });
    // A failed task whose check never passed: the final result is the failure.
    const failed = (
      await json<TaskResponse>(port, `/api/task/${task("failed")}`)
    ).task;
    const check = failed.stageVisits
      .flatMap((v) => v.checks)
      .find((c) => c.name === "change-file");
    expect(check).toMatchObject({ passed: false });
    expect(check?.runs).toBe(3);
    // A task that has entered no stage has no rows at all.
    expect(
      (await json<TaskResponse>(port, `/api/task/${task("queued")}`)).task
        .stageVisits,
    ).toEqual([]);
  });

  it("task: a review stage names the reviewer the review policy chose", async () => {
    const proof = (await json<TaskResponse>(port, `/api/task/${task("proof")}`))
      .task;
    const review = proof.stageVisits.find((v) => v.stage === "review");
    expect(review?.reviewer).toMatchObject({
      adapter: "codex",
      model: "fixture-reviewer",
    });
    expect(review?.reviewer?.independence).toBe("different-family");
    // The turn ran on the chosen reviewer, not on the role's first mapping by chance.
    expect(review?.model).toBe("fixture-reviewer");
  });

  it("shows an unknown event type and a newer schemaVersion as they are, never drops them", async () => {
    const page = await json<EventsPageResponse>(
      port,
      `/api/task/${task("completed")}/events`,
    );
    const unknown = page.events.find(
      (e) => e.id === fixture.manifest.injected.unknownType,
    );
    const newer = page.events.find(
      (e) => e.id === fixture.manifest.injected.newerSchema,
    );
    expect(unknown).toMatchObject({
      type: "deploy.announced",
      schemaVersion: 1,
    });
    expect(newer).toMatchObject({ type: "stage.ended", schemaVersion: 2 });
  });

  it("serves the page and its files, and nothing else", async () => {
    const page = await http(port, "/");
    expect(page.status).toBe(200);
    expect(page.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect((await http(port, "/app.css")).headers["content-type"]).toBe(
      "text/css; charset=utf-8",
    );
    expect((await http(port, "/favicon.ico")).headers["content-type"]).toBe(
      "image/svg+xml",
    );
    for (const path of [
      "/../package.json",
      "/%2e%2e/package.json",
      "/index.html.bak",
      "/app.CSS",
      "/.env",
      "/api/nothing",
    ]) {
      expect((await http(port, path)).status, path).toBe(404);
    }
  });
});

describe("read-only surface", () => {
  it("answers only GET; every other method gets 405 with Allow: GET", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      for (const path of [
        "/",
        "/api/overview",
        `/api/task/${task("waiting")}`,
        "/api/live",
      ]) {
        const r = await http(port, path, { method });
        expect(r.status, `${method} ${path}`).toBe(405);
        expect(r.headers["allow"]).toBe("GET");
      }
    }
  });

  it("refuses with 403 any Host but 127.0.0.1, localhost or [::1] on its own port", async () => {
    for (const host of [
      `127.0.0.1:${port}`,
      `localhost:${port}`,
      `[::1]:${port}`,
    ])
      expect((await http(port, "/api/overview", { host })).status, host).toBe(
        200,
      );
    for (const host of [
      "evil.example",
      `evil.example:${port}`,
      `127.0.0.1:${port + 1}`,
      "127.0.0.1",
      `localhost.evil.example:${port}`,
      `0.0.0.0:${port}`,
      "",
    ]) {
      expect((await http(port, "/api/overview", { host })).status, host).toBe(
        403,
      );
    }
  });

  it("sends the security headers on pages, data and errors, and no CORS header", async () => {
    for (const path of ["/", "/api/overview", "/api/nothing"]) {
      const r = await http(port, path, {
        headers: { Origin: "http://evil.example" },
      });
      const csp = String(r.headers["content-security-policy"]);
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).not.toContain("unsafe-inline");
      expect(r.headers["x-content-type-options"]).toBe("nosniff");
      expect(r.headers["referrer-policy"]).toBe("no-referrer");
      expect(r.headers["cross-origin-resource-policy"]).toBe("same-origin");
      expect(
        Object.keys(r.headers).filter((h) => h.startsWith("access-control-")),
      ).toEqual([]);
    }
  });
});

describe("blobs", () => {
  const docsBlobs = () => {
    const dir = join(
      fixture.manifest.home,
      "factories",
      fixture.manifest.factories.docs.id,
      "blobs",
    );
    return { dir, names: readdirSync(dir) };
  };

  it("serves a blob by its SHA-256 as plain text, in pages", async () => {
    const { names } = docsBlobs();
    const sha = itemAt(names, 0);
    const id = fixture.manifest.factories.docs.id;
    const whole = await http(port, `/api/blob/${id}/${sha}`);
    expect(whole.status).toBe(200);
    expect(whole.headers["content-type"]).toBe("text/plain; charset=utf-8");
    const total = Number(whole.headers["x-total-size"]);
    expect(total).toBeGreaterThan(2048);
    const first = await http(port, `/api/blob/${id}/${sha}?limit=1000`);
    expect(first.body.length).toBeLessThanOrEqual(1000);
    const next = Number(first.headers["x-next-offset"]);
    const second = await http(port, `/api/blob/${id}/${sha}?offset=${next}`);
    expect(first.body + second.body).toBe(whole.body);
  });

  it("refuses ids that are not 64 lowercase hex characters, and paths that leave the blob folder", async () => {
    const id = fixture.manifest.factories.docs.id;
    const sha = itemAt(docsBlobs().names, 0);
    for (const bad of [
      "..%2f..%2fstate.db",
      "..",
      sha.toUpperCase(),
      sha.slice(1),
      `${sha}0`,
      "g".repeat(64),
      `${sha.slice(0, 63)}%2f`,
    ]) {
      expect(
        (await http(port, `/api/blob/${id}/${bad}`)).status,
        bad,
      ).toBeGreaterThanOrEqual(400);
      expect(
        (await http(port, `/api/blob/${id}/${bad}`)).status,
        bad,
      ).toBeLessThan(500);
    }
    expect((await http(port, `/api/blob/${id}/${"0".repeat(64)}`)).status).toBe(
      404,
    );
    expect((await http(port, `/api/blob/../${sha}`)).status).toBe(404);
    expect((await http(port, `/api/blob/nope-00000000/${sha}`)).status).toBe(
      404,
    );
  });
});

describe("binding", () => {
  it("listens on loopback only", () => {
    const addresses = ui.server.addresses();
    expect(addresses.length).toBeGreaterThanOrEqual(1);
    for (const a of addresses)
      expect(["127.0.0.1", "::1"]).toContain(a.address);
  });

  it("refuses connections on a non-loopback interface of this machine", async () => {
    const outside = Object.values(networkInterfaces())
      .flat()
      .find((i) => i && !i.internal && i.family === "IPv4");
    if (!outside) return; // No such interface here: nothing to connect to.
    const result = await new Promise<string>((resolveResult) => {
      const socket = connect({ host: outside.address, port });
      socket.once("connect", () => {
        socket.destroy();
        resolveResult("connected");
      });
      socket.once("error", (e: NodeJS.ErrnoException) =>
        resolveResult(e.code ?? "error"),
      );
    });
    expect(result).not.toBe("connected");
  });

  it("names --port when the port is taken; the default port is 7419", async () => {
    expect(DEFAULT_UI_PORT).toBe(7419);
    const home = new ReadHome({ env: fixture.env });
    try {
      await expect(
        startUiServer({ home, port, webRoot: PAGE_ROOT }),
      ).rejects.toThrow(UiPortBusyError);
      await expect(
        startUiServer({ home, port, webRoot: PAGE_ROOT }),
      ).rejects.toThrow(/--port/);
    } finally {
      home.close();
    }
  });
});

describe("live stream", () => {
  it("delivers an event a writer appends within 2 s", async () => {
    const entry = ui.home.factories().find((f) => f.name === "storefront");
    if (!entry) throw new Error("storefront");
    const received: string[] = [];
    let start = 0;
    const done = new Promise<number>((resolveDone, reject) => {
      const req = get(
        {
          host: "127.0.0.1",
          port,
          path: "/api/live",
          headers: { Accept: "text/event-stream" },
        },
        (res) => {
          expect(res.headers["content-type"]).toContain("text/event-stream");
          res.setEncoding("utf8");
          res.on("data", (chunk: string) => {
            received.push(chunk);
            if (chunk.includes("event: hello") && start === 0) {
              const writer = Store.open(
                { name: entry.name, root: entry.path },
                { env: fixture.env },
              );
              try {
                start = Date.now();
                writer.append(
                  task("queued"),
                  [
                    {
                      type: "deploy.announced",
                      payload: { note: "appended by the test" },
                    } as never,
                  ],
                  { runId: rootRunId(task("queued")) },
                );
              } finally {
                writer.close();
              }
            }
            if (
              received.join("").includes("event: append") &&
              received.join("").includes("deploy.announced")
            ) {
              const ms = Date.now() - start;
              req.destroy();
              resolveDone(ms);
            }
          });
        },
      );
      req.on("error", (e) => (start ? undefined : reject(e)));
      setTimeout(
        () => reject(new Error(`no append within 5 s: ${received.join("")}`)),
        5000,
      );
    });
    expect(await done).toBeLessThan(2000);
  });
});

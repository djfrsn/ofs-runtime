/**
 * How the control room's page learns of a trigger's poll (docs/ui.md, "Triggers"): the live
 * stream announces a poll recorded in a factory's poll log, also one that wrote no event, and
 * with no new poll it announces nothing and reads one number per factory and check.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PollRecord } from "../../src/exec/poll-types.js";
import { Store } from "../../src/exec/store.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import type { AutomationsResponse } from "../../src/ui/server/api/automations-types.js";
import { homeEnv } from "../mcp/helpers.js";
import { makeRepo, useTemp, writeFactory } from "../runtime/helpers.js";
import { http, json, PAGE_ROOT, startUiServer } from "./helpers.js";

const temp = useTemp();
const NOW = Date.parse("2026-03-04T10:00:00Z");
const KEEP = { keep: { days: 30, polls: 50 } };

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();
});

/** A poll at `minute` that listed nothing new, or failed with `reason`. */
function poll(minute: number, reason?: string): PollRecord {
  const record: PollRecord = {
    automation: "inbox",
    at: new Date(NOW + minute * 60_000).toISOString(),
    result: reason === undefined ? "ok" : "failed",
    exitCode: reason === undefined ? 0 : 3,
    items: 0,
    new: 0,
    started: [],
    held: [],
    refused: [],
  };
  if (reason !== undefined) record.reason = reason;
  return record;
}

/** A control room over a factory with one poll trigger, a writer of its store, and its stream. */
async function open() {
  const env = homeEnv(temp("home"));
  const repo = makeRepo(
    join(temp("app"), "demo-app"),
    "git@github.com:example/demo-app.git",
  );
  const dir = writeFactory(temp("factory"), {
    name: "trigger-factory",
    repositories: [{ owner: "example", name: "demo-app" }],
  });
  mkdirSync(join(dir, "automations", "inbox"), { recursive: true });
  writeFileSync(
    join(dir, "automations", "inbox", "automation.md"),
    `---\ntriggers:\n  - provider: schedule\n    event: cron_fired\n    schedule:\n      cron: "*/5 * * * *"\nx-ofs:\n  poll:\n    run: node list.mjs\n---\nWork on an item.\n`,
  );
  const { factory } = await registerFactory(dir, {
    env,
    checkouts: { "example/demo-app": repo },
  });
  const now = () => NOW;
  const writer = Store.open(
    { name: factory.name, root: factory.path },
    { env, now },
  );
  cleanups.push(() => writer.close());
  writer.recordPoll(poll(0), KEEP);

  const home = new ReadHome({ env, now });
  cleanups.push(() => home.close());
  const server = await startUiServer({
    home,
    port: 0,
    webRoot: PAGE_ROOT,
    now,
    offsetMinutes: () => 0,
    pollMs: 20,
  });
  cleanups.push(() => server.close());

  const { port } = server;
  const stream = { text: "" };
  const req = get({ host: "127.0.0.1", port, path: "/api/live" }, (res) => {
    res.setEncoding("utf8");
    res.on("data", (chunk: string) => {
      stream.text += chunk;
    });
  });
  // The test ends the stream itself.
  req.on("error", () => undefined);
  cleanups.push(() => {
    req.destroy();
  });
  await vi.waitFor(() => expect(stream.text).toContain("event: hello"));
  const automation = async () =>
    (
      await json<AutomationsResponse>(
        port,
        `/api/factory/${factory.id}/automations`,
      )
    ).automations[0];
  return { automation, factory, home, port, stream, writer };
}

it("tells of every event of a burst, over as many checks as it takes, each once and in order", async () => {
  const { stream, writer } = await open();
  const burst = Array.from({ length: 1100 }, (_, at) => ({
    type: "task.renamed" as const,
    payload: { name: `Name ${at}`, by: "sam", channel: "cli" },
  }));
  const written = writer.append("t-burst1", burst, { runId: "r-burst1" });
  expect(written).toHaveLength(1100);
  const told = () =>
    [...stream.text.matchAll(/event: append\ndata: .*?"seq":(\d+)/g)].map(
      ([, seq]) => Number(seq),
    );
  await vi.waitFor(() => expect(told()).toHaveLength(1100), 5000);
  expect(told()).toEqual(Array.from(burst, (_, at) => at + 1));
});

function announced(text: string): number {
  return text.split("event: polls\n").length - 1;
}

describe("the live stream announces a trigger's poll", () => {
  it("a poll that started no task is announced with its factory, and the automation then has it (AC1)", async () => {
    const { automation, factory, stream, writer } = await open();
    writer.recordPoll(poll(5), KEEP);
    await vi.waitFor(() => expect(announced(stream.text)).toBe(1), 5000);
    expect(stream.text).toContain(
      `event: polls\ndata: ${JSON.stringify({ factoryId: factory.id })}\n\n`,
    );
    expect(stream.text).not.toContain("event: append");
    expect(await automation()).toMatchObject({
      lastPoll: { at: "2026-03-04T10:05:00.000Z", result: "ok" },
      failedInRow: 0,
    });
  });

  it("failed polls are announced, and the automation then has the reason and how many failed in a row (AC2)", async () => {
    const { automation, stream, writer } = await open();
    writer.recordPoll(poll(5, "exit 3"), KEEP);
    await vi.waitFor(() => expect(announced(stream.text)).toBe(1), 5000);
    writer.recordPoll(poll(10, "exit 3 again"), KEEP);
    await vi.waitFor(() => expect(announced(stream.text)).toBe(2), 5000);
    expect(await automation()).toMatchObject({
      lastPoll: { result: "failed", reason: "exit 3 again" },
      failedInRow: 2,
      failedInRowAtLeast: false,
    });
  });

  it("with no new poll nothing is announced, and a check reads no poll and no event (AC3)", async () => {
    const { stream } = await open();
    const check = vi.spyOn(Store.prototype, "maxPollSeq");
    const reads = [
      vi.spyOn(Store.prototype, "polls"),
      vi.spyOn(Store.prototype, "recentPolls"),
      vi.spyOn(Store.prototype, "failedInRow"),
      vi.spyOn(Store.prototype, "rawEvents"),
    ];
    await vi.waitFor(
      () => expect(check.mock.calls.length).toBeGreaterThan(5),
      5000,
    );
    expect(announced(stream.text)).toBe(0);
    for (const read of reads) expect(read).not.toHaveBeenCalled();
  });

  it("the stream answers GET only, from a store opened read-only (AC4)", async () => {
    const { factory, home, port } = await open();
    for (const path of [
      "/api/live",
      `/api/factory/${factory.id}/automations`,
    ]) {
      const post = await http(port, path, { method: "POST" });
      expect(post.status).toBe(405);
      expect(post.headers["allow"]).toBe("GET");
    }
    const store = home.store(factory);
    expect(store.readOnly).toBe(true);
    expect(() => store.recordPoll(poll(5), KEEP)).toThrow();
  });
});

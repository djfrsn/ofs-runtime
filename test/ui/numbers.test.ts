/**
 * `GET /api/numbers` over the fixture home: what it answers for each range, scope and split, that
 * it refuses anything else, and that it is a GET-only route like every other.
 */
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NUMBER_DEFINITIONS } from "../../src/numbers/index.js";
import type { NumbersResponse } from "../../src/ui/server/api-types.js";
import {
  http,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
  idOf,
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
const numbers = (query = "") =>
  json<NumbersResponse>(port, `/api/numbers${query}`);

describe("GET /api/numbers", () => {
  it("defaults to the last 7 days of every factory, with no split", async () => {
    const n = await numbers();
    expect(n.now).toBe("2026-03-08T15:00:00.000Z");
    expect(n.range).toEqual({
      kind: "7d",
      label: "7 days",
      from: "2026-03-02T00:00:00.000Z",
      to: "2026-03-08T15:00:00.000Z",
    });
    expect(n.split).toBe("none");
    expect(n.factory).toBeUndefined();
    expect(n.factories.map((f) => f.name)).toEqual([
      "storefront",
      "docs-site",
      "release-train",
    ]);
    expect(n.tasks).toBe(7);
    expect(n.finishedEver).toBe(7);
    expect(n.groups).toEqual([]);
    expect(n.total.completed.value).toBe(5);
    expect(n.total.failed.tasks).toEqual([task("failed")]);
    expect(n.total.cancelled.tasks).toEqual([task("cancelled")]);
    expect(n.total.cost.sum.value).toBe(0.7313);
    expect(n.total.cost.turnsNotReported.value).toBe(9);
    expect(n.total.interventions.gateAnswers.count.value).toBe(8);
    expect(n.total.interventions.gateAnswersPerson.count.tasks).toEqual([
      task("completed"),
    ]);
    // Four of the seven that ended: the failed, the cancelled and the retried one count against it.
    expect(n.total.clean.share.value).toBe(4 / 7);
    expect(n.total.clean.of).toBe(7);
    expect(n.total.timeToCompletion.p90.value).toBe(16_230_000);
    expect(n.total.rework.failedChecks.map((c) => c.name)).toEqual([
      "change-file",
    ]);
    expect(n.denials.map((d) => d.value)).toEqual([3, 3]);
  });
});

describe("GET /api/numbers, how often the factory needed a hand", () => {
  it("says how often the factory needed a hand, and gives it by day", async () => {
    const factory = fixture.manifest.factories.storefront.id;
    for (const query of ["", `?factory=${factory}`]) {
      const n = await numbers(query);
      const { hands, changesOfMind, notes, workBetweenInterrupts } = n.total;
      expect(hands?.count).toEqual({ value: 1, tasks: [task("retried")] });
      // The answer that sent the work back, and the cancel.
      expect(changesOfMind?.count).toEqual({
        value: 2,
        tasks: [task("cancelled"), task("kickback")].toSorted(),
      });
      expect(n.total.handKinds).toEqual([
        { name: "retried", value: 1, tasks: [task("retried")] },
      ]);
      expect(n.total.mindKinds?.map((kind) => kind.name)).toEqual([
        "cancelled",
        "rework",
      ]);
      expect(notes?.count.value).toBe(0);
      expect(workBetweenInterrupts?.failed.tasks).toEqual([task("failed")]);
      expect(workBetweenInterrupts?.assisted.tasks).toEqual([task("retried")]);
      // One failed task and one that had a hand.
      expect(workBetweenInterrupts?.mean.value).toBe(n.tasks / 2);
      expect(n.days).toHaveLength(7);
      expect(n.days?.[0]?.day).toBe("2026-03-02");
      expect(n.days?.reduce((sum, day) => sum + day.tasks, 0)).toBe(n.tasks);
      // Nothing ended on the last day of the range.
      expect(n.days?.[6]).toEqual({
        day: "2026-03-08",
        tasks: 0,
        completed: 0,
        failed: 0,
        cancelled: 0,
        withHand: 0,
        hands: 0,
        changesOfMind: 0,
        clean: null,
        cleanWeek: n.total.clean.share.value,
        workBetweenInterrupts: null,
      });
    }
  });
});

describe("GET /api/numbers", () => {
  it("sends one line per number, exactly as src/numbers computes it", async () => {
    const n = await numbers();
    expect(n.definitions).toEqual({ ...NUMBER_DEFINITIONS });
    for (const key of [
      "hands",
      "handKinds",
      "changesOfMind",
      "mindKinds",
      "notes",
      "workBetweenInterrupts",
      "interruptsFailed",
      "interruptsAssisted",
      "days",
      "range",
      "scope",
      "split",
      "completed",
      "costSum",
      "clean",
      "ttcP90",
      "denials",
    ]) {
      expect(n.definitions[key], key).toBeTypeOf("string");
    }
  });

  it("says so when nothing finished in the range, and shows no number as a zero", async () => {
    const today = await numbers("?range=today");
    expect(today.range.kind).toBe("today");
    expect(today.tasks).toBe(0);
    // Nothing finished today, but seven tasks have finished in all: the page says to widen the range.
    expect(today.finishedEver).toBe(7);
    expect(today.total.cost.sum.value).toBeNull();
    expect(today.total.clean.share.value).toBeNull();
    expect(today.total.timeToCompletion.median.value).toBeNull();
  });

  it("offers the next wider range that has something, and only for a range that has nothing", async () => {
    const today = await numbers("?range=today");
    expect(today.wider).toEqual({ kind: "7d", label: "7 days", tasks: 7 });
    // A range that has tasks offers none: there is nothing to widen to.
    expect((await numbers("?range=7d")).wider).toBeUndefined();
    // The offer keeps the scope it was asked in.
    const release = await numbers(
      `?range=today&factory=${fixture.manifest.factories.release.id}`,
    );
    expect(release.wider).toBeUndefined();
    expect(release.finished).toBeUndefined();
  });

  it("sends the same numbers over the period before the range, and none before all time", async () => {
    // Before today is yesterday, the whole of it: two tasks completed then, both run by codex.
    const today = await numbers("?range=today&split=adapter");
    const before = today.previous;
    expect(before?.from).toBe("2026-03-07T00:00:00.000Z");
    expect(before?.to).toBe("2026-03-07T23:59:59.999Z");
    expect(before?.tasks).toBe(2);
    expect(before?.total.completed.value).toBe(2);
    expect(before?.total.failed.value).toBe(0);
    expect(before?.total.clean.share.value).toBe(1);
    expect(before?.total.timeToCompletion.median.value).toBe(51_000);
    // It is of all its tasks together, whatever the split, and names what was refused in it.
    expect(before).not.toHaveProperty("groups");
    expect(before?.denials).toEqual([]);
    // No task is counted in both: those of yesterday are among the seven of the week.
    const week = await numbers("?range=7d");
    expect(week.total.completed.tasks).toEqual(
      expect.arrayContaining(before?.total.completed.tasks ?? ["none"]),
    );
    // Nothing finished in the seven days before the week, which is a count of none, not no answer.
    expect(week.previous?.tasks).toBe(0);
    expect(week.previous?.total.completed.value).toBe(0);
    expect(week.previous?.total.timeToCompletion.median.value).toBeNull();
    expect(week.previous?.denials).toEqual([]);
    // Its days, one for each day of the range.
    expect(week.previous?.days).toHaveLength(week.days?.length ?? 0);
    expect(week.previous?.days?.[0]?.day).toBe("2026-02-23");
    expect((await numbers("?range=all")).previous).toBeUndefined();
  });

  it("has a range of 90 days, compared with the 90 days before it", async () => {
    const n = await numbers("?range=90d");
    expect(n.range).toEqual({
      kind: "90d",
      label: "90 days",
      from: "2025-12-09T00:00:00.000Z",
      to: "2026-03-08T15:00:00.000Z",
    });
    expect(n.tasks).toBe(7);
    expect(n.previous?.from).toBe("2025-09-10T00:00:00.000Z");
    expect(n.previous?.to).toBe("2025-12-08T23:59:59.999Z");
    expect(n.previous?.tasks).toBe(0);
  });

  it("“all” is all time, with the dates of the first and the last task that finished, never 1970", async () => {
    const all = await numbers("?range=all");
    expect(all.range.allTime).toBe(true);
    expect(all.finished?.first.slice(0, 10)).toBe("2026-03-02");
    expect(all.finished?.last.slice(0, 10)).toBe("2026-03-07");
    // The window itself still starts at the epoch; the page shows the dates above instead.
    expect(all.range.from).toBe("1970-01-01T00:00:00.000Z");
    expect((await numbers("?range=7d")).range.allTime).toBeUndefined();
  });

  it("groups permission denials by the class of the request, with the commands as examples", async () => {
    const n = await numbers("?range=all");
    expect(n.denials.map((d) => d.name)).toEqual(["echo", "rm"]);
    for (const denial of n.denials) {
      // One line per row: the class, never the whole command and never a path of this machine.
      expect(denial.name).not.toContain("\n");
      expect(denial.name).not.toContain("/");
      expect(denial.examples.length).toBeGreaterThan(0);
      expect(denial.examples.length).toBeLessThanOrEqual(3);
      for (const example of denial.examples)
        expect(example.length).toBeLessThanOrEqual(300);
    }
    expect(n.denials.find((d) => d.name === "rm")?.examples).toEqual([
      "rm -rf build && npm run build",
    ]);
  });
});

describe("GET /api/numbers", () => {
  it("narrows to the tasks of one worker, the period before included, and names the workers there are", async () => {
    const all = await numbers("?range=all&split=worker");
    const workers = all.groups
      .map((group) => group.key)
      .filter((key) => key !== "not recorded");
    // Of every task of the scope, finished or not, in the order of the names.
    expect(all.workers).toEqual(expect.arrayContaining(workers));
    expect(all.workers).toEqual(all.workers?.toSorted());
    expect(all.worker).toBeUndefined();
    const [name] = workers;
    if (name === undefined) throw new Error("the fixture has a worker");
    const group = all.groups.find((one) => one.key === name);
    const one = await numbers(`?range=all&worker=${encodeURIComponent(name)}`);
    expect(one.worker).toBe(name);
    expect(one.tasks).toBe(group?.tasks);
    expect(one.total.completed).toEqual(group?.completed);
    // What can be chosen does not shrink with the choice.
    expect(one.workers).toEqual(all.workers);
    const week = await numbers(`?range=7d&worker=${encodeURIComponent(name)}`);
    expect(week.previous?.tasks).toBeLessThanOrEqual(week.finishedEver);
    // A worker no task ran on has no task, which is no error.
    expect((await numbers("?range=all&worker=nobody")).tasks).toBe(0);
  });

  it("narrows to one factory, and a factory registered but never run has nothing to count", async () => {
    const shop = await numbers(
      `?range=all&factory=${fixture.manifest.factories.storefront.id}`,
    );
    expect(shop.factory).toBe(fixture.manifest.factories.storefront.id);
    expect(shop.tasks).toBe(5);
    expect(shop.total.completed.value).toBe(3);
    const docs = await numbers(
      `?range=all&factory=${fixture.manifest.factories.docs.id}`,
    );
    expect(docs.tasks).toBe(2);
    expect(docs.total.completed.value).toBe(2);
    const release = await numbers(
      `?range=all&factory=${fixture.manifest.factories.release.id}`,
    );
    expect(release.tasks).toBe(0);
    expect(release.finishedEver).toBe(0);
    expect(shop.tasks + docs.tasks + release.tasks).toBe(
      (await numbers("?range=all")).tasks,
    );
  });

  it("splits by worker, model and adapter; the groups add up to the whole", async () => {
    for (const split of ["worker", "model", "adapter"] as const) {
      const n = await numbers(`?range=all&split=${split}`);
      expect(n.split).toBe(split);
      expect(n.groups.reduce((sum, g) => sum + g.tasks, 0)).toBe(n.tasks);
      // Most tasks first.
      expect(
        [...n.groups].toSorted((a, b) => b.tasks - a.tasks).map((g) => g.key),
      ).toEqual(n.groups.map((g) => g.key));
      for (const group of n.groups) expect(group.key).not.toBe("");
    }
    expect(
      (await numbers("?range=all&split=adapter")).groups.map((g) => [
        g.key,
        g.tasks,
      ]),
    ).toEqual([
      ["claude-code", 5],
      ["codex", 2],
    ]);
  });

  it("refuses a range, a split or a factory it does not know", async () => {
    expect((await http(port, "/api/numbers?range=fortnight")).status).toBe(400);
    expect((await http(port, "/api/numbers?split=stage")).status).toBe(400);
    expect(
      (await http(port, "/api/numbers?factory=nope-00000000")).status,
    ).toBe(404);
    // Empty values fall back to the defaults.
    expect(
      (await http(port, "/api/numbers?range=&split=&factory=")).status,
    ).toBe(200);
  });

  it("answers only GET, and only on its own loopback Host", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      const r = await http(port, "/api/numbers", { method });
      expect(r.status, method).toBe(405);
      expect(r.headers["allow"]).toBe("GET");
    }
    for (const host of [
      "evil.example",
      `evil.example:${port}`,
      `127.0.0.1:${port + 1}`,
    ]) {
      expect((await http(port, "/api/numbers", { host })).status, host).toBe(
        403,
      );
    }
    for (const host of [`127.0.0.1:${port}`, `localhost:${port}`]) {
      expect((await http(port, "/api/numbers", { host })).status, host).toBe(
        200,
      );
    }
  });

  it("carries no prompt, reply or check output, and no path of this machine", async () => {
    const body = JSON.stringify(await numbers("?range=all&split=worker"));
    expect(body).not.toContain("ofs-result");
    expect(body).not.toContain(fixture.manifest.home);
    expect(body).not.toMatch(/\/Users\/|\/home\/[a-z]/);
  });
});

describe("a factory whose state cannot be read", () => {
  it(
    "is still offered as a scope, and says why it has no numbers",
    async () => {
      // Its own fixture: the store is made unreadable, so the shared one stays as it is.
      const own = await makeFixture();
      const docsDb = join(
        own.manifest.home,
        "factories",
        own.manifest.factories.docs.id,
        "state.db",
      );
      const writer = new DatabaseSync(docsDb);
      writer.exec("UPDATE schema_version SET version = 99");
      writer.close();
      const server = await serve(own);
      try {
        const all = await json<NumbersResponse>(
          server.server.port,
          "/api/numbers?range=all",
        );
        // Every registered factory is in the scope control, the unreadable one included.
        expect(all.factories.map((f) => f.name)).toEqual([
          "storefront",
          "docs-site",
          "release-train",
        ]);
        expect(all.unreadable).toBeUndefined();
        // Its tasks are not counted in "all factories together": its log cannot be read at all.
        expect(all.tasks).toBe(5);
        const docs = await json<NumbersResponse>(
          server.server.port,
          `/api/numbers?range=all&factory=${own.manifest.factories.docs.id}`,
        );
        expect(docs.tasks).toBe(0);
        expect(docs.unreadable?.kind).toBe("schema");
        expect(docs.unreadable?.message).toMatch(/newer/);
        // A factory registered but never run is not "unreadable": it simply has nothing yet.
        const release = await json<NumbersResponse>(
          server.server.port,
          `/api/numbers?range=all&factory=${own.manifest.factories.release.id}`,
        );
        expect(release.unreadable).toBeUndefined();
        expect(release.finishedEver).toBe(0);
      } finally {
        await server.close();
        own.cleanup();
      }
    },
    FIXTURE_HOOK_MS,
  );
});

/**
 * What an event that a delivery passes over leaves right for the rest (docs/plugins.md,
 * "Deliveries"): the revision of later deliveries of the same pull request, the count of what
 * waits, and the turn of everything else in the runner's process. `skipped.test.ts` has the skip
 * itself.
 */
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { newEvent } from "../../src/exec/events.js";
import { Store } from "../../src/exec/store.js";
import { PLUGIN_LIMITS } from "../../src/plugins/connection.js";
import { deliverPending } from "../../src/plugins/deliver.js";
import { countDue, readDue } from "../../src/plugins/deliverable.js";
import {
  DELIVERY_RULE,
  readDelivery,
  readRecords,
} from "../../src/plugins/extension-store.js";
import { PUBLISHED_TYPES } from "../../src/published/events.js";
import { BESIDE } from "../helpers/beside.js";
import { present, useTemp } from "../runtime/helpers.js";
import { tamper } from "../runtime/verify-helpers.js";
import {
  newHome,
  plugin,
  published,
  runTask,
  withPlugin,
  type Home,
} from "./deliver-helpers.js";

const temp = useTemp("file");

const ID = "example.revisions";

/** Answers each delivered pull request with an observation that says its delivery and revision. */
const REVISIONS = plugin(`return { records: events
  .filter((e) => e.type === "task.delivered")
  .map((e) => ({
    record: "observation", id: e.id, task: e.task.id, time: e.time,
    kind: "delivered", status: "good", text: e.delivery.id + " " + e.delivery.revision,
  })) };`);

/** The numbers of the pull requests the task delivers to, one after the other. */
const DELIVERED = [1, 1, 2, 1];

const NEWER = "json_set(body, '$.schemaVersion', 2)";
const NEWER_WITHOUT_URL =
  "json_remove(json_set(body, '$.schemaVersion', 2), '$.payload.url')";

/** Changes the stored events that `where` names. */
const rewrite = (at: Home, change: string, where: string) =>
  tamper(join(at.home, "factories", at.factory.id, "state.db"), [
    "DROP TRIGGER IF EXISTS events_no_update",
    `UPDATE events SET body = ${change} WHERE ${where}`,
  ]);

/** A finished task that delivered as `DELIVERED` says, with the private id of each delivery. */
async function withDeliveries() {
  const at = await newHome(temp);
  const { taskId } = await runTask(at);
  const { name, path: root } = at.factory;
  const store = Store.open({ name, root }, { env: at.env });
  try {
    const step = { visit: 1, attempt: 1 };
    const [, ...written] = store.append(
      taskId,
      [
        newEvent("deliver.started", {
          ...step,
          repository: "acme-test/queued",
          remote: "origin",
          branch: "ofs/work",
          base: "main",
        }),
        ...DELIVERED.map((number) =>
          newEvent("deliver.pull_request", {
            ...step,
            action: "updated",
            url: `https://github.com/acme-test/queued/pull/${number}`,
            number,
            base: "main",
            head: "ofs/work",
            commit: "c0ffee",
            draft: false,
          }),
        ),
      ],
      { runId: "r-test", stage: "deliver" },
    );
    return { at, sources: written.map((event) => event.id) };
  } finally {
    store.close();
  }
}

/** What the plugin should say of each delivery, read while the whole log can be published. */
const expected = (at: Home) =>
  published(at).flatMap(({ event }) =>
    event.type === "task.delivered"
      ? [`${event.delivery.id} ${event.delivery.revision}`]
      : [],
  );

/** What it said, in the order of the log: by the published id, which ends in the private one. */
function said(at: Home, sources: readonly string[]) {
  const observed = readRecords(at.factory.id, { plugin: ID }, at.env).flatMap(
    ({ record }) => (record.record === "observation" ? [record] : []),
  );
  return sources.map(
    (id) => observed.find((record) => record.id.endsWith(`/${id}`))?.text,
  );
}

const skippedOf = (at: Home) =>
  readDelivery(at.factory.id, ID, at.env)?.skipped;

describe("events after one that a delivery passed over", BESIDE, () => {
  // The first delivery, which also names the ones after it, and a later one.
  it.each([0, 1])(
    "have the revision they would have without the skip, with delivery %i skipped",
    async (skipped) => {
      const { at, sources } = await withDeliveries();
      const right = expected(at);
      expect(right.map((text) => text.split(" ")[1])).toEqual([
        "1",
        "2",
        "1",
        "3",
      ]);
      rewrite(at, NEWER, `id = '${sources[skipped]}'`);
      await withPlugin(at, ID, REVISIONS);
      // One at a time, so the skip is an earlier step than the deliveries after it.
      await at.ofs(["start", "--drain"], { batch: 1 });
      expect(said(at, sources)).toEqual(
        right.map((text, n) => (n === skipped ? undefined : text)),
      );
      expect(skippedOf(at)).toMatchObject({ count: 1 });
    },
  );

  it("are skipped too when the skipped delivery does not say its pull request", async () => {
    const { at, sources } = await withDeliveries();
    const [first] = expected(at);
    rewrite(at, NEWER_WITHOUT_URL, `id = '${sources[1]}'`);
    await withPlugin(at, ID, REVISIONS);
    await at.ofs(["start", "--drain"]);
    expect(said(at, sources)).toEqual([first, undefined, undefined, undefined]);
    expect(skippedOf(at)).toMatchObject({
      count: 3,
      last: {
        id: sources[3],
        type: "deliver.pull_request",
        reason:
          "the log does not hold the pull request of an earlier delivery of the task",
      },
    });
  });
});

describe("what waits to be delivered", BESIDE, () => {
  it("counts the events that can be delivered and not those that will be skipped", async () => {
    const { at } = await withDeliveries();
    const all = published(at).length;
    rewrite(at, NEWER, "type = 'gate.answered'");
    await withPlugin(at, ID, REVISIONS);
    expect(
      JSON.parse(await at.ofs(["plugin", "doctor", "--json"])),
    ).toMatchObject([{ factories: [{ waiting: all - 1 }] }]);
    expect(await at.ofs(["plugin", "doctor"])).toContain(
      `waiting to be delivered: ${all - 1} events\n`,
    );
  });

  it("is counted past more skipped events than one read holds, up to the limit", async () => {
    const { at } = await withDeliveries();
    rewrite(at, NEWER, "type = 'deliver.pull_request' AND seq % 2 = 0");
    rewrite(at, NEWER, "type IN ('gate.opened', 'gate.answered')");
    const types = PUBLISHED_TYPES;
    const can = readDue(at.factory, { limit: 100, types, env: at.env });
    const due = can.filter((entry) => "event" in entry).length;
    // Creation, end and two deliveries; the first read of one or two holds skipped events.
    expect([can.length, due]).toEqual([DELIVERED.length + 4, 4]);
    for (const limit of [1, 2, 3, 4, 5])
      expect(countDue(at.factory, { limit, types, env: at.env })).toBe(
        Math.min(limit, due),
      );
  });
});

describe("a long run of events to skip", BESIDE, () => {
  it("lets other work of the process run before it is through, and stops when the runner ends", async () => {
    const { at } = await withDeliveries();
    const all = published(at).length;
    rewrite(at, NEWER, "true");
    await withPlugin(at, ID, REVISIONS);
    const runner = new AbortController();
    const options = {
      env: at.env,
      limits: PLUGIN_LIMITS,
      rule: { ...DELIVERY_RULE, batch: 1 },
      log: () => undefined,
    };
    const pass = deliverPending(at.factory, {
      ...options,
      signal: runner.signal,
    });
    await setImmediate();
    const meanwhile = present(skippedOf(at), "a first skip").count;
    expect(meanwhile).toBeLessThan(all);
    runner.abort();
    await pass;
    expect(skippedOf(at)?.count).toBe(meanwhile);

    // The next runner goes on from there, and counts each once.
    await deliverPending(at.factory, {
      ...options,
      signal: new AbortController().signal,
    });
    expect(skippedOf(at)?.count).toBe(all);
  });
});

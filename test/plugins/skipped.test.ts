/**
 * An event that cannot be published, in the log a plugin is delivered from (docs/plugins.md,
 * "Deliveries"): it is left out and recorded, the events around it are delivered, and a person's
 * own read of the same log still fails on it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { readDelivery } from "../../src/plugins/extension-store.js";
import { PUBLISHED_TYPES } from "../../src/published/events.js";
import { readDeliverable } from "../../src/published/read.js";
import { cli, parseJson, present, useTemp } from "../runtime/helpers.js";
import { tamper } from "../runtime/verify-helpers.js";
import {
  newHome,
  plugin,
  published,
  records,
  runTask,
  withPlugin,
  type Home,
} from "./deliver-helpers.js";

const temp = useTemp();

const NEWER = "json_set(body, '$.schemaVersion', 2)";
const WITHOUT_STAGE = "json_remove(body, '$.stage')";
const WHY = {
  [NEWER]: "a newer runtime wrote it; upgrade ofs-runtime to read it",
  [WITHOUT_STAGE]: "the log does not hold the gate's stage",
};

/** A finished task whose `gate.answered`, between its other events, cannot be published. */
async function spoiled(change: keyof typeof WHY) {
  const at = await newHome(temp);
  const { taskId } = await runTask(at);
  const ids = published(at).map((e) => e.event.id);
  tamper(join(at.home, "factories", at.factory.id, "state.db"), [
    "DROP TRIGGER events_no_update",
    `UPDATE events SET body = ${change} WHERE type = 'gate.answered'`,
  ]);
  const entries = readDeliverable(at.factory, {
    limit: 100,
    types: PUBLISHED_TYPES,
    env: at.env,
  });
  const { id, seq } = present(
    entries.flatMap((e) => ("skipped" in e ? [e.skipped] : []))[0],
    "the event that cannot be published",
  );
  const last = {
    id,
    type: "gate.answered",
    seq,
    reason: WHY[change],
    at: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
  };
  const message = `event ${id} (gate.answered, number ${seq} of the log) of task ${taskId} cannot be published: ${WHY[change]}`;
  const good = ids.filter((given) => !given.startsWith("gate.answered/"));
  expect(good.map((given) => given.split("/")[0])).toEqual([
    "task.created",
    "gate.opened",
    "task.ended",
  ]);
  return { at, good, last, message };
}

/** The deliveries a plugin wrote down, each the ids of its events. */
const seen = (file: string) =>
  readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => parseJson(z.array(z.string()), line));

const stateOf = (at: Home, id: string) =>
  readDelivery(at.factory.id, id, at.env);

describe("an event that cannot be published", () => {
  it("is left out for each plugin, recorded once across restarts and retries, and shown as a warning", async () => {
    const { at, good, last, message } = await spoiled(NEWER);
    const a = join(temp("seen"), "a");
    const b = join(temp("seen"), "b");
    const crashes = `if (!existsSync(${JSON.stringify(`${b}.crashed`)})) { writeFileSync(${JSON.stringify(`${b}.crashed`)}, ""); process.exit(3); }`;
    await withPlugin(at, "example.a", plugin(`${records(a)} return {};`));
    await withPlugin(
      at,
      "example.b",
      plugin(`${records(b)} ${crashes} return {};`),
    );

    await at.ofs(["start", "--drain"]);
    // One delivery, so what follows the event came in the same pass as what is before it.
    expect(seen(a)).toEqual([good]);
    expect(stateOf(at, "example.a")).toMatchObject({
      delivered: 3,
      failures: 0,
      skipped: { count: 1, last },
    });
    // The plugin crashed on the same events: a failure as ever, and nothing was passed yet.
    const failed = present(stateOf(at, "example.b"), "the state");
    expect(failed).toMatchObject({
      delivered: 0,
      failures: 1,
      lastError: "ended with exit code 3 before the host was done with it",
    });
    expect(failed.cursor).toBeUndefined();
    expect(failed.skipped).toBeUndefined();

    // The next runner, with the wait after the failure lifted, reads the same event again.
    await at.ofs(["plugin", "enable", "example.b", "--factory", "deliveries"]);
    await at.ofs(["start", "--drain"]);
    expect(seen(b)).toEqual([good, good]);
    expect(stateOf(at, "example.b")).toMatchObject({
      delivered: 3,
      failures: 0,
      skipped: { count: 1, last },
    });

    // And another, with a task more: the projection meets the event again, the count does not.
    await runTask(at);
    for (const [id, file] of [
      ["example.a", a],
      ["example.b", b],
    ] as const) {
      const ids = seen(file).flat().slice(-4);
      expect(ids.map((given) => given.split("/")[0])).toEqual([
        "task.created",
        "gate.opened",
        "gate.answered",
        "task.ended",
      ]);
      expect(stateOf(at, id)).toMatchObject({
        delivered: 7,
        failures: 0,
        skipped: { count: 1, last },
      });
    }

    // `at.ofs` holds each command to exit code 0.
    const warning = `    warning: 1 event skipped that cannot be published, the last at ${stateOf(at, "example.a")?.skipped?.last.at}: ${last.id} (gate.answered, number ${last.seq} of the log): ${last.reason}\n`;
    const list = await at.ofs(["plugin", "list"]);
    const doctor = await at.ofs(["plugin", "doctor", "example.a"]);
    for (const text of [list, doctor]) {
      expect(text).toContain(warning);
      expect(text).not.toContain("PAUSED");
      expect(text).not.toContain("FAILED");
    }
    const inJson = { delivery: { skipped: { count: 1, last } } };
    expect(
      JSON.parse(await at.ofs(["plugin", "list", "--json"])),
    ).toMatchObject([{ enabledFor: [inJson] }, { enabledFor: [inJson] }]);
    expect(
      JSON.parse(await at.ofs(["plugin", "doctor", "--json"])),
    ).toMatchObject([
      { ok: true, factories: [{ ok: true, waiting: 0, ...inJson }] },
      { ok: true, factories: [{ ok: true, waiting: 0, ...inJson }] },
    ]);

    // A person's read of the same log is an error, as before.
    const read = await cli(
      ["events", "published", "--factory", "deliveries"],
      at,
    );
    expect(read).toMatchObject({ code: 1, out: "" });
    expect(read.err).toContain(message);
  });

  it("is passed also when nothing else is in its batch, in a store from before events were skipped", async () => {
    const { at, good, last, message } = await spoiled(WITHOUT_STAGE);
    const file = join(temp("seen"), "deliveries");
    await withPlugin(at, "example.a", plugin(`${records(file)} return {};`));
    // Keeps a row of its own, a failure, for the read of the older store below.
    await withPlugin(at, "example.b", plugin("process.exit(3);"));
    await at.ofs(["start", "--drain"], { batch: 1 });
    expect(seen(file)).toEqual(good.map((id) => [id]));
    expect(stateOf(at, "example.a")).toMatchObject({
      delivered: 3,
      failures: 0,
      skipped: { count: 1, last },
    });
    expect(() => published(at)).toThrow(message);

    // The store as an older version made it: read as it is, and given the column by the next runner.
    tamper(join(at.home, "factories", at.factory.id, "extension.db"), [
      "ALTER TABLE deliveries DROP COLUMN skipped",
      "DELETE FROM deliveries WHERE plugin = 'example.a'",
    ]);
    expect(stateOf(at, "example.b")).toMatchObject({ failures: 1 });
    expect(await at.ofs(["plugin", "list"])).not.toContain("warning");
    await at.ofs(["start", "--drain"], { batch: 1 });
    expect(stateOf(at, "example.a")).toMatchObject({
      delivered: 3,
      skipped: { count: 1, last },
    });
  });
});

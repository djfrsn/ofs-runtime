/**
 * Deliveries from a runner that also serves the control room (`ofs start --serve`): the runner is
 * the same one, so a plugin enabled for a factory is delivered its events there too. The server is
 * a real process of the built CLI; the plugin is a real process as well.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runCli } from "../../src/cli/program.js";
import { PLUGIN_LIMITS } from "../../src/plugins/connection.js";
import { DELIVERY_RULE } from "../../src/plugins/extension-store.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { fakeDrivers, taskIdFrom, useTemp } from "../runtime/helpers.js";
import {
  deliveries,
  newHome,
  plugin,
  published,
  records,
  withPlugin,
} from "./deliver-helpers.js";

const temp = useTemp();
const built = useBuiltCli("modules");

describe("ofs start --serve and plugins", () => {
  it("delivers a task's events to a plugin enabled for its factory", async () => {
    const at = await newHome(temp);
    const file = join(temp("seen"), "deliveries");
    await withPlugin(at, "test.records", plugin(`${records(file)} return {};`));
    const taskId = taskIdFrom(await at.ofs(["run", "some work", "--detach"]));

    let out = "";
    let err = "";
    const code = await runCli(
      ["start", "--serve", "--port", "0", "--drain"],
      { stdout: (t) => void (out += t), stderr: (t) => void (err += t) },
      {
        env: at.env,
        cwd: at.repo,
        interactive: true,
        runtime: { pollMs: 20, driverFactory: fakeDrivers().factory },
        serve: { entry: built.entry() },
        pluginLimits: PLUGIN_LIMITS,
        deliveryRule: { ...DELIVERY_RULE, backoffMs: 600_000 },
      },
    );
    expect([code, err]).toEqual([0, ""]);
    expect(out).toMatch(/^control room: http:\/\/127\.0\.0\.1:\d+\/\n/);
    expect(out).toContain(`deliveries ${taskId} waiting_gate`);
    expect(out).toMatch(/control room stopped\n$/);

    // Everything published for the task so far reached the plugin, in order.
    const ids = published(at).map((e) => e.event.id);
    expect(ids.length).toBeGreaterThan(0);
    const seen = readFileSync(file, "utf8")
      .trim()
      .split("\n")
      .flatMap((line): string[] => JSON.parse(line));
    expect(seen).toEqual(ids);
    expect((await deliveries(at))["test.records"]).toMatchObject({
      delivered: ids.length,
      failures: 0,
    });
  });
});

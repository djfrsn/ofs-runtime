/**
 * Uninstalling a plugin, and so putting another version in place, while it runs (docs/plugins.md,
 * "Installing"). On Windows a folder cannot be moved while a process started in it runs; the first
 * test says what the host does then on every system, the second holds a real plugin process open.
 */
import { renameSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PLUGIN_LIMITS } from "../../src/plugins/connection.js";
import { DELIVERY_RULE } from "../../src/plugins/extension-store.js";
import { DeliveryPump } from "../../src/plugins/pump.js";
import { uninstallPlugin } from "../../src/plugins/store.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { gone, pidWritten } from "../helpers/pid-file.js";
import { cli, fakeDrivers, personEnv, useTemp } from "../runtime/helpers.js";
import { FIELDS, newHome, plugin } from "./deliver-helpers.js";
import { writePlugin } from "./helpers.js";

const temp = useTemp();

/** As Windows answers while a process started in the folder still runs. */
const inUse = () =>
  Object.assign(new Error("EPERM: operation not permitted, rename"), {
    code: "EPERM",
  });

describe("uninstall while the plugin's folder is in use", () => {
  it("tries the move again until the folder is free, and says which plugin when it never is", async () => {
    const home = temp("home");
    const env = personEnv({ OFS_HOME: home });
    const folder = writePlugin(temp("p"), "example.one", "");
    expect((await cli(["plugin", "install", folder], { home })).code).toBe(0);
    await expect(
      uninstallPlugin("example.one", env, {
        waitMs: 120,
        rename: () => {
          throw inUse();
        },
      }),
    ).rejects.toThrow(
      "cannot remove example.one: its folder is in use (EPERM), most likely because the plugin is still running for a delivery or a job; it is disabled everywhere now",
    );
    // Still installed, and the same command again removes it once the folder is free.
    expect((await cli(["plugin", "list"], { home })).out).toContain(
      "example.one",
    );
    let tries = 0;
    await uninstallPlugin("example.one", env, {
      rename: (from, to) => {
        tries += 1;
        if (tries < 3) throw inUse();
        renameSync(from, to);
      },
    });
    expect(tries).toBe(3);
    expect((await cli(["plugin", "list"], { home })).out).toContain(
      "no plugin is installed",
    );
    // Another failure is no reason to wait.
    expect((await cli(["plugin", "install", folder], { home })).code).toBe(0);
    await expect(
      uninstallPlugin("example.one", env, {
        rename: () => {
          throw new Error("disk full");
        },
      }),
    ).rejects.toThrow("disk full");
  });
});

it("a plugin that runs for a delivery is uninstalled and another version installed, with the runner running", async () => {
  const at = await newHome(temp);
  const pid = join(temp("seen"), "pid");
  // Never answers, and goes on when its input is closed: only the host's kill ends it.
  const hangs = `writeFileSync(${JSON.stringify(pid)}, String(process.pid)); setInterval(() => undefined, 1000); return undefined;`;
  const one = writePlugin(temp("p"), "example.held", plugin(hangs), FIELDS);
  const two = writePlugin(temp("p"), "example.held", plugin("return {};"), {
    ...FIELDS,
    version: "2.0.0",
  });
  const enable = [
    "plugin",
    "enable",
    "example.held",
    "--factory",
    at.factory.id,
  ];
  await at.ofs(["plugin", "install", one]);
  await at.ofs(enable);
  await at.ofs(["run", "some work", "--detach"]);

  const runtime = openRuntime({
    env: at.env,
    pollMs: 10,
    driverFactory: fakeDrivers().factory,
  });
  const stop = new AbortController();
  const loop = runStartLoop(runtime, {
    signal: stop.signal,
    deliveries: (log, wake) =>
      new DeliveryPump({
        env: at.env,
        log,
        wake,
        limits: { ...PLUGIN_LIMITS, graceMs: 300 },
        rule: { ...DELIVERY_RULE, answerMs: 1000 },
      }),
  });
  try {
    const held = await pidWritten(pid);
    // Its process is alive, started in the folder that is now moved away.
    await at.ofs(["plugin", "uninstall", "example.held"]);
    await at.ofs(["plugin", "install", two]);
    await at.ofs(enable);
    expect(await at.ofs(["plugin", "list"])).toContain("example.held 2.0.0");
    expect(await gone(held, 30_000)).toBe(true);
  } finally {
    stop.abort();
    await loop;
    await runtime.close();
  }
});

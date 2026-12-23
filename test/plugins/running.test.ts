/**
 * A runner that goes on running while a person changes which plugins are enabled
 * (docs/plugins.md, "Deliveries"): it reads the home anew for every pass, so nothing here needs a
 * restart or a signal.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { DeliveryPump } from "../../src/plugins/pump.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { fakeDrivers, taskIdFrom, useTemp } from "../runtime/helpers.js";
import {
  FIELDS,
  newHome,
  plugin,
  published,
  type Home,
} from "./deliver-helpers.js";
import { writePlugin } from "./helpers.js";

const temp = useTemp();

/** Waits until `seen` holds, looking every few milliseconds; a loaded machine may take long. */
async function until(seen: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (!seen()) {
    if (Date.now() > deadline) throw new Error(`never happened: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** A task queued for the running runner, and the wait until it stands at its gate. */
async function taskAtGate(at: Home): Promise<string> {
  const id = taskIdFrom(await at.ofs(["run", "some work", "--detach"]));
  await until(
    () =>
      published(at).some(
        (e) => e.event.type === "gate.opened" && e.event.task.id === id,
      ),
    `task ${id} at its gate`,
  );
  return id;
}

it("a running runner delivers to a plugin enabled meanwhile, uses a new version at the next delivery, and stops when it is disabled", async () => {
  const at = await newHome(temp);
  const file = join(temp("seen"), "deliveries");
  /** A version of the plugin: it writes its name and the tasks of each delivery. */
  const version = (name: string) =>
    writePlugin(
      temp("p"),
      "example.recorder",
      plugin(
        `appendFileSync(${JSON.stringify(file)}, ${JSON.stringify(name)} + " " + events.map((e) => e.task.id).join(" ") + "\\n"); return {};`,
      ),
      { ...FIELDS, version: `${name}.0.0` },
    );
  const lines = () =>
    existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];
  /** The tasks of the delivered events are those of the log, in its order, each event once. */
  const caughtUp = () =>
    lines()
      .flatMap((line) => line.split(" ").slice(1))
      .join(" ") ===
    published(at)
      .map((e) => e.event.task.id)
      .join(" ");
  const enable = [
    "plugin",
    "enable",
    "example.recorder",
    "--factory",
    at.factory.id,
  ];

  const runtime = openRuntime({
    env: at.env,
    pollMs: 10,
    driverFactory: fakeDrivers().factory,
  });
  const stop = new AbortController();
  const loop = runStartLoop(runtime, {
    signal: stop.signal,
    deliveries: (log, wake) => new DeliveryPump({ env: at.env, log, wake }),
  });
  try {
    const before = await taskAtGate(at);

    // Enabled while the runner runs: delivered from the start of the log, as it has no cursor.
    await at.ofs(["plugin", "install", version("1")]);
    await at.ofs(enable);
    const first = await taskAtGate(at);
    await until(caughtUp, "every event so far delivered to it");
    expect(lines().every((line) => line.startsWith("1 "))).toBe(true);
    expect(lines().join(" ")).toContain(before);

    // Another version in its place: the next delivery starts that one, from the cursor.
    await at.ofs(["plugin", "uninstall", "example.recorder"]);
    await at.ofs(["plugin", "install", version("2")]);
    await at.ofs(enable);
    const second = await taskAtGate(at);
    await until(caughtUp, "every event so far delivered to 2");
    const byTwo = lines().filter((line) => line.startsWith("2 "));
    expect(byTwo.join(" ")).toContain(second);
    expect(byTwo.join(" ")).not.toContain(first);

    // Disabled: the events of a later task reach no plugin, with the runner still running.
    await at.ofs([
      "plugin",
      "disable",
      "example.recorder",
      "--factory",
      at.factory.id,
    ]);
    const after = await taskAtGate(at);
    stop.abort();
    await loop;
    expect(lines().join(" ")).not.toContain(after);
  } finally {
    stop.abort();
    await loop;
    await runtime.close();
  }
});

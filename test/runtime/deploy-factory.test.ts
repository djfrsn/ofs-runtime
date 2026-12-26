// @module-tag data
/**
 * `examples/deploy-factory` from the tag to the page (docs/deploying.md): a bare repository as the remote,
 * the runner that polls it on a clock the test moves, and the web application as real processes on this
 * machine. Both of its ways, a release that is not healthy, and a team's own three commands in their place.
 * How this repository's own factory puts its runtime to work is in `own-factory-deploys.test.ts`.
 */
import { execFileSync } from "node:child_process";
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { git, makeDeliveryRepos } from "../helpers/delivery.js";
import { threePorts } from "../helpers/free-port.js";
import {
  cli,
  closeBeforeRemoval,
  fakeDrivers,
  present,
  useTemp,
} from "./helpers.js";
import { FACTORY, readFactoryYaml } from "./own-factory-yaml.js";

const temp = useTemp();
const { entry } = useBuiltCli("modules");
const EXAMPLE = fileURLToPath(
  new URL("../../examples/deploy-factory", import.meta.url),
);
const LOOP = "deploy/loop.mjs";
const SERVER = readFileSync(join(EXAMPLE, "app/server.mjs"), "utf8");
const UNHEALTHY = SERVER.replace("writeHead(200", "writeHead(500");

/** The application's repository as its README makes it: the example as `factory/`, the application beside. */
function seed(yaml: string) {
  const files = readdirSync(EXAMPLE, { recursive: true, encoding: "utf8" })
    .filter((name) => statSync(join(EXAMPLE, name)).isFile())
    .map((name) => [
      `factory/${name}`,
      readFileSync(join(EXAMPLE, name), "utf8"),
    ]);
  return {
    ...Object.fromEntries(files),
    "factory/factory.yaml": yaml,
    "server.mjs": SERVER,
    ".gitignore": "test-output/\n",
  };
}

const REPAIR: FakeRule[] = [
  { kind: "stage", stage: "implement", reply: reply.done({ summary: "x" }) },
  { kind: "stage", stage: "report", reply: reply.done({ report: "mended" }) },
];

/** A machine whose factory deploys with the three commands that `commands` makes of the example's. */
async function machine(commands: (command: string) => string) {
  const home = temp("home");
  const port = await threePorts();
  const doc = readFactoryYaml(join(EXAMPLE, "factory.yaml"));
  for (const stage of Object.values(doc.blueprint.stages)) {
    const env = stage["x-ofs"]?.run?.env;
    if (env?.["COMMAND"] === undefined) continue;
    env["COMMAND"] = commands(env["COMMAND"]);
    env["SITE_PORT"] = String(port);
  }
  const { checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    seed(stringify(doc)),
  );
  const root = join(checkout, "factory");
  const registered = await cli(
    ["register", root, "--checkout", `example/demo-app=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const site = join(home, "site");
  closeBeforeRemoval(() => {
    if (!existsSync(site)) return;
    for (const name of readdirSync(site).filter((n) => n.endsWith(".pid")))
      try {
        process.kill(Number(readFileSync(join(site, name), "utf8")), "SIGKILL");
      } catch {
        // It was stopped by the deploy after it.
      }
  });
  const bin = temp("bin");
  writeFileSync(
    join(bin, "ofs"),
    `#!/bin/sh\nexec "${process.execPath}" "${entry()}" "$@"\n`,
    { mode: 0o755 },
  );
  let now = Date.parse("2026-12-26T10:01:00Z");
  const drivers = fakeDrivers(REPAIR);
  /** The runner works until nothing is due any more; each call is ten minutes later. */
  const go = async () => {
    const ran = await cli(["start", "--drain"], {
      home,
      cwd: checkout,
      driverFactory: drivers.factory,
      env: { PATH: [bin, process.env["PATH"]].join(delimiter) },
      runtime: { now: () => now, pollMs: 1 },
    });
    now += 600_000;
    return ran.out + ran.err;
  };
  // It sees the automation, which is due from then on.
  await go();
  return {
    site,
    checkout,
    /** Pushes a release whose application is `server`. */
    release: (name: string, server = SERVER) => {
      writeFileSync(join(checkout, "server.mjs"), `${server}// ${name}\n`);
      git(checkout, "commit", "-q", "-a", "-m", name);
      git(checkout, "tag", name);
      git(checkout, "push", "-q", "origin", "main", name);
    },
    go,
    page: async () => {
      const answer = await fetch(`http://127.0.0.1:${port}/`);
      return (await answer.text()).trim();
    },
    tasks: () => {
      const store = Store.open(
        { name: "deploy-factory", root },
        { env: { OFS_HOME: home } },
      );
      try {
        return store.listTasks().map((task) => {
          const log = readTaskLog(store, task.id);
          const last = log
            .filter((e) => e.type === "output.accepted")
            .find((e) => e.stage === "deployed")?.payload.outputs;
          return { ...task, log, last };
        });
      } finally {
        store.close();
      }
    },
  };
}

type Machine = Awaited<ReturnType<typeof machine>>;
/** The tasks that deployed, by the release each was started for, and those that repair. */
const deploys = (at: Machine) =>
  at.tasks().filter((task) => task.trigger?.automation === "deploys");
const repairs = (at: Machine) =>
  at.tasks().filter((task) => task.ticket?.startsWith("repair-"));

// The commands are started by `sh`, and the loop starts `ofs` without one (docs/deploying.md).
describe.skipIf(process.platform === "win32")("examples/deploy-factory", () => {
  it("holds the loop of this repository's own factory", () => {
    expect(readFileSync(join(EXAMPLE, LOOP), "utf8")).toBe(
      readFileSync(join(FACTORY, LOOP), "utf8"),
    );
  });

  it.each(["blue-green", "restart"])(
    "AC1, AC2, AC3, AC7: %s puts the newest to work, goes back from one that is not healthy, and does not try it again",
    async (way) => {
      const at = await machine((c) => c.replace("blue-green", way));
      for (const name of ["v0.1.0", "v0.2.0", "v0.10.0"]) at.release(name);
      const first = await at.go();
      expect(deploys(at).map((t) => t.trigger?.key)).toEqual(["v0.10.0"]);
      expect(deploys(at)[0]?.status, first).toBe("completed");
      expect(await at.page()).toBe("This is v0.10.0");

      at.release("v0.11.0", UNHEALTHY);
      const second = await at.go();
      expect(await at.page()).toBe("This is v0.10.0");
      const [, back] = deploys(at);
      expect(back?.status, second).toBe("completed");
      expect(back?.last).toMatchObject({
        result: "went-back",
        release: "v0.11.0",
        from: "v0.10.0",
        failed: expect.stringContaining("that it is not healthy"),
        now: expect.stringMatching(/^v0\.10\.0 runs again\. .*is healthy$/),
        repair: repairs(at)[0]?.id,
      });
      expect(repairs(at)).toHaveLength(1);
      expect(repairs(at)[0]?.name).toBe("Repair v0.11.0");
      expect(repairs(at)[0]?.request).toContain("v0.11.0 answers on port");

      await at.go();
      expect(deploys(at)).toHaveLength(2);
      expect(repairs(at)).toHaveLength(1);

      at.release("v0.12.0");
      await at.go();
      expect(await at.page()).toBe("This is v0.12.0");
      const last = deploys(at).at(-1);
      expect(last?.last).toMatchObject({
        result: "runs",
        release: "v0.12.0",
        from: "v0.10.0",
        health: expect.stringContaining("v0.12.0 answers on port"),
      });
      const page = last?.log.find((e) => e.type === "document.attached");
      expect(page?.payload).toMatchObject({ name: "deploy.md" });
    },
    180_000,
  );

  it("AC1: puts a release to work only while it is the newest", () => {
    const dir = temp("take");
    const { checkout } = makeDeliveryRepos(
      temp("remote"),
      temp("checkout"),
      seed("name: x\n"),
    );
    git(checkout, "push", "-q", "origin", "HEAD:refs/tags/v1.1.0");
    const outputs = join(dir, "outputs.json");
    const loop = (word: string, env: Record<string, string> = {}) => {
      execFileSync(process.execPath, [join(EXAMPLE, LOOP), word], {
        cwd: checkout,
        env: {
          PATH: [dir, process.env["PATH"]].join(delimiter),
          OFS_HOME: dir,
          OFS_SCRATCH: dir,
          OFS_TASK_ID: "t-1",
          OFS_OUTPUTS_FILE: outputs,
          ...env,
        },
      });
      const written: unknown = JSON.parse(readFileSync(outputs, "utf8"));
      return written;
    };
    const take = (key: string) => {
      const trigger = { automation: "deploys", key };
      const task = JSON.stringify({ trigger, factory: { id: "f" } });
      writeFileSync(join(dir, "ofs"), `#!/bin/sh\necho '${task}'\n`, {
        mode: 0o755,
      });
      return loop("take");
    };
    expect(take("v1.0.0")).toMatchObject({
      result: "nothing",
      reason: "v1.1.0 is newer, so this one is passed over",
    });
    expect(take("v1.1.0")).toMatchObject({ result: "deploy", from: "" });

    // Nor when a newer one was made before the put command began.
    git(checkout, "push", "-q", "origin", "HEAD:refs/tags/v1.2.0");
    const ran = join(dir, "ran");
    const put = { COMMAND: `echo ran > "${ran}"`, OFS_STAGE: "deploy_put" };
    expect(loop("put", { ...put, OFS_STAGE_TIMEOUT_SECONDS: "60" })).toEqual({
      result: "nothing",
      said: "v1.2.0 is newer, so this one is passed over",
    });
    expect(existsSync(ran)).toBe(false);
  });

  it("AC1, AC8: runs a team's own three commands and nothing of ours, and the newest of what came meanwhile", async () => {
    const log = join(temp("log"), "ran");
    const says = (what: string) =>
      `echo "${what} $RELEASE after \${FROM:-nothing}" >> "${log}"`;
    const at = await machine((command) => {
      const what = present(command.split(" ").at(-1), "the command's word");
      // The put of v1.0.0 is not ready the first time, and two more releases are made meanwhile.
      return what === "put"
        ? `${says("put")}; git push -q origin HEAD:refs/tags/v1.1.0 HEAD:refs/tags/v1.2.0; test "$(wc -l < "${log}")" -gt 1 || { echo not yet; exit 75; }`
        : says(what);
    });
    at.release("v1.0.0");
    const ran = () => readFileSync(log, "utf8").trim().split("\n");
    const said = await at.go();
    const first = present(deploys(at)[0], "the first deploy");
    expect(first.status, said).toBe("waiting_retry");
    expect(JSON.stringify(first.log)).toContain("not yet");
    await at.go();
    expect(ran()).toEqual([
      "put v1.0.0 after nothing",
      "put v1.0.0 after nothing",
      "health v1.0.0 after nothing",
    ]);
    await at.go();
    expect(deploys(at).map((t) => [t.trigger?.key, t.status])).toEqual([
      ["v1.0.0", "completed"],
      ["v1.2.0", "completed"],
    ]);
    expect(ran().slice(3)).toEqual([
      "put v1.2.0 after v1.0.0",
      "health v1.2.0 after v1.0.0",
    ]);
    expect(existsSync(at.site)).toBe(false);
  }, 180_000);
});

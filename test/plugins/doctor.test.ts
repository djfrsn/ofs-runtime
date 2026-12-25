/**
 * `ofs plugin doctor` with real plugin processes: the example written with the SDK, and one
 * plugin for each way to go wrong. Each is started with node and no shell, on every system.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { runCli } from "../../src/cli/program.js";
import {
  PLUGIN_LIMITS,
  type PluginLimits,
} from "../../src/plugins/connection.js";
import { BESIDE } from "../helpers/beside.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { gone, pidWritten } from "../helpers/pid-file.js";
import { cli, parseJson, personEnv, useTemp } from "../runtime/helpers.js";
import { NOTHING, rawPlugin, registerFactory, writePlugin } from "./helpers.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");
const { modules } = useBuiltCli("modules");

const EXAMPLE = fileURLToPath(
  new URL("../../examples/plugins/hello", import.meta.url),
);
const SDK = fileURLToPath(
  new URL("../../src/plugins/sdk/index.ts", import.meta.url),
);

/** The example, built as its `build.mjs` does, with the SDK of this checkout's source. */
async function builtExample(): Promise<string> {
  const folder = temp("hello");
  cpSync(EXAMPLE, folder, { recursive: true });
  await build({
    entryPoints: [join(folder, "src", "index.js")],
    outfile: join(folder, "dist", "index.mjs"),
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node24",
    alias: { "ofs-runtime/plugin-sdk": SDK },
  });
  return folder;
}

const reportSchema = z.array(
  z.looseObject({
    id: z.string(),
    ok: z.boolean(),
    digest: z.string().optional(),
    factories: z.array(
      z.looseObject({
        ok: z.boolean(),
        startMs: z.number().optional(),
        error: z.string().optional(),
        diagnostics: z.string().optional(),
        lastError: z.object({ at: z.string(), message: z.string() }).optional(),
      }),
    ),
  }),
);

/** `ofs plugin doctor --json` with other limits than a person's. */
async function doctorOf(
  home: string,
  limits: Partial<PluginLimits> = {},
  env: NodeJS.ProcessEnv = {},
) {
  let out = "";
  let err = "";
  const code = await runCli(
    ["plugin", "doctor", "--json"],
    { stdout: (t) => void (out += t), stderr: (t) => void (err += t) },
    {
      env: personEnv({ ...env, OFS_HOME: home }),
      pluginLimits: { ...PLUGIN_LIMITS, ...limits },
    },
  );
  expect(err).toBe("");
  return { code, reports: parseJson(reportSchema, out) };
}

async function homeWithFactory(): Promise<string> {
  const home = temp("home");
  await registerFactory(home, temp("f"), "one-factory");
  return home;
}

/** Links or installs a plugin and enables it for the factory. */
async function enabled(
  home: string,
  id: string,
  folder: string,
  how: "link" | "install" = "link",
): Promise<string> {
  for (const args of [
    [how, folder],
    ["enable", id, "--factory", "one-factory"],
  ]) {
    const { code, err } = await cli(["plugin", ...args], { home });
    expect(err).toBe("");
    expect(code).toBe(0);
  }
  return folder;
}

describe("a plugin that works", BESIDE, () => {
  it("the example: started, asked, registered and ended, with exit code 0", async () => {
    const home = await homeWithFactory();
    await enabled(home, "example.hello", await builtExample(), "install");
    const { code, out, err } = await cli(["plugin", "doctor"], { home });
    expect(err).toBe("");
    expect(out).toMatch(
      /^example\.hello 0\.5\.0 {2}installed, digest matches\n {2}subscribes to: task\.ended@1, gate\.opened@0 \(experimental: may change or go in any release\)\n {2}one-factory \(\S+\): works\n {4}started in: \d+ ms\n {4}events: task\.ended, gate\.opened\n {4}jobs: greet every 15m\n {4}views: example\.hello\/greeting on a factory\n {4}measures: example\.hello\/greeted under Greetings, example\.hello\/completed under Greetings\n {4}job greet: has not run yet; due at \S+\n {4}waiting to be delivered: 0 events\n$/,
    );
    expect(code).toBe(0);
    // By its id, and a second time: the same.
    const again = await cli(["plugin", "doctor", "example.hello"], { home });
    expect(again.code).toBe(0);
    // What it registered is kept by the host.
    const runs = join(home, "plugins", "runs", "example.hello");
    const [kept = ""] = readdirSync(runs);
    expect(JSON.parse(readFileSync(join(runs, kept), "utf8"))).toMatchObject({
      registered: {
        events: ["task.ended", "gate.opened"],
        jobs: [{ id: "greet", interval: "15m" }],
        views: [{ id: "example.hello/greeting", attach: "factory" }],
        measures: [
          { id: "example.hello/greeted", unit: "count" },
          { id: "example.hello/completed", unit: "share" },
        ],
      },
    });
    const none = await cli(["plugin", "doctor", "example.none"], { home });
    expect(none.code).toBe(2);
  });

  it("a link: no digest, and the version it has now", async () => {
    const home = await homeWithFactory();
    const code = rawPlugin(NOTHING);
    const folder = writePlugin(temp("p"), "example.dev", code);
    await enabled(home, "example.dev", folder);
    writePlugin(folder, "example.dev", code, { version: "2.0.0" });
    const { code: exit, out } = await cli(["plugin", "doctor"], { home });
    expect(out).toContain(
      `example.dev 2.0.0  link to ${folder}, no digest to check`,
    );
    expect(exit).toBe(0);
  });

  it("gets none of the runtime's variables and no credential", async () => {
    const home = await homeWithFactory();
    const report =
      'writeFileSync("env.json", JSON.stringify(Object.keys(process.env)));';
    const folder = await enabled(
      home,
      "example.env",
      writePlugin(temp("p"), "example.env", rawPlugin(NOTHING, report)),
    );
    const secrets = {
      OFS_SOMETHING: "1",
      GH_TOKEN: "secret",
      ANTHROPIC_API_KEY: "secret",
      AWS_SECRET_ACCESS_KEY: "secret",
      NODE_OPTIONS: "",
      TZ: "UTC",
    };
    const { code } = await doctorOf(home, {}, secrets);
    expect(code).toBe(0);
    const names = parseJson(
      z.array(z.string()),
      readFileSync(join(folder, "env.json"), "utf8"),
    );
    expect(names).toContain("TZ");
    expect(names.filter((name) => name.startsWith("OFS_"))).toEqual([]);
    for (const name of Object.keys(secrets))
      if (name !== "TZ") expect(names).not.toContain(name);
    const known = [
      /^(?:LANG|LC_ALL|LC_CTYPE|TZ|TMPDIR|TEMP|TMP)$/,
      // Added by macOS, and by Node when it measures coverage.
      /^(?:__CF_USER_TEXT_ENCODING|NODE_V8_COVERAGE)$/,
    ];
    if (process.platform === "win32")
      known.push(
        /^(?:SYSTEMROOT|SYSTEMDRIVE|WINDIR)$/i,
        // Added by libuv.
        /^(?:PATH|HOMEDRIVE|HOMEPATH|USERPROFILE|USERNAME|USERDOMAIN|LOGONSERVER)$/i,
      );
    expect(
      names.filter((name) => !known.some((pattern) => pattern.test(name))),
    ).toEqual([]);
  });
});

/** Says that it runs by writing its process id. */
const PID = 'writeFileSync("pid", String(process.pid));';
/** Goes on when its input is closed, so only a kill ends it. */
const STAYS = "setInterval(() => undefined, 1000);";

/** Plugins that each go wrong, by id, with what the doctor says of them. */
type Broken = Record<string, { code: string; reason: string }>;

const UNKNOWN = {
  code: rawPlugin(NOTHING, 'send({ id: 1, method: "tasks.cancel" });'),
  reason: 'called "tasks.cancel", which is no operation of the host',
};

async function enabledAll(
  home: string,
  broken: Broken,
): Promise<Map<string, string>> {
  const folders = new Map<string, string>();
  for (const [id, { code }] of Object.entries(broken)) {
    const folder = writePlugin(temp("p"), id, code);
    folders.set(id, await enabled(home, id, folder));
  }
  return folders;
}

function expectReasons(
  reports: z.infer<typeof reportSchema>,
  broken: Broken,
): void {
  for (const [at, [id, { reason }]] of Object.entries(broken).entries())
    expect(reports[at]?.factories[0]?.error, id).toContain(reason);
}

describe("a plugin that fails", BESIDE, () => {
  it("is reported with the reason and ended, and the others are still checked", async () => {
    const home = await homeWithFactory();
    const good = writePlugin(temp("p"), "example.z-good", rawPlugin(NOTHING));
    const broken = {
      "example.beyond": {
        code: rawPlugin({ ...NOTHING, events: ["task.ended"] }),
        reason: "declared more than its permissions cover: events need tasks",
      },
      "example.crash": {
        code: 'console.error("no \\u001b[31mconfig"); process.exit(3);',
        reason: "ended with exit code 3 before the host was done with it",
      },
      "example.garbage": {
        code: rawPlugin(NOTHING, 'console.log("Hello!");'),
        reason:
          'wrote something on standard output that is no protocol message: "Hello!"',
      },
      "example.unknown": UNKNOWN,
    };
    const folders = await enabledAll(home, broken);
    await enabled(home, "example.z-good", good);

    const { code, reports } = await doctorOf(home);
    expect(code).toBe(1);
    expect(reports.map(({ id, ok }) => [id, ok])).toEqual([
      ...Object.keys(broken).map((id) => [id, false]),
      ["example.z-good", true],
    ]);
    expectReasons(reports, broken);

    // For a person: the end of its standard error, with nothing a terminal acts on.
    const text = await cli(["plugin", "doctor", "example.crash"], { home });
    expect(text.code).toBe(1);
    expect(text.out).toContain("FAILED: ended with exit code 3");
    expect(text.out).toContain("      no �[31mconfig\n");

    // Repaired, it works, and its last error stays on record.
    const crashed = folders.get("example.crash") ?? "";
    writePlugin(crashed, "example.crash", rawPlugin(NOTHING));
    const fixed = await cli(["plugin", "doctor", "example.crash"], { home });
    expect(fixed.code).toBe(0);
    expect(fixed.out).toMatch(/last error: \S+Z: ended with exit code 3/);
  });

  it("is killed when it would stay, and the others are still checked", async () => {
    const home = await homeWithFactory();
    const broken = {
      "example.hang": {
        code: `import { writeFileSync } from "node:fs";\n${PID}\n${STAYS}`,
        reason: "did not answer initialize within 4000 ms",
      },
      "example.large": {
        code: rawPlugin(
          NOTHING,
          `${PID}\n${STAYS}\nprocess.stdout.write("x".repeat(200_000));`,
        ),
        reason: "sent a message over the limit of 100000 bytes",
      },
      "example.unknown": UNKNOWN,
    };
    const folders = await enabledAll(home, broken);
    // None of them ends in time by itself, so a short grace takes nothing from the test.
    const { code, reports } = await doctorOf(home, {
      requestMs: 4_000,
      graceMs: 100,
      messageBytes: 100_000,
    });
    expect(code).toBe(1);
    expect(reports.map(({ id, ok }) => [id, ok])).toEqual(
      Object.keys(broken).map((id) => [id, false]),
    );
    expectReasons(reports, broken);
    // The doctor has returned, so the two that would have stayed were killed.
    for (const id of ["example.hang", "example.large"]) {
      const folder = folders.get(id) ?? "";
      const pid = Number(readFileSync(join(folder, "pid"), "utf8"));
      expect(await gone(pid), id).toBe(true);
    }
  });
});

describe("a plugin that fails once it was asked to end", BESIDE, () => {
  it("does not end after shutdown, or ends with an error", async () => {
    const home = await homeWithFactory();
    const stays = rawPlugin(NOTHING, `${PID}\n${STAYS}`);
    const folder = writePlugin(temp("p"), "example.stays", stays);
    await enabled(home, "example.stays", folder);
    const late = rawPlugin(NOTHING, "process.exitCode = 4;");
    const other = writePlugin(temp("p"), "example.late", late);
    await enabled(home, "example.late", other);
    const { code, reports } = await doctorOf(home, { graceMs: 2_000 });
    expect(code).toBe(1);
    expect(reports.map(({ factories }) => factories[0]?.error)).toEqual([
      "ended with exit code 4 after shutdown",
      "answered shutdown and did not end within 2000 ms",
    ]);
    const pid = Number(readFileSync(join(folder, "pid"), "utf8"));
    expect(await gone(pid)).toBe(true);
  });

  it.each([
    ["a line", String.raw`late\n`],
    ["a line without its end", "late"],
  ])("writes %s after it answered shutdown", async (_, text) => {
    const home = await homeWithFactory();
    const extra = `import { writeSync } from "node:fs";
process.on("exit", () => writeSync(1, "${text}"));`;
    const code = rawPlugin(NOTHING, extra);
    const folder = writePlugin(temp("p"), "example.late", code);
    await enabled(home, "example.late", folder);
    const { code: exit, reports } = await doctorOf(home);
    expect(exit).toBe(1);
    expect(reports[0]?.factories[0]?.error).toBe(
      'wrote something on standard output that is no protocol message: "late"',
    );
  });
});

describe("a plugin that is enabled", BESIDE, () => {
  it("is not started when its files changed, it asks for more, or its factory is gone", async () => {
    const home = await homeWithFactory();
    const code = rawPlugin(NOTHING, PID);
    const copied = writePlugin(temp("p"), "example.copied", code);
    await enabled(home, "example.copied", copied, "install");
    const more = writePlugin(temp("p"), "example.more", code);
    await enabled(home, "example.more", more);
    const copy = join(home, "plugins", "installed", "example.copied");
    writeFileSync(join(copy, "package", "index.mjs"), `${code}\n`);
    writePlugin(more, "example.more", code, { permissions: ["storage:own"] });

    const changed = await cli(["plugin", "doctor"], { home });
    expect(changed.code).toBe(1);
    expect(changed.out).toContain(
      "example.copied 1.2.3  installed, digest differs",
    );
    expect(changed.out).toContain("it now asks for storage:own");
    // Enabling it again grants that.
    const enable = ["enable", "example.more", "--factory", "one-factory"];
    await cli(["plugin", ...enable], { home });
    const granted = await cli(["plugin", "doctor", "example.more"], { home });
    expect(granted.code).toBe(0);

    await cli(["unregister", "one-factory"], { home });
    const orphan = await cli(["plugin", "doctor", "example.more"], { home });
    expect(orphan.code).toBe(1);
    expect(orphan.out).toContain("the factory is not registered on this");
    // Neither was started while it was refused: the copy never was.
    expect(existsSync(join(copy, "package", "pid"))).toBe(false);
  });

  // Windows ends a process without asking it.
  it.skipIf(process.platform === "win32")(
    "is taken along when the doctor is stopped",
    async () => {
      const home = await homeWithFactory();
      const code = `import { writeFileSync } from "node:fs";\n${PID}\n${STAYS}`;
      const folder = writePlugin(temp("p"), "example.hang", code);
      await enabled(home, "example.hang", folder);
      const doctor = spawn(process.execPath, [modules(), "plugin", "doctor"], {
        env: personEnv({ OFS_HOME: home }),
        stdio: "ignore",
      });
      const ended = once(doctor, "exit");
      const pid = await pidWritten(join(folder, "pid"));
      doctor.kill("SIGTERM");
      expect(await ended).toEqual([null, "SIGTERM"]);
      expect(await gone(pid)).toBe(true);
    },
  );

  it.skipIf(process.platform === "win32")(
    "is taken along when the doctor is stopped while it starts it",
    async () => {
      const home = await homeWithFactory();
      const code = `import { writeFileSync } from "node:fs";\n${PID}\n${STAYS}`;
      const folder = writePlugin(temp("p"), "example.hang", code);
      await enabled(home, "example.hang", folder);
      // Holds the doctor where its start of the plugin returns, until the signal was sent.
      const sent = join(temp("sent"), "sent");
      const hold = join(temp("hold"), "hold.mjs");
      writeFileSync(
        hold,
        `import childProcess from "node:child_process";
import { existsSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const { spawn } = childProcess;
const cell = new Int32Array(new SharedArrayBuffer(4));
childProcess.spawn = (...given) => {
  const child = spawn(...given);
  while (!existsSync(${JSON.stringify(sent)})) Atomics.wait(cell, 0, 0, 5);
  return child;
};
syncBuiltinESMExports();
`,
      );
      const doctor = spawn(
        process.execPath,
        ["--import", pathToFileURL(hold).href, modules(), "plugin", "doctor"],
        { env: personEnv({ OFS_HOME: home }), stdio: "ignore" },
      );
      const ended = once(doctor, "exit");
      const pid = await pidWritten(join(folder, "pid"));
      doctor.kill("SIGTERM");
      writeFileSync(sent, "");
      expect(await ended).toEqual([null, "SIGTERM"]);
      const taken = await gone(pid);
      // A failure leaves no process behind.
      if (!taken) process.kill(pid, "SIGKILL");
      expect(taken).toBe(true);
    },
  );
});

describe("declarations", BESIDE, () => {
  it("are refused by name when they are not valid", async () => {
    const home = await homeWithFactory();
    const view = { attach: "task", title: "A", components: 0 };
    const job = { id: "a", interval: "1h" };
    const cases = Object.entries({
      event: {
        registers: { ...NOTHING, events: ["stage.started"] },
        reason: 'events.0: "stage.started" is not a published event type',
      },
      interval: {
        registers: { ...NOTHING, jobs: [{ id: "a", interval: "often" }] },
        reason: "jobs.0.interval: is not an interval",
      },
      partial: { registers: { events: [] }, reason: "jobs: " },
      title: {
        registers: {
          ...NOTHING,
          views: [{ ...view, id: "example.title/a", title: " " }],
        },
        reason: "views.0.title: has no words",
      },
      twice: {
        registers: { ...NOTHING, jobs: [job, job] },
        reason: 'jobs: declares "a" twice',
      },
      view: {
        registers: { ...NOTHING, views: [{ ...view, id: "example.x/a" }] },
        reason: "views.0.id: must start with example.view/",
      },
    });
    const permissions = ["tasks:delivery", "jobs:sync", "ui:contribute"];
    for (const [name, { registers }] of cases) {
      const id = `example.${name}`;
      const code = rawPlugin(registers);
      await enabled(
        home,
        id,
        writePlugin(temp("p"), id, code, { permissions }),
      );
    }
    const { code, reports } = await doctorOf(home);
    expect(code).toBe(1);
    // Both are in the order of the names.
    for (const [at, [name, { reason }]] of cases.entries())
      expect(reports[at]?.factories[0]?.error, name).toContain(reason);
  });
});

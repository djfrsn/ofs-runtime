/**
 * Reports what one process for the runner and the control room holds in memory
 * (`ofs start --serve`), beside the two processes it replaces, measured the same way.
 *
 *   npm run build && npm run serve-memory -- [--runs 5] [--idle 20] [--at 2,5,10] [--rows 3,4]
 *
 * Each run makes a scratch home of its own: one factory whose agent is the scripted mock ACP
 * agent of the tests (`test/harness/fixtures/mock-agent.ts`; no model, no network, no sign-in),
 * and one task run to its gate, so that the stores hold a log. It then starts the built command
 * as its own process, once per row of the table:
 *
 *   ofs start                 the runner alone, nothing to run
 *   ofs ui --next             the server alone, one page open
 *   ofs start --serve         both, nothing to run, no page
 *   ... one page open         the page open in a real browser (`OFS_UI_BROWSER`), following the
 *                             event stream, after it read the overview once
 *   ... one task running      as before, and a second task whose turn the agent holds open. The
 *                             agent is a child process, and its memory is not the runner's
 *
 * `ofs start --serve` is two processes: the runner, and the server it supervises. Their resident
 * sizes are read separately and added; the heap is the runner's.
 *
 * After `--idle` seconds it reads the process's resident set size from `ps`, and then its heap
 * and its resident size once more from inside: a preload given to that one process (`--import`,
 * never `NODE_OPTIONS`, which its children would inherit) runs a full collection and writes
 * `process.memoryUsage()` when it is signalled. The first figure is what the process holds as it
 * stands; the second is what it still holds once what it no longer uses was collected.
 * `--at` reads the resident size at those seconds too, on the way to `--idle`: it moves while a
 * process settles. It fails nothing: the figures are the operating system's and differ between machines. macOS and
 * Linux only (`ps`, `SIGUSR2`).
 */
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { stringify } from "yaml";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = join(root, "dist", "cli", "main.js");
const MOCK_AGENT = join(root, "test", "harness", "fixtures", "mock-agent.ts");

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

const runs = Number(arg("runs", "5"));
const idleSeconds = Number(arg("idle", "20"));
/** Seconds at which the resident size is read on the way to `--idle`, to see how it moves. */
const earlier = (arg("at", "") || "")
  .split(",")
  .filter((s) => s !== "")
  .map(Number)
  .filter((s) => s < idleSeconds);
const MB = 1e6;
/** `--rows 3,4` measures only those rows of the table, counted from 1. */
const only = (arg("rows", "") || "").split(",").filter((n) => n !== "");
const wanted = (row) => only.length === 0 || only.includes(String(row));

/** Waits until `file` exists. */
async function written(file) {
  while (!existsSync(file)) await sleep(20);
}

function write(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** A home with one factory, driven by the mock agent, whose `implement` turn waits for `go`. */
function makeHome(dir) {
  const home = join(dir, "home");
  const factory = join(dir, "factory");
  const go = join(dir, "go");
  write(
    join(home, "config.yaml"),
    stringify({
      adapters: {
        mock: {
          command: process.execPath,
          args: [MOCK_AGENT],
          env: { MOCK_STATE_DIR: join(dir, "mock-state") },
          capabilities: {
            loadSession: true,
            mcp: { stdio: true, http: true, sse: false },
            modelSelection: true,
            reasoningLevel: true,
            permissionRequests: true,
            hooks: [],
          },
          modelVia: { configOptions: ["model"], category: "model" },
          reasoningVia: {
            configOptions: ["effort"],
            category: "thought_level",
          },
          systemPrompt: "prompt",
          sessionMeta: {},
          mode: "ask",
        },
      },
      roles: { worker: { adapter: "mock", model: "mock-small" } },
    }),
  );
  mkdirSync(join(dir, "mock-state"), { recursive: true });
  const result = { status: "done", outputs: { summary: "wrote change.txt" } };
  write(
    join(factory, "factory.yaml"),
    stringify({
      schemaVersion: "0.2.0",
      name: "memory-factory",
      repositories: [],
      workerDefaults: { model: "test-model" },
      blueprint: {
        worker: "foreman",
        start: { to: "implement" },
        stages: {
          implement: {
            worker: "implementer",
            prompt: `Make the change.\n@write change.txt ready\n@until ${go}\n@result ${JSON.stringify(result)}\n`,
            outputs: "A summary of the change.",
            gates: {
              ship: {
                prompt: "Ship the change?",
                outputs: "approve or reject",
                "x-ofs": { answers: ["approve", "reject"] },
              },
            },
            to: "end",
          },
        },
      },
    }),
  );
  write(
    join(factory, "workers/foreman/worker.md"),
    "---\nworkerRole: foreman\nx-role: worker\n---\nYou run the factory.\n",
  );
  write(
    join(factory, "workers/implementer/worker.md"),
    "---\ndescription: Implements changes.\nx-role: worker\n---\nYou implement changes.\n",
  );
  return { home, factory, go };
}

/** The environment of a person's terminal: no marker of the agent that may run this script. */
function personEnv(home) {
  const env = {
    ...process.env,
    OFS_HOME: home,
    OFS_HUMAN_NON_INTERACTIVE: "1",
  };
  for (const name of Object.keys(env))
    if (/^(CLAUDE|OFS_AGENT|CODEX|CURSOR_AGENT)/.test(name)) delete env[name];
  return env;
}

function ofs(home, ...args) {
  const ran = spawnSync(process.execPath, [entry, ...args], {
    env: personEnv(home),
    encoding: "utf8",
  });
  if (ran.status !== 0)
    throw new Error(`ofs ${args.join(" ")}: ${ran.stdout}${ran.stderr}`);
  return ran.stdout;
}

/** Resident set size in MB (`ps` gives units of 1024 bytes). */
function residentMb(pid) {
  const ps = spawnSync("ps", ["-o", "rss=", "-p", String(pid)], {
    encoding: "utf8",
  });
  return (Number(ps.stdout.trim()) * 1024) / MB;
}

/** The control room's process under a runner started with `--serve`, as the runner wrote it for `ofs doctor`. */
function serverPid(home) {
  try {
    return JSON.parse(readFileSync(join(home, "control-room.json"), "utf8"))
      .pid;
  } catch {
    return undefined;
  }
}

/** The resident size of the command's process, and of the server's process beside it. */
function resident(pid, home) {
  const server = serverPid(home);
  const own = residentMb(pid);
  const other = server === undefined ? 0 : residentMb(server);
  return { own, other, both: own + other };
}

/** Starts one command, does `during` with the address it printed, waits, and reads its memory. */
async function measure(dir, home, args, during) {
  const report = join(dir, `usage-${Date.now()}.json`);
  const preload = join(dir, "report-memory.mjs");
  writeFileSync(
    preload,
    `import { writeFileSync } from "node:fs";
process.on("SIGUSR2", () => {
  globalThis.gc?.();
  writeFileSync(process.env.OFS_MEMORY_REPORT, JSON.stringify(process.memoryUsage()));
});
`,
  );
  const child = spawn(
    process.execPath,
    ["--expose-gc", "--import", pathToFileURL(preload).href, entry, ...args],
    {
      env: { ...personEnv(home), OFS_MEMORY_REPORT: report, OFS_NO_OPEN: "1" },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  let out = "";
  child.stdout.on("data", (text) => {
    out += text;
  });
  try {
    const ready = args.includes("ui") ? /http:\S+/ : /runner started/;
    while (!ready.test(out)) await sleep(20);
    const url = /http:\S+/.exec(out)?.[0];
    const done = await during?.(url);
    const began = Date.now();
    const series = [];
    for (const at of earlier) {
      await sleep(began + at * 1000 - Date.now());
      series.push(resident(child.pid, home).both);
    }
    await sleep(began + idleSeconds * 1000 - Date.now());
    const { own, other, both: rss } = resident(child.pid, home);
    child.kill("SIGUSR2");
    await written(report);
    await sleep(50);
    const usage = JSON.parse(readFileSync(report, "utf8"));
    await done?.();
    return {
      rss,
      own,
      other,
      series,
      rssCollected: usage.rss / MB,
      heapUsed: usage.heapUsed / MB,
      heapTotal: usage.heapTotal / MB,
      external: usage.external / MB,
    };
  } finally {
    child.kill("SIGKILL");
    await once(child, "close");
  }
}

/** Opens the page, waits for its event stream, and has it read the overview once. */
const openPage = (browser) => async (url) => {
  const page = await browser.newPage();
  const live = page.waitForRequest((r) => r.url().endsWith("/api/live"));
  await page.goto(url);
  await live;
  const status = await page.evaluate(
    "fetch('/api/overview').then(async (r) => { await r.text(); return r.status; })",
  );
  if (status !== 200) throw new Error(`the overview answered ${status}`);
  return () => page.close();
};

/** The median of one figure over the runs, with the lowest and the highest. */
function cell(samples, key) {
  const sorted = samples.map((s) => s[key]).toSorted((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return `${median.toFixed(1)} (${sorted.at(0).toFixed(1)} to ${sorted.at(-1).toFixed(1)})`;
}

const channel = process.env.OFS_UI_BROWSER ?? "chrome";
const browser = await chromium.launch(
  channel === "chromium" ? {} : { channel },
);
const rows = {
  "ofs start": [],
  "ofs ui --next, one page open": [],
  "ofs start --serve": [],
  "ofs start --serve, one page open": [],
  "ofs start --serve, one page open, one task running": [],
};
const serve = ["start", "--serve", "--port", "0"];
try {
  for (let run = 0; run < runs; run++) {
    const dir = mkdtempSync(join(tmpdir(), "ofs-serve-memory-"));
    try {
      const { home, factory, go } = makeHome(dir);
      ofs(home, "register", factory);
      // One task run to its gate: the stores hold a log, and nothing is left to run.
      writeFileSync(go, "");
      ofs(
        home,
        "run",
        "a first task",
        "--detach",
        "--factory",
        "memory-factory",
      );
      ofs(home, "start", "--drain");
      rmSync(go);
      rmSync(`${go}.asked`);
      const page = openPage(browser);
      if (wanted(1))
        rows["ofs start"].push(await measure(dir, home, ["start"]));
      if (wanted(2))
        rows["ofs ui --next, one page open"].push(
          await measure(dir, home, ["ui", "--next", "--port", "0"], page),
        );
      if (wanted(3))
        rows["ofs start --serve"].push(await measure(dir, home, serve));
      if (wanted(4))
        rows["ofs start --serve, one page open"].push(
          await measure(dir, home, serve, page),
        );
      ofs(
        home,
        "run",
        "a second task",
        "--detach",
        "--factory",
        "memory-factory",
      );
      if (wanted(5))
        rows["ofs start --serve, one page open, one task running"].push(
          await measure(dir, home, serve, async (url) => {
            const close = await page(url);
            // The turn is open, and stays so: `go` is never written.
            await written(`${go}.asked`);
            return close;
          }),
        );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  console.log(
    `Node ${process.version}, ${process.platform} ${process.arch}; ${runs} runs, ${idleSeconds} s idle; MB = 1,000,000 bytes; median (lowest to highest)`,
  );
  for (const [name, samples] of Object.entries(rows)) {
    if (samples.length === 0) continue;
    console.log(name);
    if (earlier.length > 0)
      console.log(
        `  resident at ${earlier
          .map(
            (at, i) =>
              `${at} s ${cell(
                samples.map((s) => ({ at: s.series[i] })),
                "at",
              )}`,
          )
          .join("  ")}`,
      );
    console.log(
      `  resident ${cell(samples, "rss")} = the command ${cell(samples, "own")} + its server's process ${cell(samples, "other")}  the command after a collection ${cell(samples, "rssCollected")}  heap used ${cell(samples, "heapUsed")}  heap total ${cell(samples, "heapTotal")}  external ${cell(samples, "external")}`,
    );
  }
} finally {
  await browser.close();
}

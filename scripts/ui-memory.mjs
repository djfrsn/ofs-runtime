/**
 * Reports the resident memory of the control room's server, idle with one page open: its own
 * (`ofs ui`) and the classic page's (`ofs ui --classic`), measured the same way.
 *
 *   npm run build && npm run ui-memory -- [--runs 5] [--idle 20] [--home <dir>] [--json]
 *
 * Each run starts the built command as its own process on the same home, opens its first page in
 * a real browser (`OFS_UI_BROWSER`, as the browser tests), has the page read the overview once, so
 * that both servers have opened the stores, leaves it alone for `--idle` seconds with the event
 * stream connected, and reads the server process's resident set size from `ps`. The two servers
 * take turns, so a change in the machine's load meets both. It fails nothing: the figure is the
 * operating system's and differs between machines. macOS and Linux only (`ps`).
 *
 * With --json only `ofs ui` is measured, and the last line is one JSON object, `{ medianMb }`: what
 * `guarantees.yaml` reads.
 *
 * Without `--home` it makes a scratch home of one factory and three queued tasks
 * (`scratch-home.mjs`) and removes it at the end; no model and no network are needed.
 */
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { scratchHome } from "./scratch-home.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = join(root, "dist", "cli", "main.js");

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

const runs = Number(arg("runs", "5"));
const idleSeconds = Number(arg("idle", "20"));
const json = process.argv.includes("--json");

/** The resident set size of a process, in MB (`ps` gives units of 1024 bytes). */
function residentMb(pid) {
  const ps = spawnSync("ps", ["-o", "rss=", "-p", String(pid)], {
    encoding: "utf8",
  });
  return (Number(ps.stdout.trim()) * 1024) / 1e6;
}

/** Starts one server, opens its page, waits, and reads its memory. */
async function measure(browser, home, flags) {
  const server = spawn(
    process.execPath,
    [entry, "ui", ...flags, "--port", "0", "--no-open"],
    {
      env: { ...process.env, OFS_HOME: home },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  try {
    const [line] = await once(createInterface(server.stdout), "line");
    const url = /http:\S+/.exec(line)?.[0];
    if (url === undefined) throw new Error(`no address in: ${line}`);
    const page = await browser.newPage();
    const live = page.waitForRequest((r) => r.url().endsWith("/api/live"));
    await page.goto(url);
    await live;
    const status = await page.evaluate(
      "fetch('/api/overview').then(async (r) => { await r.text(); return r.status; })",
    );
    if (status !== 200) throw new Error(`the overview answered ${status}`);
    await sleep(idleSeconds * 1000);
    const mb = residentMb(server.pid);
    await page.close();
    return mb;
  } finally {
    server.kill();
  }
}

const given = arg("home", undefined);
const scratch = given === undefined ? scratchHome("ui-memory") : undefined;
const home = scratch?.home ?? given;
const channel = process.env.OFS_UI_BROWSER ?? "chrome";
const browser = await chromium.launch(
  channel === "chromium" ? {} : { channel },
);
try {
  const flagsOf = json
    ? { "ofs ui": [] }
    : { "ofs ui --classic": ["--classic"], "ofs ui": [] };
  const results = Object.fromEntries(
    Object.keys(flagsOf).map((name) => [name, []]),
  );
  for (let run = 0; run < runs; run++)
    for (const [name, flags] of Object.entries(flagsOf))
      results[name].push(await measure(browser, home, flags));
  console.log(
    `Node ${process.version}, ${process.platform} ${process.arch}; ${runs} runs, ${idleSeconds} s idle, one page open`,
  );
  const medians = {};
  for (const [name, samples] of Object.entries(results)) {
    const sorted = samples.toSorted((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    console.log(
      `${name.padEnd(16)} median ${median.toFixed(1)} MB (${sorted.map((mb) => mb.toFixed(1)).join(", ")})`,
    );
    medians[name] = median;
  }
  if (json) console.log(JSON.stringify({ medianMb: medians["ofs ui"] }));
} finally {
  await browser.close();
  if (scratch) rmSync(scratch.dir, { recursive: true, force: true });
}

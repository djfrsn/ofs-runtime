/**
 * Reports the resident memory of the control room's server (`ofs ui`) with one page open.
 *
 *   npm run build && node scripts/ui-memory.mjs [--runs 5] [--idle 20] [--events 140000]
 *                                               [--home <dir>] [--json]
 *
 * Each run starts the built command as its own process on the same home, opens its first page in
 * a real browser (`OFS_UI_BROWSER`, as the browser tests), has the page read the overview once, so
 * that the server has opened the stores, leaves it alone for `--idle` seconds with the event
 * stream connected, and reads the server process's resident set size from `ps`. macOS and Linux
 * only (`ps`).
 *
 * With `--events` the home has a log of that many made-up events (`long-history.mjs`), and each
 * run opens every page of the control room once, one after the other, before it leaves the server
 * alone. Its figure is the highest of the readings after each page and the one at the end.
 *
 * The script itself fails at no figure. With --json the last line is one JSON object,
 * `{ medianMb }`: `guarantees.yaml` reads it and holds the limits, and `npm run ui-memory` measures
 * the small home and the long log against them.
 *
 * Without `--home` it makes a scratch home of one factory and three queued tasks
 * (`scratch-home.mjs`) and removes it at the end; no model and no network are needed. In a home
 * given with `--home` it makes no events: `--events` then only has every page opened.
 */
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { PAGES } from "../app/src/shell/address.ts";
import { writeHistory } from "./long-history.mjs";
import { scratchHome } from "./scratch-home.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = join(root, "dist", "cli", "main.js");

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

const runs = Number(arg("runs", "5"));
const idleSeconds = Number(arg("idle", "20"));
const events = Number(arg("events", "0"));
const json = process.argv.includes("--json");

/** The resident set size of a process, in MB (`ps` gives units of 1024 bytes). */
function residentMb(pid) {
  const ps = spawnSync("ps", ["-o", "rss=", "-p", String(pid)], {
    encoding: "utf8",
  });
  return (Number(ps.stdout.trim()) * 1024) / 1e6;
}

/**
 * Opens an address, and waits until the page asked for its data and then for nothing for a second.
 * An answer the page does not read, as that of a wrong address, never ends, and so is an error.
 */
async function openSettled(page, address) {
  const asked = new Set();
  // The time of the last answer; before the first one, no time is long enough after it.
  let quietSince = Infinity;
  const begin = (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/") && pathname !== "/api/live")
      asked.add(request);
  };
  const end = (request) => {
    if (!asked.delete(request)) return;
    quietSince = Date.now();
  };
  page.on("request", begin);
  page.on("requestfinished", end);
  page.on("requestfailed", end);
  try {
    await page.goto(address);
    const until = Date.now() + 60_000;
    while (asked.size > 0 || Date.now() - quietSince < 1000) {
      if (Date.now() > until)
        throw new Error(
          `${address} had not loaded its data in a minute: ${[...asked].map((request) => request.url()).join(", ")}`,
        );
      await sleep(50);
    }
  } finally {
    page.off("request", begin);
    page.off("requestfinished", end);
    page.off("requestfailed", end);
  }
}

/** Opens every page of the first task's factory, and that task's own. Gives the memory after each. */
async function openEveryPage(page, url, pid) {
  const [factory, task] = await page.evaluate(
    "fetch('/api/tasks').then(async (r) => { const { tasks } = await r.json(); return [tasks[0].factory.id, tasks[0].id]; })",
  );
  // The experimental pages read the log too (`app/src/shell/experimental.ts`).
  await page.evaluate("localStorage.setItem('ofs-app-experimental', 'on')");
  const readings = [];
  for (const place of [...PAGES, `tasks/${task}`]) {
    const path = `/${encodeURIComponent(factory)}/${place}`;
    await openSettled(page, new URL(path, url).href);
    readings.push({ place, mb: residentMb(pid) });
  }
  console.log(
    `  ${readings.map(({ place, mb }) => `${place} ${mb.toFixed(0)}`).join(", ")}`,
  );
  return readings.map(({ mb }) => mb);
}

/** Starts one server, opens its page, or every page, waits, and reads its memory. */
async function measure(browser, home) {
  const server = spawn(
    process.execPath,
    [entry, "ui", "--port", "0", "--no-open"],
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
    const along = events > 0 ? await openEveryPage(page, url, server.pid) : [];
    await sleep(idleSeconds * 1000);
    const mb = Math.max(...along, residentMb(server.pid));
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
  if (scratch && events > 0)
    console.log(`a log of ${await writeHistory(home, events)} events`);
  const samples = [];
  for (let run = 0; run < runs; run++)
    samples.push(await measure(browser, home));
  const opened = events > 0 ? "every page opened once" : "one page open";
  console.log(
    `Node ${process.version}, ${process.platform} ${process.arch}; ${runs} runs, ${idleSeconds} s idle, ${opened}`,
  );
  const sorted = samples.toSorted((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  console.log(
    `ofs ui  median ${median.toFixed(1)} MB (${sorted.map((mb) => mb.toFixed(1)).join(", ")})`,
  );
  if (json) console.log(JSON.stringify({ medianMb: median }));
} finally {
  await browser.close();
  if (scratch) rmSync(scratch.dir, { recursive: true, force: true });
}

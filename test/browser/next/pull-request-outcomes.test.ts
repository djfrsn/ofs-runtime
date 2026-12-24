/**
 * The tab Productivity as the pull request outcomes example fills it
 * (examples/plugins/pull-request-outcomes), in a real browser over the fixture home: the plugin is
 * installed and enabled there, its own code reads made-up GitHub answers about the home's tasks, and
 * the host keeps what it answers. In windows 1440 and 390 wide, in light and in dark, nothing is
 * cut off and axe finds nothing; so it is with a task's page, where each outcome is a row. Each is also
 * written as a picture to `test-output/ui-screenshots`, for a person to look at beside the
 * runtime's own tabs. The states a plugin's tab can be in are in `metrics-plugin.test.ts`.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { beforeAll, describe, expect, it } from "vitest";
import {
  enablePlugin,
  installPlugin,
  registeredOf,
  writeLastRun,
} from "../../../src/plugins/store.js";
import type { PublishedEvent } from "../../../src/published/events.js";
import { readPublished } from "../../../src/published/read.js";
import { readConfig } from "../../../src/registry/config.js";
import { FIXTURE_NOW } from "../../../src/ui/fixture/make-fixture-home.js";
import { builtExample } from "../../plugins/deliver-helpers.js";
import { MadeUpGitHub, sha } from "../../plugins/made-up-github.js";
import {
  created,
  DAY,
  delivered,
  HOUR,
  MINUTE,
  OUTCOMES,
  OutcomesHost,
} from "../../plugins/outcomes-host.js";
import { present, useTemp } from "../../runtime/helpers.js";
import { SHOTS } from "../helpers.js";
import { axeFinds } from "./measure-support.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const temp = useTemp("file");
const { on, served, factory } = servedShell();

const iso = (time: number) => new Date(time).toISOString();

/**
 * A pull request for each task, the newest a day old: every fifth is abandoned, every seventh is
 * open, every sixth was reverted, and the others shipped, some of them by a push.
 */
function madeUp(tasks: readonly string[], github: MadeUpGitHub) {
  const repo = "example-org/storefront";
  const branch = `${repo}@main`;
  const commits: { at: number; id: string; message: string }[] = [];
  const events: PublishedEvent[] = tasks.flatMap((task, n) => {
    const asked = FIXTURE_NOW - DAY - n * 31 * HOUR;
    const open = asked + (25 + ((n * 37) % 90)) * MINUTE;
    const reviewed = open + (12 + ((n * 53) % 300)) * MINUTE;
    const ends = reviewed + (20 + ((n * 29) % 200)) * MINUTE;
    const number = 100 + tasks.length - n;
    const reviews = [{ by: "dana", state: "APPROVED", at: iso(reviewed) }];
    const about = { created: iso(open), reviews };
    const name = `${repo}#${number}`;
    if (n % 5 === 3) github.pull(name, { ...about, closed: iso(ends) });
    else if (n % 7 === 6) github.pull(name, { ...about, reviews: [] });
    else {
      const id = sha(number);
      const message = `Change ${number} (#${number})`;
      commits.push({ at: ends, id, message });
      if (n % 2 === 0)
        github.pull(name, { ...about, merged: { at: iso(ends), sha: id } });
      else github.pull(name, { ...about, closed: iso(ends + MINUTE) });
      if (n % 6 === 2)
        commits.push({
          at: ends + 5 * HOUR,
          id: sha(5000 + number),
          message: `Revert it\n\nThis reverts commit ${id}.`,
        });
    }
    return [created(task, iso(asked)), delivered(task, iso(open), name)];
  });
  for (const { at, id, message } of commits.toSorted((a, b) => a.at - b.at))
    github.commit(iso(at), id, message, branch);
  return events;
}

/** A task whose pull request was reverted, which has every row but that of an abandoned one. */
let task = "";

beforeAll(async () => {
  const { env } = served();
  const shop = present(
    readConfig(env).factories.find(({ id }) => id === factory("storefront")),
    "the storefront",
  );
  installPlugin(await builtExample(temp, "pull-request-outcomes"), env);
  enablePlugin(OUTCOMES, shop, env);
  const tasks = readPublished(shop, {
    limit: 100,
    types: ["task.created"],
    env,
  }).map(({ event }) => event.task.id);
  expect(tasks.length).toBeGreaterThan(6);
  task = present(tasks[2], "a task");
  const github = new MadeUpGitHub();
  const host = new OutcomesHost({
    env,
    factory: shop.id,
    github,
    now: FIXTURE_NOW,
  });
  try {
    await host.deliver(madeUp(tasks, github));
    await host.runAll();
    const registered = registeredOf(host.start().declared);
    const run = { at: iso(FIXTURE_NOW), registered };
    writeLastRun(OUTCOMES, shop.id, run, env);
  } finally {
    host.close();
  }
}, 120_000);

/** What is wider than its place: the page, a card, a number, or a table outside a part that scrolls. */
const cutOff = (page: Page) =>
  page.evaluate<string[]>(
    `[document.documentElement, ...document.querySelectorAll('main, main .ofs-metric-card, main .ofs-kpi, main .ofs-kpi-value, main .ofs-kpi-note, main .ofs-kpi-shift, main h1, main h2, main h3')]
      .filter((e) => e.scrollWidth > e.clientWidth)
      .map((e) => e.tagName + '.' + e.className + ': ' + e.textContent.slice(0, 80))`,
  );

const WINDOWS = [
  { width: 1440, height: 2000 },
  { width: 390, height: 4200 },
];

async function looked(page: Page, name: string, words: RegExp): Promise<void> {
  await inEachScheme(page, async (colorScheme) => {
    for (const size of WINDOWS) {
      await page.setViewportSize(size);
      await expect
        .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
        .toMatch(words);
      await settled(page);
      mkdirSync(SHOTS, { recursive: true });
      const picture = `next-${name}-${size.width}-${colorScheme}.png`;
      await page.screenshot({ path: join(SHOTS, picture) });
      expect(await axeFinds(page)).toEqual([]);
      expect(await cutOff(page)).toEqual([]);
    }
  });
}

const TAB = `tab=${encodeURIComponent(`${OUTCOMES}/Productivity`)}`;

describe("the pull request outcomes on the pages", () => {
  it("the tab has every measure, wide and narrow, in light and in dark", async () => {
    await on(`/${factory("storefront")}/metrics?range=30d&${TAB}`, (page) =>
      looked(page, "outcomes-tab", /First review to shipped/),
    );
  });

  it("the runtime's own tab beside it is whole", async () => {
    await on(`/${factory("storefront")}/metrics?range=30d`, (page) =>
      looked(page, "outcomes-own-tab", /Productivity/),
    );
  });

  it("a task's page has a row for each outcome", async () => {
    await on(`/${factory("storefront")}/tasks/${task}`, async (page) => {
      await looked(page, "outcomes-task", /was reverted/);
      const words = await page.locator("main").innerText();
      for (const row of [/had its first review, by dana/, /shipped: /])
        expect(words).toMatch(row);
    });
  });
});

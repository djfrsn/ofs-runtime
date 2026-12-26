/**
 * The first-run pages by clicks, in a real browser on the real server (docs/first-run.md): from a
 * home with nothing in it to a first task that is queued, which is where that ends: no runner is
 * started there and no agent runs. The runner is started from the last step on a home of its own
 * with nothing queued, and ended. What was written is read from the
 * machine's config and the overview.
 */
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CHECKOUT_PATH, REGISTER_PATH } from "../../../src/app/setup.js";
import { z } from "zod";
import {
  RUNNER_ACT_PATH,
  RUNNER_PATH,
  Session,
  START_PATH,
} from "../../../src/app/act.js";
import { readConfig } from "../../../src/registry/config.js";
import { AGENT, PERSON, room } from "../../app/act-helpers.js";
import { endBeforeRemoval, exited } from "../../app/act-runner-helpers.js";
import { alive } from "../../harness/helpers.js";
import {
  makeRepo,
  personEnv,
  useTemp,
  writeFactory,
} from "../../runtime/helpers.js";
import { SHOTS } from "../helpers.js";

/** The page as built (`npm run test:browser` builds first). */
const DIST = join(import.meta.dirname, "../../../dist");
const PAGE = join(DIST, "app/page");
const CLI = join(DIST, "cli/main.js");

const temp = useTemp();

/** What the overview says of the queue and the runner. */
const Queue = z.object({
  queued: z.number(),
  machine: z.object({ runtimeAlive: z.boolean() }),
});

let browser: Browser;
beforeAll(async () => {
  const channel = process.env["OFS_UI_BROWSER"] ?? "chrome";
  browser = await chromium.launch(channel === "chromium" ? {} : { channel });
});
afterAll(() => browser?.close());

/** An empty home, a factory's folder that declares one repository, and a clone of it. */
function machine(prefix: string) {
  const home = temp(`${prefix}-home`);
  const factory = writeFactory(temp(`${prefix}-factory`), {
    name: `${prefix}-factory`,
    repositories: [{ owner: "example-org", name: "web" }],
  });
  const clone = makeRepo(
    temp(`${prefix}-clone`),
    "https://github.com/example-org/web.git",
  );
  return { home, factory, clone, name: `${prefix}-factory` };
}

interface Opened {
  page: Page;
  origin: string;
  /** Every request of the page that was not a GET: its method and path. */
  changing: string[];
  errors: string[];
}

async function opened(
  home: string,
  body: (o: Opened) => Promise<void>,
  started: NodeJS.ProcessEnv = PERSON,
  runner = false,
): Promise<void> {
  const r = await room(home, started, {
    webRoot: PAGE,
    ...(runner && { runner: { entry: CLI } }),
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  try {
    const page = await context.newPage();
    const changing: string[] = [];
    const errors: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET")
        changing.push(`${request.method()} ${new URL(request.url()).pathname}`);
    });
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    await page.goto(`${r.origin}/`);
    await body({ page, origin: r.origin, changing, errors });
  } finally {
    await context.close();
  }
}

const shot = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOTS, `next-first-run-${name}.png`) });
const title = (page: Page, text: string) =>
  page.getByRole("heading", { level: 1, name: text }).waitFor();

describe("from an empty home to a first task", () => {
  it("a person registers a factory, gives its repository a folder, and queues a task, by clicks alone", async () => {
    const m = machine("first");
    await opened(m.home, async ({ page, origin, changing, errors }) => {
      // Nothing is registered, and the page says so and leads to the first step.
      await page
        .getByText("No factory is registered on this machine.")
        .waitFor();
      await page.getByRole("link", { name: "Set up a factory" }).click();
      await title(page, "Create a factory");
      expect(new URL(page.url()).pathname).toBe("/setup");
      const machineSays = page.getByRole("complementary", {
        name: "This machine",
      });
      await machineSays.getByText("no factory yet").waitFor();
      await machineSays.getByText("claude-code").waitFor();
      await shot(page, "1-create");

      // A folder that is no factory is refused at the field, in the words that were typed.
      const folder = page.getByLabel("The factory's folder");
      await folder.fill(m.clone);
      await page.getByRole("button", { name: "Continue" }).click();
      await page.locator('.kit-wizard-hint[data-error="true"]').waitFor();
      expect(await folder.getAttribute("aria-invalid")).toBe("true");
      await shot(page, "1-refused");

      await folder.fill(m.factory);
      await page.getByRole("button", { name: "Continue" }).click();
      await title(page, "Set up your factory");
      const config = () => readConfig(personEnv({ OFS_HOME: m.home }));
      expect(config().factories).toMatchObject([
        { name: m.name, path: realpathSync(m.factory) },
      ]);
      const id = config().factories[0]?.id ?? "";
      expect(new URL(page.url()).pathname).toBe(`/setup/${id}/repositories`);

      // Its repository has no checkout; it takes the clone's folder.
      const rows = page.getByRole("list", {
        name: "The factory's repositories",
      });
      await rows.getByText("no checkout on this machine").waitFor();
      await shot(page, "2-no-checkout");
      await rows.getByRole("button", { name: "Choose folder…" }).click();
      await page
        .getByLabel("The folder of the checkout of example-org/web")
        .fill(m.clone);
      await rows.getByRole("button", { name: "Use folder" }).click();
      await rows.getByText("has a checkout on this machine").waitFor();
      await shot(page, "2-checkout");

      await page.getByRole("link", { name: "Continue" }).click();
      await title(page, "Meet your factory's blueprint");
      await page.getByRole("img", { name: /^The blueprint of/ }).waitFor();
      await shot(page, "3-blueprint");

      await page.getByRole("link", { name: "Continue" }).click();
      // No runner is alive: the factory is ready, and the page gives the command that starts one.
      await title(page, "Ready to run");
      await page
        .getByRole("list", { name: "Checks of this machine" })
        .getByText("Runner not running")
        .waitFor();
      expect(await page.locator(".kit-command-text").textContent()).toBe(
        "ofs start",
      );
      await shot(page, "4-ready");

      // The first task, from the frame's own page.
      await page.getByRole("link", { name: /start your first task/ }).click();
      await page.waitForURL(`${origin}/${id}/new-task`);
      await page.getByRole("heading", { level: 1 }).waitFor();
      await page.getByLabel("Request").fill("Say hello in the README");
      await page.getByRole("button", { name: "Start task" }).click();
      await page.waitForURL(/\/tasks\/t-/);
      await shot(page, "5-queued");

      expect(changing).toEqual([
        `POST ${REGISTER_PATH}`,
        `POST ${REGISTER_PATH}`,
        `POST ${CHECKOUT_PATH}`,
        `POST ${START_PATH}`,
      ]);
      const overview = Queue.parse(
        await (await fetch(`${origin}/api/overview`)).json(),
      );
      expect(overview.queued).toBe(1);
      expect(overview.machine.runtimeAlive).toBe(false);
      // The refusal is a 422, which the browser logs; nothing else is an error.
      expect(errors.filter((text) => !text.includes("422"))).toEqual([]);
    });
  });

  it("a control room an agent started registers nothing: the field gives the command", async () => {
    const m = machine("agent");
    await opened(
      m.home,
      async ({ page, origin, changing }) => {
        await page.goto(`${origin}/setup`);
        await title(page, "Create a factory");
        await page.getByLabel("The factory's folder").fill("~/code/shop");
        const go = page.getByRole("button", { name: "Continue" });
        expect(await go.getAttribute("aria-disabled")).toBe("true");
        await go.click({ force: true });
        await page.getByLabel("The factory's folder").press("Enter");
        expect(await page.locator(".kit-command-text").textContent()).toBe(
          "ofs register ~/code/shop",
        );
        await shot(page, "1-agent");
        expect(changing).toEqual([]);
        expect(readConfig(personEnv({ OFS_HOME: m.home })).factories).toEqual(
          [],
        );
      },
      AGENT,
    );
  });

  it("the Dashboard leads to the first step, and takes the folder of a repository that has none", async () => {
    const m = machine("dash");
    await opened(m.home, async ({ page, origin, changing }) => {
      const r = await fetch(`${origin}/api/session`);
      const { token = "" } = Session.parse(await r.json());
      await fetch(`${origin}${REGISTER_PATH}`, {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          "x-ofs-act-token": token,
        },
        body: JSON.stringify({ path: m.factory }),
      });
      await page.goto(`${origin}/`);
      const add = page.getByRole("link", { name: "Add a factory" });
      expect(await add.getAttribute("href")).toBe("/setup");
      await page.getByText("Can't run on this machine yet").waitFor();
      await page.getByText(/^No checkout of/).waitFor();
      await shot(page, "dashboard-fix");
      await page.getByRole("button", { name: "Choose folder…" }).click();
      await page.getByLabel(/^The folder of/).fill(m.clone);
      await page.getByRole("button", { name: "Use folder" }).click();
      await page.getByText("Can't run on this machine yet").waitFor({
        state: "detached",
      });
      expect(changing).toEqual([`POST ${CHECKOUT_PATH}`]);
      await shot(page, "dashboard-fixed");
    });
  });
});

/** A factory that is registered and whose repository has its folder: the last step's address. */
async function setUp(
  origin: string,
  m: ReturnType<typeof machine>,
): Promise<string> {
  const said = Session.parse(
    await (await fetch(`${origin}/api/session`)).json(),
  );
  const send = (path: string, body: unknown) =>
    fetch(`${origin}${path}`, {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        "x-ofs-act-token": said.token ?? "",
      },
      body: JSON.stringify(body),
    });
  await send(REGISTER_PATH, { path: m.factory });
  await send(CHECKOUT_PATH, { repository: "example-org/web", path: m.clone });
  const overview = z
    .object({ factories: z.array(z.object({ id: z.string() })) })
    .parse(await (await fetch(`${origin}/api/overview`)).json());
  return `${origin}/setup/${overview.factories[0]?.id}/ready`;
}

/** Where an element is drawn. */
async function box(found: ReturnType<Page["locator"]>) {
  const at = await found.boundingBox();
  if (at === null) throw new Error("not drawn");
  return at;
}

const middle = (at: { y: number; height: number }) => at.y + at.height / 2;

/** The command, its Copy button and Start runner stand in one row, the button after the command. */
async function sameRow(page: Page): Promise<void> {
  const row = page.locator(".kit-wparts-under-row");
  const command = await box(row.locator(".kit-command"));
  const text = await box(row.locator(".kit-command-text"));
  const copy = await box(row.getByRole("button", { name: "Copy" }));
  const start = await box(row.getByRole("button", { name: "Start runner" }));
  expect(start.x).toBeGreaterThanOrEqual(command.x + command.width);
  for (const part of [command, text, copy]) {
    expect(middle(part)).toBeGreaterThan(start.y);
    expect(middle(part)).toBeLessThan(start.y + start.height);
  }
}

describe("the runner, from the last step", () => {
  it("a person starts it by a click, with no task queued, and the step says that the factory runs", async () => {
    const m = machine("runner");
    await opened(
      m.home,
      async ({ page, origin, changing }) => {
        await page.goto(await setUp(origin, m));
        await title(page, "Ready to run");
        const start = page.getByRole("button", { name: "Start runner" });
        await start.scrollIntoViewIfNeeded();
        await sameRow(page);
        await shot(page, "4-runner-step");
        await page.emulateMedia({ colorScheme: "dark" });
        await shot(page, "4-runner-step-dark");
        await page.emulateMedia({ colorScheme: "light" });
        // One row down to the narrowest window the pages are drawn for.
        await page.setViewportSize({ width: 390, height: 844 });
        await start.scrollIntoViewIfNeeded();
        await sameRow(page);
        await shot(page, "4-runner-step-narrow");
        await page.setViewportSize({ width: 1440, height: 900 });
        await start.click();
        await title(page, "Factory running!");
        const runner = z
          .object({ alive: z.boolean(), pid: z.number() })
          .parse(await (await fetch(`${origin}${RUNNER_PATH}`)).json());
        endBeforeRemoval(runner.pid);
        expect(alive(runner.pid)).toBe(true);
        await page
          .getByRole("button", { name: "Start runner" })
          .waitFor({ state: "detached" });
        await shot(page, "4-runner-started");
        expect(changing).toEqual([`POST ${RUNNER_ACT_PATH}/start`]);
        // Nothing was queued, so no agent ran: the runner is ended here.
        process.kill(runner.pid, "SIGKILL");
        await exited(runner.pid);
      },
      PERSON,
      true,
    );
  });

  it("a control room an agent started gets the command, and its click sends nothing", async () => {
    const m = machine("runner-agent");
    const person = await room(m.home, PERSON, { webRoot: PAGE });
    const address = await setUp(person.origin, m);
    await opened(
      m.home,
      async ({ page, origin, changing }) => {
        await page.goto(`${origin}${new URL(address).pathname}`);
        await title(page, "Ready to run");
        await sameRow(page);
        await page.getByRole("button", { name: "Start runner" }).click();
        const shown = page.getByRole("dialog", { name: "Start the runner" });
        await shown.getByText("ofs start").waitFor();
        await shot(page, "4-runner-agent");
        expect(changing).toEqual([]);
      },
      AGENT,
      true,
    );
  });
});

describe("the states of the first-run pages over their made-up server", () => {
  it.each([
    ["empty", "Create a factory"],
    ["no-checkout", "Set up your factory"],
    ["blueprint", "Meet your factory's blueprint"],
    ["running", "Factory running!"],
  ])(
    "%s fills the window in two halves side by side, and nothing is wider than the window",
    async (state, heading) => {
      const m = machine(`state-${state}`);
      await opened(m.home, async ({ page, origin, errors }) => {
        await page.goto(`${origin}/workbench/setup?state=${state}`);
        await title(page, heading);
        const halves = await page.evaluate<number[][]>(
          "['.kit-wizard-left', '.kit-wizard-right'].map((half) => { const box = document.querySelector(half).getBoundingClientRect(); return [Math.round(box.x), Math.round(box.width)]; })",
        );
        const [left = NaN, leftWidth = NaN, right = NaN, rightWidth = NaN] =
          halves.flat();
        expect([left, right]).toEqual([0, leftWidth]);
        expect(leftWidth + rightWidth).toBe(1440);
        expect(
          await page.evaluate<boolean>(
            "document.documentElement.scrollWidth <= window.innerWidth",
          ),
        ).toBe(true);
        await shot(page, `state-${state}`);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(100);
        expect(
          await page.evaluate<boolean>(
            "document.documentElement.scrollWidth <= window.innerWidth",
          ),
        ).toBe(true);
        await shot(page, `state-${state}-narrow`);
        expect(errors).toEqual([]);
      });
    },
  );
});

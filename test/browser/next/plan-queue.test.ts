// @module-tag ordinary
/**
 * The queue on the tab Plans changed in a real browser, on the real server over a scratch home: the
 * drag within a lane, to another and to the Backlog, the lanes, the pauses, and all of it with the
 * keyboard alone at the width of a phone. What was done is read back from the queue, and from the
 * page after a reload. What the page says: `app/src/plans/board.test.tsx`; its states and sizes:
 * `plans.test.ts`.
 */
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { draftedIn } from "../../app/queue-helpers.js";
import { useTemp } from "../../runtime/helpers.js";

/** The page as built (`npm run test:browser` builds first). */
const PAGE = join(import.meta.dirname, "../../../dist/app/page");
const temp = useTemp();

let browser: Browser;
beforeAll(async () => {
  const channel = process.env["OFS_UI_BROWSER"] ?? "chrome";
  browser = await chromium.launch(channel === "chromium" ? {} : { channel });
});
afterAll(() => browser?.close());

/**
 * Main has X-1, which runs, X-2 and the feature Find of two, X-rank after X-find; Side has X-s, and the
 * Backlog X-later.
 */
async function queued(dir: string) {
  const q = await draftedIn(dir, { webRoot: PAGE });
  const add = (key: string, ...more: string[]) =>
    q.person("add", key, "--title", `Task ${key}`, ...more);
  const find = ["--lane", "Main", "--feature", "Find"];
  await add("X-find", ...find);
  await add("X-rank", ...find, "--after", "X-find");
  await add("X-s", "--lane", "Side");
  await add("X-later", "--backlog");
  await q.start("X-1");
  return q;
}
type Queued = Awaited<ReturnType<typeof queued>>;

async function onBoard(
  body: (page: Page, queue: Queued) => Promise<void>,
  size: { readonly width: number; readonly height?: number } = { width: 1280 },
) {
  const queue = await queued(temp("plan-queue"));
  const context = await browser.newContext({
    viewport: { height: 1000, ...size },
    reducedMotion: "reduce",
  });
  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("console", (said) => {
      if (said.type() === "error") errors.push(said.text());
    });
    page.on("pageerror", ({ message }) => errors.push(message));
    await page.goto(`${queue.r.origin}/${queue.factory}/tasks?tab=plans`);
    await row(page, "X-rank").waitFor();
    await body(page, queue);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
}

const board = (page: Page) => page.getByRole("region", { name: "Queue" });
const row = (page: Page, key: string) =>
  board(page).locator(`[data-key="${key}"]`);
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const undo = async (page: Page) => {
  await button(page, "Undo").click();
  await page.getByRole("dialog", { name: "Undone" }).waitFor();
};

const seen = (tasks: readonly string[]) =>
  tasks.toSorted((a, b) => Number(b === "X-1") - Number(a === "X-1"));
/**
 * Where every task stands by the queue. X-1 runs: the page draws it over what waits, wherever the
 * order has it.
 */
const places = async (
  queue: Queued,
): Promise<Record<string, readonly string[]>> => {
  const { lanes, pool, backlog } = await queue.read();
  return {
    ...Object.fromEntries(lanes.map(({ name, tasks }) => [name, seen(tasks)])),
    ...(lanes.length === 0 && { Queue: seen(pool?.tasks ?? []) }),
    Backlog: backlog,
  };
};
/** The same by the rows of the page, from the top down. */
const drawn = (page: Page) =>
  page.evaluate<Record<string, string[]>>(`(() => {
    // Past the second feature of a list they are closed at first.
    for (const closed of document.querySelectorAll(".ofs-queue .ofs-draft-fold[aria-expanded=false]")) closed.click();
    const found = {};
    for (const list of document.querySelectorAll(".ofs-queue [data-place]")) {
      const name = { pool: "Queue", backlog: "Backlog" }[list.dataset.place] ?? list.dataset.place.replace("lane ", "");
      (found[name] ??= []).push(...[...list.querySelectorAll("[data-key]")].map((one) => one.dataset.key));
    }
    return found;
  })()`);

/** Both say the same, now and after a reload. */
async function stands(
  page: Page,
  queue: Queued,
  expected: Record<string, string[]>,
) {
  await expect.poll(() => places(queue)).toEqual(expected);
  await expect.poll(() => drawn(page)).toEqual(expected);
  await page.reload();
  await board(page).waitFor();
  await expect.poll(() => drawn(page)).toEqual(expected);
}

const FIRST = {
  Main: ["X-1", "X-2", "X-find", "X-rank"],
  Side: ["X-s"],
  Backlog: ["X-later"],
};

const middle = async (page: Page, selector: string) => {
  const box = await page.locator(selector).first().boundingBox();
  if (box === null) throw new Error(`${selector} is not on the page`);
  return {
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
    top: box.y,
  };
};
/** Holds the row of a task over a place, `body` looks, and lets it go. */
async function drag(
  page: Page,
  key: string,
  to: { readonly x: number; readonly y: number },
  body: () => Promise<void> = async () => {},
) {
  const from = await middle(page, `.ofs-queue [data-key="${key}"]`);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x + 20, to.y + 20, { steps: 5 });
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await body();
  await page.mouse.up();
}

/** What has the focus, by its name or its words. */
const focused = (page: Page) =>
  page.evaluate<string>(
    "document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? ''",
  );

describe("the queue with the mouse", () => {
  it("AC1, AC5: a task is dragged to another lane and to the Backlog, what comes along is named before, and Undo puts it back", async () => {
    await onBoard(async (page, queue) => {
      const side = await middle(page, '.ofs-queue [data-key="X-s"]');
      const ghost = page.locator(".ofs-draft-ghost");
      await drag(page, "X-rank", { x: side.x, y: side.top + 4 }, async () => {
        await ghost.getByText("Needs Task X-find").waitFor();
        expect(await ghost.innerText()).toContain("+1");

        expect(
          await row(page, "X-find").getAttribute("data-lit"),
        ).not.toBeNull();
        expect(
          await page.locator('.ofs-queue [data-drop="before"]').count(),
        ).toBe(1);
      });
      const said = page.getByRole("dialog", { name: "Moved 2 tasks" });
      await said.getByText("with Task X-find").waitFor();
      const beside = {
        ...FIRST,
        Main: ["X-1", "X-2"],
        Side: ["X-find", "X-rank", "X-s"],
      };
      await expect.poll(() => places(queue)).toEqual(beside);
      await undo(page);
      await stands(page, queue, FIRST);

      // Over what needs it nothing would change, and it says so.
      await drag(
        page,
        "X-find",
        await middle(page, '.ofs-queue [data-key="X-find"]'),
        () => ghost.getByText("Stays where it is").waitFor(),
      );
      // A drag may leave text selected. Pressed there, the browser would begin a drag of its own.
      await page.evaluate(
        "getSelection().selectAllChildren(document.querySelector('.ofs-queue'))",
      );
      await drag(
        page,
        "X-find",
        await middle(page, '.ofs-queue [data-key="X-later"]'),
        () => ghost.getByText("Needed by Task X-rank").waitFor(),
      );
      await expect
        .poll(async () => (await places(queue))["Backlog"]?.toSorted())
        .toEqual(["X-find", "X-later", "X-rank"]);
      await undo(page);
      await stands(page, queue, FIRST);
    });
  });

  it("AC1, AC7: a drag that is given up and one of a task that runs move nothing", async () => {
    await onBoard(async (page, queue) => {
      const { version } = await queue.read();
      const side = await middle(page, '.ofs-queue [data-key="X-s"]');
      const ghost = page.locator(".ofs-draft-ghost");
      await drag(page, "X-2", side, async () => {
        await ghost.waitFor();
        await page.keyboard.press("Escape");
        await ghost.waitFor({ state: "detached" });
      });
      await drag(page, "X-1", side, async () => {
        expect(await ghost.count()).toBe(0);
      });
      expect((await queue.read()).version).toBe(version);
      expect(await drawn(page)).toEqual(FIRST);
    });
  });

  it("AC3, AC4: lanes come and go down to none, no task is lost, and a new lane takes the queue over", async () => {
    await onBoard(async (page, queue) => {
      const erase = async (lane: string) => {
        await button(page, `${lane} menu`).click();
        await page.getByRole("menuitem", { name: "Delete lane" }).click();
        const asked = page.getByRole("dialog", { name: `Delete ${lane}?` });
        const goes = asked.getByRole("listitem");
        await goes.first().waitFor();
        const words = await goes.allInnerTexts();
        await asked.getByRole("button", { name: "Delete lane" }).click();
        await asked.waitFor({ state: "detached" });
        return words.map((one) => one.replaceAll(/\s+/g, " "));
      };
      expect(await erase("Main")).toEqual([
        "3 waiting tasks Backlog",
        "1 running Side",
      ]);
      const rest = ["X-later", "X-2", "X-find", "X-rank"];
      await stands(page, queue, { Side: ["X-1", "X-s"], Backlog: rest });
      expect(await erase("Side")).toEqual([
        "1 waiting task Backlog",
        "1 running Queue",
      ]);
      await stands(page, queue, { Queue: ["X-1"], Backlog: [...rest, "X-s"] });
      const { tasks } = await queue.read();
      expect(tasks.find(({ key }) => key === "X-1")?.state).toBe("started");

      const pool = await middle(page, '.ofs-queue-cell[data-band="next"]');
      await drag(page, "X-s", pool);
      await expect.poll(() => row(page, "X-s").count()).toBe(1);
      await expect
        .poll(async () => (await places(queue))["Queue"])
        .toEqual(["X-1", "X-s"]);
      const next = await middle(page, '.ofs-queue [data-key="X-s"]');
      await drag(page, "X-2", next);
      await stands(page, queue, {
        Queue: ["X-1", "X-2", "X-s"],
        Backlog: ["X-later", "X-find", "X-rank"],
      });
      await button(page, "New lane").click();
      await page.keyboard.type("Work");
      await page.keyboard.press("Enter");
      await stands(page, queue, {
        Work: ["X-1", "X-2", "X-s"],
        Backlog: ["X-later", "X-find", "X-rank"],
      });
    });
  });
});

it("AC8: with the keyboard alone at 360 px everything can be done, and it is there after a reload", async () => {
  await onBoard(
    async (page, queue) => {
      /** Presses the button that has this name, and gives the menu it opens the time to take the focus. */
      const press = async (name: string) => {
        await button(page, name).focus();
        await page.keyboard.press("Enter");
      };
      const choose = async (menu: string, item: RegExp) => {
        await press(menu);
        const one = page.getByRole("menuitem", { name: item });
        await one.waitFor();
        await expect
          .poll(() => page.evaluate("document.activeElement?.role"))
          .toMatch(/^menu/);
        await expect
          .poll(async () => {
            const [at = ""] = await page
              .locator("[role=menuitem]:focus")
              .allInnerTexts();
            if (item.test(at)) return true;
            await page.keyboard.press("ArrowDown");
            return false;
          })
          .toBe(true);
        await page.keyboard.press("Enter");
        await one.waitFor({ state: "detached" });
      };
      // A step up brings what it needs along; the focus stays with the task.
      await button(page, "Move Task X-rank").focus();
      await page.keyboard.press("Alt+ArrowUp");
      await expect
        .poll(async () => (await places(queue))["Main"])
        .toEqual(["X-1", "X-find", "X-rank", "X-2"]);
      await expect.poll(() => focused(page)).toBe("Move Task X-rank");
      await button(page, "Move X-2").focus();
      for (const main of [
        ["X-1", "X-find", "X-2", "X-rank"],
        ["X-1", "X-2", "X-find", "X-rank"],
      ]) {
        await page.keyboard.press("Alt+ArrowUp");
        await expect
          .poll(async () => (await places(queue))["Main"])
          .toEqual(main);
        await expect.poll(() => focused(page)).toBe("Move X-2");
      }
      await stands(page, queue, FIRST);

      await choose("Move Task X-rank", /Move to Side/);
      await expect
        .poll(async () => (await places(queue))["Side"])
        .toEqual(["X-find", "X-rank", "X-s"]);
      await expect.poll(() => focused(page)).toBe("Move Task X-rank");
      await choose("Move Task X-s", /Move to Backlog/);
      await expect.poll(() => focused(page)).toBe("Move Task X-s");
      await choose("Move Task X-later to a lane", /Move to Main/);
      await expect.poll(() => focused(page)).toBe("Move Task X-later");
      await stands(page, queue, {
        Main: ["X-1", "X-2", "X-later"],
        Side: ["X-find", "X-rank"],
        Backlog: ["X-s"],
      });
      await choose("Move X-2", /Move to Backlog/);
      await press("Undo");
      await expect
        .poll(async () => (await places(queue))["Backlog"])
        .toEqual(["X-s"]);

      await press("New lane");
      await expect.poll(() => focused(page)).toBe("Lane name");
      await page.keyboard.type("Fixes");
      await page.keyboard.press("Enter");
      await expect.poll(() => focused(page)).toBe("Fixes menu");
      await choose("Fixes menu", /Move up/);
      await expect.poll(() => focused(page)).toBe("Fixes menu");
      await choose("Side menu", /Rename/);
      await expect.poll(() => focused(page)).toBe("Lane name");
      await page.keyboard.type("Pages");
      await page.keyboard.press("Enter");
      const names = async () =>
        (await queue.read()).lanes.map(({ name }) => name);
      await expect.poll(names).toEqual(["Main", "Fixes", "Pages"]);
      await choose("Fixes menu", /Delete lane/);
      await expect.poll(names).toEqual(["Main", "Pages"]);

      // Each pause is one of its own: the queue resumed leaves the lane and the task as they are.
      await press("Pause queue");
      await button(page, "Resume queue").waitFor();
      await choose("Pages menu", /Pause lane/);
      await button(page, "Resume Pages").waitFor();
      await choose("Move Task X-later", /Pause/);
      await button(page, "Resume Task X-later").waitFor();
      await page.reload();
      await press("Resume queue");
      await button(page, "Pause queue").waitFor();
      await button(page, "Resume Task X-later").waitFor();
      await press("Resume Pages");
      await button(page, "Resume Pages").waitFor({ state: "detached" });
      await press("Resume Task X-later");
      await button(page, "Resume Task X-later").waitFor({ state: "detached" });
      const { paused, lanes, tasks } = await queue.read();
      expect([paused, ...lanes.map((lane) => lane.paused)]).toEqual([
        false,
        false,
        false,
      ]);
      expect(tasks.filter((task) => task.paused)).toEqual([]);

      // What a finger must hit: 44 px each way.
      const small = await page.evaluate<string[]>(
        `[...document.querySelectorAll(".ofs-queue :is([data-grip], .ofs-queue-act, .ofs-queue-acts button)")]
          .filter((e) => e.getBoundingClientRect().height < 44 || e.getBoundingClientRect().width < 44)
          .map((e) => e.getAttribute("aria-label") ?? e.textContent)`,
      );
      expect(small).toEqual([]);
    },
    { width: 360, height: 800 },
  );
});

/** The lanes, what is kept for other work, and the factory's number, by the queue. */
const slots = async (queue: Queued) => {
  const { lanes, slots: has } = await queue.read();
  const { total, benchmarks, automations, repairs } = has;
  return {
    lanes: lanes.map((lane) => lane.slots),
    kept: [benchmarks, automations, repairs],
    total,
  };
};
const line = (page: Page) =>
  page.getByRole("slider", { name: "Slots between Main and Side" });
const between = (page: Page) => line(page).getAttribute("aria-valuetext");

describe("the slots", () => {
  it("AC1: a line that is dragged takes slots from one lane to the other, and Escape leaves them", async () => {
    await onBoard(async (page, queue) => {
      await queue.allow(4);
      await queue.person("slots", "total", "4");
      await expect.poll(() => between(page)).toBe("Main 2, Side 2");
      const pull = async (lanes: number) => {
        const { x, y } = await middle(page, ".ofs-slots-line");
        const bar = await page.locator(".ofs-slots-bar").boundingBox();
        if (bar === null) throw new Error("no bar");
        // A press beside the line, not on what is drawn of it, takes hold of it too.
        const from = x + 13;
        await page.mouse.move(from, y);
        await page.mouse.down();
        await page.mouse.move(from + (bar.width * lanes) / 4, y, { steps: 4 });
      };
      await pull(-2);
      expect(await between(page)).toBe("Main 0, Side 4");
      await page.keyboard.press("Escape");
      expect(await between(page)).toBe("Main 2, Side 2");
      await page.mouse.up();
      await pull(1);
      await page.mouse.up();
      await expect.poll(async () => (await slots(queue)).lanes).toEqual([3, 1]);
      await page.reload();
      await expect.poll(() => between(page)).toBe("Main 3, Side 1");
    });
  });

  it("AC1, AC2, AC6: at 360 px every number is changed with the keyboard alone, the focus stays, and it is so after a reload", async () => {
    await onBoard(
      async (page, queue) => {
        const press = async (name: string, times = 1) => {
          await button(page, name).focus();
          for (let at = 0; at < times; at += 1)
            await page.keyboard.press("Enter");
          expect(
            await page.evaluate(
              "document.activeElement.getAttribute('aria-label')",
            ),
          ).toBe(name);
        };
        await queue.person("slots", "total", "2");
        await queue.allow(6);
        await page.reload();
        await row(page, "X-rank").waitFor();
        await press("More slots in this factory", 4);
        await expect.poll(async () => (await slots(queue)).total).toBe(6);
        await press("Fewer slots for Main", 2);
        await expect
          .poll(async () => (await slots(queue)).lanes)
          .toEqual([1, 5]);
        await line(page).focus();
        await page.keyboard.press("ArrowRight");
        await expect
          .poll(async () => (await slots(queue)).lanes)
          .toEqual([2, 4]);
        const other = page.getByRole("button", { name: /^Other work/ });
        await other.focus();
        await page.keyboard.press("Enter");
        const asked = page.getByRole("dialog", { name: "Reserve slots" });
        await asked.waitFor();
        await press("More slots for Benchmarks");
        await press("More slots for Repairs of main");
        const now = { lanes: [1, 3], kept: [1, 0, 1], total: 6 };
        await expect.poll(() => slots(queue)).toEqual(now);
        await expect
          .poll(() => asked.getByRole("status").innerText())
          .toBe(
            "6 slots: Main 1 slot, Side 3 slots, Benchmarks 1 slot, Repairs of main 1 slot",
          );
        await page.keyboard.press("Escape");
        await asked.waitFor({ state: "detached" });
        await expect
          .poll(() =>
            other.evaluate((one) => one === one.ownerDocument.activeElement),
          )
          .toBe(true);
        await page.reload();
        await expect.poll(() => between(page)).toBe("Main 1, Side 3");
        expect(await other.innerText()).toMatch(/2 reserved/);
      },
      { width: 360, height: 800 },
    );
  });
});

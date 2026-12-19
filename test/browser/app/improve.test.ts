/**
 * Improve on the new page in a real browser: one factory's patterns, candidates first, with the
 * thresholds and the propose command; the proposals and one opened (its changes, the events
 * behind them, the diff, the bench and the dismiss command) and a refused one; record text with
 * markup shown as text; both commands copied with the keyboard only; a factory with no signal;
 * and the navigation. Ported from "improve" of `../ui.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MARKUP_SCRIPT } from "../../../src/ui/fixture/make-fixture-home.js";
import { watchedPage, type Setup, type Watched } from "../helpers.js";
import { expectClean, mainText, open, setupApp } from "./support.js";
import {
  WAIT,
  factoryId,
  focusOutline,
  tabUntil,
  type FactoryRole,
} from "./support-factory.js";

let s: Setup;
const f = (role: FactoryRole) => factoryId(s, role);
const im = () => s.manifest.improve;

beforeAll(async () => {
  s = await setupApp();
}, 120_000);
afterAll(async () => {
  await s?.close();
});

/** The rows of the task list. */
const taskRows = (w: Watched) =>
  w.page.getByRole("table", { name: "Tasks" }).locator("tbody tr");

/** The open proposal, beside the list. */
const panel = (w: Watched) => w.page.locator("#improve-proposal");

/** Opens a proposal of the list by its id and waits until it has loaded. */
async function openProposal(w: Watched, id: string): Promise<void> {
  await w.page.locator(`[data-key="proposal:${id}"]`).click();
  await panel(w)
    .getByRole("heading", { name: new RegExp(id) })
    .first()
    .waitFor();
}

async function patterns(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, `#/improve?factory=${f("docs")}`, "Candidates");
    const text = await mainText(w);
    // The thresholds in force, and the sentence that says what a candidate is.
    expect(text).toContain(
      "A pattern is a candidate with at least 3 signals from 2 different tasks (x-ofs.improve).",
    );
    expect(text).toContain("8 signals counted");
    expect(text).toContain("3 signals used by a merged or dismissed proposal");
    // Every candidate stands before the patterns under the thresholds.
    const order = (id: string) => text.indexOf(id);
    expect(order(im().patterns.rollup)).toBeGreaterThanOrEqual(0);
    expect(order(im().patterns.rollup)).toBeLessThan(
      order(im().patterns.underThreshold),
    );
    const candidates = w.page
      .getByRole("region", { name: /^Candidates/ })
      .locator("[data-pattern]");
    expect(await candidates.count()).toBe(3);
    expect(await w.page.locator("[data-pattern]").count()).toBe(4);
    expect(
      await w.page
        .getByRole("region", { name: /^Other patterns/ })
        .locator(`[data-pattern="${im().patterns.underThreshold}"]`)
        .count(),
    ).toBe(1);
    // What each pattern is: its label, its counts, the roll-up with its largest members.
    expect(text).toContain("there is no stage rewrite");
    expect(text).toContain("visit limit reached");
    expect(text).toContain("roll-up of 2 patterns");
    expect(text).toContain("5 signals");
    expect(text).toContain("4 tasks");
    // A candidate with no open proposal carries the exact command and says who may run it.
    expect(text).toContain(
      `ofs improve --pattern ${im().patterns.candidate} --factory docs-site`,
    );
    expect(text).toContain(
      "Only a person starts a proposal, in their own terminal, and it runs one agent session.",
    );
    // The pattern a proposal is open on says so instead.
    expect(text).toContain(`open proposal ${im().proposals.open}`);
    expect(text).not.toContain(
      `ofs improve --pattern ${im().patterns.proposed} --factory`,
    );
    // Each pattern links to exactly the tasks behind it.
    const link = w.page
      .locator(`[data-pattern="${im().patterns.candidate}"]`)
      .getByRole("link", { name: /show the tasks behind pattern/ });
    expect(await link.getAttribute("href")).toMatch(/^#\/tasks\?ids=t-/);
    await link.click();
    await w.page
      .getByText("These are the 3 tasks behind one number or one pattern")
      .waitFor();
    await expect.poll(() => taskRows(w).count(), WAIT).toBe(3);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

/** The list of proposals, newest first, with their state, cost and where each change is. */
async function expectProposalList(w: Watched): Promise<void> {
  const text = await mainText(w);
  expect(await w.page.locator("[data-proposal]").count()).toBe(3);
  expect(text.indexOf(im().proposals.open)).toBeLessThan(
    text.indexOf(im().proposals.dismissed),
  );
  expect(text).toContain("$0.0463");
  expect(text).toContain("not reported");
  expect(text).toContain(`branch ofs/improve-${im().proposals.open}`);
  expect(text).toContain("proposal.patch");
  const states = {
    open: im().proposals.open,
    refused: im().proposals.refused,
    dismissed: im().proposals.dismissed,
  };
  for (const [state, id] of Object.entries(states))
    expect(
      await w.page
        .locator(`[data-proposal="${id}"] [data-slot="proposal-state-label"]`)
        .textContent(),
      state,
    ).toBe(state);
}

/** The open proposal: its changes and the events behind each, the diff, bench and dismiss. */
async function expectOpenProposal(w: Watched): Promise<void> {
  const text = (await panel(w).textContent()) ?? "";
  expect(text).toContain("factory.yaml");
  expect(text).toContain("workers/reviewer/worker.md");
  expect(text).toContain("expected to prevent:");
  expect(text).toContain(im().patterns.proposed);
  // Each change names the pattern and the events behind it, and each event id links to the
  // task's timeline at that event.
  const changes = panel(w).locator('[data-slot="change"]');
  expect(await changes.count()).toBe(2);
  const events = changes
    .first()
    .locator('[data-slot="change-events"]')
    .getByRole("link");
  expect(await events.count()).toBe(3);
  expect(await events.first().getAttribute("href")).toMatch(
    /^#\/task\/t-[a-z0-9]+\/e-e-[a-z0-9]+$/,
  );
  // The record holds no diff, so the command to read it is there instead — and never run here.
  expect(text).toMatch(/git diff [0-9a-f]{40}\.\.\.ofs\/improve-/);
  // The exact bench commands, and the command that dismisses it, each with a copy button.
  expect(text).toContain("ofs bench smoke --factory ");
  expect(text).toContain(
    `ofs improve dismiss ${im().proposals.open} --factory docs-site`,
  );
  expect(text).toContain(
    "Only a person dismisses a proposal, in their own terminal.",
  );
  expect(
    await panel(w)
      .getByRole("button", {
        name: `Copy: ofs improve dismiss ${im().proposals.open} --factory docs-site`,
      })
      .count(),
  ).toBe(1);
  expect(
    await panel(w)
      .getByRole("button", { name: /^Copy: ofs bench smoke --factory / })
      .count(),
  ).toBeGreaterThan(0);
}

async function proposals(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, `#/improve?factory=${f("docs")}`, "Proposals");
    await expectProposalList(w);
    // Open it: its changes, with the pattern and the events behind each.
    await openProposal(w, im().proposals.open);
    await expectOpenProposal(w);
    expect(w.page.url()).toContain(`proposal=${im().proposals.open}`);
    // A refused proposal shows the reasons the runtime gave and nothing it kept.
    await w.page
      .locator(`[data-key="proposal:${im().proposals.refused}"]`)
      .click();
    await w.page.getByText("Why the runtime refused it").waitFor();
    const text = (await panel(w).textContent()) ?? "";
    expect(text).toContain("a proposal may only lower it");
    expect(text).toContain("may not change a scorer");
    expect(text).toContain("Nothing was kept");
    expect(text).toContain("There is no diff to read");
    expect(text).not.toContain("ofs improve dismiss");
    expect(text).not.toContain("git diff");
    // The open proposal is in the address, so it can be linked to: it opens on a fresh load.
    await open(
      s,
      w,
      `#/improve?factory=${f("docs")}&proposal=${im().proposals.open}`,
      `Proposal ${im().proposals.open}`,
    );
    await expect
      .poll(async () => (await panel(w).textContent()) ?? "", WAIT)
      .toContain("workers/reviewer/worker.md");
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function markupAsText(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, `#/improve?factory=${f("docs")}`, "Proposals");
    await expect.poll(() => mainText(w), WAIT).toContain(MARKUP_SCRIPT);
    await openProposal(w, im().proposals.open);
    await expect
      .poll(async () => (await panel(w).textContent()) ?? "", WAIT)
      .toContain(MARKUP_SCRIPT);
    expect(await w.page.locator("main script").count()).toBe(0);
    expect(await w.page.locator("main img").count()).toBe(0);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function copyByKeyboard(): Promise<void> {
  const w = await watchedPage(s, { clipboard: true });
  try {
    await open(s, w, `#/improve?factory=${f("docs")}`, "Candidates");
    let found = await tabUntil(
      w.page,
      "a.tagName === 'BUTTON' && /^Copy: ofs improve --pattern /.test(a.getAttribute('aria-label') || '') && !!a.closest('[data-pattern]')",
      80,
    );
    expect(found, "a Copy button of a candidate is reachable with Tab").toBe(
      true,
    );
    expect(await focusOutline(w.page)).not.toBe("none");
    await w.page.keyboard.press("Enter");
    await expect
      .poll(
        () => w.page.evaluate<string>("navigator.clipboard.readText()"),
        WAIT,
      )
      .toBe(
        `ofs improve --pattern ${im().patterns.rollup} --factory docs-site`,
      );
    // And the dismiss command of the open proposal, reached the same way.
    await openProposal(w, im().proposals.open);
    found = await tabUntil(
      w.page,
      "a.tagName === 'BUTTON' && /^Copy: ofs improve dismiss/.test(a.getAttribute('aria-label') || '')",
      120,
    );
    expect(
      found,
      "the Copy button of the dismiss command is reachable with Tab",
    ).toBe(true);
    expect(await focusOutline(w.page)).not.toBe("none");
    await w.page.keyboard.press("Enter");
    await expect
      .poll(
        () => w.page.evaluate<string>("navigator.clipboard.readText()"),
        WAIT,
      )
      .toBe(`ofs improve dismiss ${im().proposals.open} --factory docs-site`);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function noSignal(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(
      s,
      w,
      `#/improve?factory=${f("release")}`,
      "No signal in this factory yet",
    );
    const text = await mainText(w);
    expect(text).toContain("ofs improve --report --factory release-train");
    expect(text).toContain("at least 3 signals from 2 different tasks");
    expect(await w.page.locator("[data-pattern]").count()).toBe(0);
    expect(text).toContain("Nobody has started a proposal in this factory yet");
    // The factory control is still there, and moves to one that has signals.
    await w.page
      .getByRole("combobox", { name: "Factory" })
      .selectOption(f("docs"));
    await w.page.getByText("Candidates").first().waitFor();
    await expect
      .poll(() => w.page.url(), WAIT)
      .toContain(`factory=${f("docs")}`);
    await expect
      .poll(() => w.page.locator("[data-pattern]").count(), WAIT)
      .toBe(4);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

async function reachedFromNavigation(): Promise<void> {
  const w = await watchedPage(s);
  try {
    await open(s, w, "#/", "Needs you");
    const nav = w.page.getByRole("navigation", { name: "Views" });
    await nav.getByRole("link", { name: "Improve" }).click();
    await w.page.getByRole("heading", { name: "Improve", level: 1 }).waitFor();
    expect(w.page.url()).toContain("#/improve");
    expect(
      await nav.locator('[aria-current="page"]').getAttribute("title"),
    ).toBe("Improve");
    // The navigation goes to the first registered factory, as the Map link does.
    await expect
      .poll(
        () => w.page.getByRole("combobox", { name: "Factory" }).inputValue(),
        WAIT,
      )
      .toBe(f("storefront"));
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

describe("improve", () => {
  it(
    "shows the patterns of one factory, candidates first, with the thresholds and the command that proposes a change",
    patterns,
  );
  it(
    "lists the proposals newest first and opens one: its changes, the events behind them, the diff, the bench and the dismiss command",
    proposals,
  );
  it(
    "a record text that holds markup is shown as text, and nothing runs or loads",
    markupAsText,
  );
  it(
    "reaches and copies the propose and the dismiss command with the keyboard only",
    copyByKeyboard,
  );
  it(
    "a factory with no signal says so and what to do next; the factory control moves between them",
    noSignal,
  );
  it(
    "the navigation reaches it and marks it as the page shown",
    reachedFromNavigation,
  );
});

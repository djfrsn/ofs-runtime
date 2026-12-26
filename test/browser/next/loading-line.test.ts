// @module-tag ordinary
/**
 * Where the kit's loading line stands (`Content` and `InPlace` in `app/src/kit/data-state.tsx`), in
 * the loading state of each page that draws one in a card: level with the card's title, and in the
 * very place of the line that says the card is empty, so the card is as high before as after.
 */
import type { Page } from "playwright";
import { expect, it } from "vitest";
import { servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const { on } = servedShell();

/** The lines of a card that say it is empty, by the part of the kit that draws them. */
const EMPTY =
  ".kit-cases-none, .kit-meters-none, .ofs-loops-none, .ofs-rows-none, .ofs-metric-empty";
const LOADING = ".kit-loading-said, .ofs-metric-card > .kit-in-place";

interface Line {
  readonly said: string;
  /** From the card's left edge to its title and to the first thing drawn in the line. */
  readonly title: number;
  readonly left: number;
  /** From the card's top, and the line's own height. */
  readonly top: number;
  readonly height: number;
  /** The card's height, without the facts at its foot, which only data has. */
  readonly card: number;
}

/** The line that is seen in each card, by the card's title. */
async function linesOf(page: Page, selector: string) {
  const lines = await page.evaluate<[string, Line][]>(
    `[...document.querySelectorAll('main :is(.kit-box, .ofs-metric-card)')].flatMap((card) => {
      const heading = card.querySelector('h2');
      const line = [...card.querySelectorAll('${selector}')]
        .find((one) => getComputedStyle(one).visibility === 'visible');
      if (!heading || !line) return [];
      const at = card.getBoundingClientRect();
      const box = line.getBoundingClientRect();
      const words = document.createRange();
      words.selectNodeContents(line);
      const foot = card.querySelector('.kit-section-foot');
      return [[heading.textContent, {
        said: line.textContent,
        title: heading.getBoundingClientRect().x - at.x,
        left: words.getBoundingClientRect().x - at.x,
        top: box.y - at.y,
        height: box.height,
        card: at.height - (foot ? foot.getBoundingClientRect().height : 0),
      }]];
    })`,
  );
  return new Map(lines);
}

async function drawn(
  state: string,
  selector: string,
  first: string,
  width = 1280,
) {
  let lines = new Map<string, Line>();
  await on(`/workbench/shell?state=${state}`, async (page) => {
    // High enough that no scrollbar makes one of the two states narrower.
    await page.setViewportSize({ width, height: 3000 });
    await page.getByText(first, { exact: true }).first().waitFor();
    await settled(page, { reading: state.endsWith("loading") });
    lines = await linesOf(page, selector);
  });
  return lines;
}

it.each([
  {
    page: "improvement",
    awaited: "Loading the proposals",
    empty: "empty",
    first: "No proposal is in flight",
    cards: ["To review", "In flight", "Next proposals"],
  },
  {
    page: "dashboard",
    awaited: "Loading the Inbox",
    empty: "nothing-waiting",
    first: "Nothing waiting on you",
    cards: ["Inbox"],
  },
])(
  "$page: the empty line takes the place of the loading line, and the card stays as high",
  async ({ page, awaited, empty, first, cards }) => {
    const before = await drawn(`${page}/loading`, LOADING, awaited);
    const after = await drawn(`${page}/${empty}`, EMPTY, first);
    for (const card of cards) {
      const [was, is] = [before.get(card), after.get(card)];
      expect(was?.said, card).toMatch(/^Loading /);
      expect(is?.said, card).toMatch(/^No/);
      expect({ ...was, said: "" }, card).toEqual({ ...is, said: "" });
    }
  },
);

it("the loops: the loading line has the edge and the height of their empty line", async () => {
  // So wide that the sentence, which is longer than the other empty lines, takes one line.
  const wide = 2200;
  const before = await drawn(
    "improvement/loading",
    LOADING,
    "Loading the loops",
    wide,
  );
  const after = await drawn("improvement/loops-not-read", EMPTY, "Loops", wide);
  const [was, is] = [before.get("Loops"), after.get("Loops")];
  expect(was?.said).toBe("Loading the loops");
  expect(is?.said).toMatch(/^The loops are not known/);
  expect({ ...was, said: "" }).toEqual({ ...is, said: "" });
});

it("Metrics: a card's empty line takes the place of its loading line", async () => {
  const before = await drawn(
    "metrics/spend-loading",
    LOADING,
    "Spend by model",
  );
  const after = await drawn("metrics/spend-nothing", EMPTY, "Spend by model");
  const [was, is] = [before.get("Spend by model"), after.get("Spend by model")];
  expect(was?.said).toBe("Loading");
  expect(is?.said).toBe("No turn returned in this range.");
  expect({ ...was, said: "" }).toEqual({ ...is, said: "" });
});

it("Metrics: the line under a card's title has its room before it is known", async () => {
  const before = await drawn("metrics/loading", LOADING, "Permission denials");
  const after = await drawn("metrics/one-task", EMPTY, "Permission denials");
  expect(after.size).toBeGreaterThan(0);
  for (const [card, is] of after)
    expect({ ...before.get(card), said: "", card: 0 }, card).toEqual({
      ...is,
      said: "",
      card: 0,
    });
});

it.each([
  { state: "improvement/loading", first: "To review", cards: 5 },
  { state: "dashboard/loading", first: "Inbox", cards: 1 },
  { state: "metrics/loading", first: "Finished tasks", cards: 8 },
  { state: "metrics/spend-loading", first: "Spend by model", cards: 1 },
])(
  "$state: every loading line in a card starts where the card's title does",
  async ({ state, first, cards }) => {
    const lines = await drawn(state, LOADING, first);
    expect(lines.size).toBe(cards);
    for (const [card, { left, title }] of lines) {
      expect(left, card).toBe(title);
      expect(left, card).toBeGreaterThan(16);
    }
  },
);

it("outside a card the line has no room of its own, and the type of the page", async () => {
  await on("/workbench/shell?state=dashboard/loading", async (page) => {
    await page.getByText("Loading the runner", { exact: true }).waitFor();
    await page.getByText("Loading the factories", { exact: true }).waitFor();
    const found = await page.evaluate<object[]>(
      `[...document.querySelectorAll('main .kit-loading-said')]
        .filter((line) => !line.closest('.kit-box'))
        .map((line) => {
          const { display, padding, fontSize, lineHeight } = getComputedStyle(line);
          const from = line.getBoundingClientRect().x - document.querySelector('main h1').getBoundingClientRect().x;
          return { said: line.textContent, from, display, padding, fontSize, lineHeight };
        })`,
    );
    const plain = {
      from: 0,
      display: "block",
      padding: "0px",
      fontSize: "14px",
      lineHeight: "21px",
    };
    expect(found).toEqual([
      { said: "Loading the runner", ...plain },
      { said: "Loading the factories", ...plain },
    ]);
  });
});

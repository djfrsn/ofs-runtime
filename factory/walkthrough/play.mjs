// Plays the steps of a walkthrough on the served pages, and says of each when it began and what was
// missing.
import { Over, SIZE } from "./film.mjs";
import { addressIn, partWords, secondsOfStep } from "./steps.mjs";

/** How long a part is looked for, in seconds of the page's clock. */
const LOOK = 5;
/** How long a page may take to load, in ms. */
const LOAD = 15_000;
/** Seconds the page is shown after a step has done what it does, whatever its length. */
const AFTER = 1.5;

/** The first part of the page with this role and name. */
function locate(page, { role, name, in: around }) {
  const within = around === undefined ? page : locate(page, around);
  return within.getByRole(role, { name }).first();
}

/** Waits by the page's clock until the part is seen. */
async function seen({ page, film }, part) {
  const found = locate(page, part);
  for (const until = film.seconds + LOOK; film.seconds < until; await film.tick())
    if (await found.isVisible()) return found;
  throw new Error(`no ${partWords(part)} was on the page within ${LOOK} seconds`);
}

/** Moves the pointer to the part and clicks it. */
async function click(on, part) {
  const found = await seen(on, part);
  await found.scrollIntoViewIfNeeded({ timeout: 2000 });
  const box = await found.boundingBox();
  if (box === null) throw new Error(`${partWords(part)} left the page before it was clicked`);
  await on.film.pointTo(box.x + box.width / 2, box.y + box.height / 2);
  await on.film.click();
}

/** What each kind of step does. */
const ACTS = {
  open: async ({ page, film, base, manifest }, { address }) => {
    await page.goto(new URL(addressIn(address, manifest), base).href, { timeout: LOAD });
    await page.evaluate("document.fonts.ready.then(() => 0)");
    // The empty page before its script has drawn anything shows nobody anything.
    await film.skip(() => page.evaluate("document.querySelector('h1, h2') !== null"), 2);
  },
  click: (on, { part }) => click(on, part),
  type: async (on, { part, text }) => {
    await click(on, part);
    for (const letter of text) {
      await on.page.keyboard.type(letter);
      await on.film.run(0.07);
    }
  },
  press: async ({ page, film }, { key }) => {
    await film.run(0.5);
    await page.keyboard.press(key);
  },
  wait: (on, { part }) => seen(on, part),
};

/** Does what a step says. Gives what was missing, if anything; throws `Over` when the film ends. */
async function act(on, step) {
  if (step.missing !== undefined) return step.missing;
  if (step.act !== "open" && on.page.url() === "about:blank") return "no page was open";
  try {
    await ACTS[step.act](on, step);
  } catch (error) {
    if (error instanceof Over) throw error;
    return error.message.split("\n")[0];
  }
}

/**
 * Plays `steps` with `{ page, film, base, manifest }`; gives each with `at` (its first second),
 * `first` and `last` (its pictures) and, when it is so, `missing`.
 */
export async function playSteps(on, steps) {
  const { page, film } = on;
  await page.setViewportSize(SIZE);
  await film.start();
  const played = [];
  let over;
  for (const step of steps) {
    const done = { ...step };
    played.push(done);
    if (over !== undefined) {
      done.missing ??= over;
      continue;
    }
    const at = film.seconds;
    const first = film.count;
    try {
      done.missing = await act(on, step);
      // Before the first page is open there is nothing to take a picture of.
      if (page.url() !== "about:blank")
        await film.run(Math.max(at + secondsOfStep(steps.length) - film.seconds, AFTER));
    } catch (error) {
      over = error.message.split("\n")[0];
      // Shown, only not for as long as it should be, when it had the time after what it does.
      if (film.seconds - at < AFTER) done.missing ??= over;
    }
    if (film.count > first) Object.assign(done, { at, first, last: film.count - 1 });
  }
  return played;
}

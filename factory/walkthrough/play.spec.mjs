// Records a walkthrough on the pages as the browser tests serve them (`test/browser/helpers.ts`).
// `record.mjs` starts it with WALKTHROUGH_WORK, the folder that holds `plan.json`; it leaves
// `played.json` there, and the files that names. It is a Vitest file only because that is what
// serves the made-up home: `play.config.mjs`.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "vitest";
import { setup, watchedPage } from "../../test/browser/helpers.ts";
import { captionEach, drawCaptions, encode } from "./encode.mjs";
import { Film, pictureName, SIZE } from "./film.mjs";
import { playSteps } from "./play.mjs";
import { addressIn } from "./steps.mjs";

const dir = process.env.WALKTHROUGH_WORK;
/** Bytes that all stills may take, before they are written as text. */
const STILLS = 450_000;
/**
 * In the page: it shows something, reads nothing and moves nothing that ends. Asked with
 * `evaluate`, because the page's policy forbids what `waitForFunction` does.
 */
const AT_REST = `document.querySelector('h1, h2') !== null
  && !document.documentElement.hasAttribute('data-reading')
  && document.getAnimations().every((a) => a.effect?.getComputedTiming().iterations === Infinity)`;
/** How long a page is waited for, and how long it has to be at rest, in ms. */
const PATIENCE = 5000;
const CALM = 200;
/** What the page shows at an address it has nothing at. */
const NOTHING = /^(Not found$|There is no section )/;

/** Waits until the page is at rest: right after it was loaded it is still, and empty. */
async function rest(page) {
  const ends = Date.now() + PATIENCE;
  for (let since; Date.now() < ends; await page.waitForTimeout(25)) {
    since = (await page.evaluate(AT_REST)) ? (since ?? Date.now()) : undefined;
    if (since !== undefined && Date.now() - since >= CALM) return;
  }
}

/** A picture of an address as it is once it has come to rest, or undefined when nothing is there. */
async function still(served, address, file) {
  const { context, page } = await watchedPage(served);
  try {
    await page.setViewportSize(SIZE);
    await page.goto(new URL(addressIn(address, served.manifest), served.base).href);
    await page.evaluate("document.fonts.ready.then(() => 0)");
    // A page that goes on reading or moving is taken as it is after this.
    await rest(page);
    if ((await page.getByText(NOTHING).count()) > 0) return undefined;
    const taken = await context.newCDPSession(page);
    const { data } = await taken.send("Page.captureScreenshot", { format: "webp", quality: 60 });
    const bytes = Buffer.from(data, "base64");
    writeFileSync(file, bytes);
    return { file, size: bytes.length };
  } finally {
    await context.close();
  }
}

/** The addresses before and after the change, as many as there is room for. */
async function stills(addresses, before, after) {
  const out = [];
  const notes = [];
  let size = 0;
  for (const [index, address] of addresses.entries())
    try {
      const was = await still(before, address, join(dir, `before-${index}.webp`));
      if (was === undefined) {
        notes.push(`${address} is new: there is nothing at it before the change.`);
        continue;
      }
      const is = await still(after, address, join(dir, `after-${index}.webp`));
      if (is === undefined) continue;
      if (size + was.size + is.size > STILLS) {
        notes.push(`${address} is not shown before the change: there was no more room for a still.`);
        continue;
      }
      size += was.size + is.size;
      out.push({ address, before: was.file, after: is.file });
    } catch (error) {
      notes.push(`${address} is not shown before the change: ${error.message.split("\n")[0]}`);
    }
  return { stills: out, size, notes };
}

/** The pages of the commit the branch was cut from, or why there are none. */
async function servedBefore(tree) {
  try {
    const helpers = await import(join(tree, "test/browser/helpers.ts"));
    return await helpers.setup({ next: true });
  } catch (error) {
    return { reason: error.message.split("\n")[0] };
  }
}

it("records the walkthrough", async () => {
  const plan = JSON.parse(readFileSync(join(dir, "plan.json"), "utf8"));
  const motion = plan.kind === "motion";
  const rate = motion ? 60 : 15;
  // The pages show who started their server, and the document may leave this machine.
  process.env.OFS_ACTOR = "owner";
  const times = {};
  let since = Date.now();
  const took = (what) => {
    times[what] = Math.round((Date.now() - since) / 100) / 10;
    since = Date.now();
  };
  let after;
  try {
    after = await setup({ next: true });
  } catch (error) {
    const notes = [`The pages could not be opened in a browser: ${error.message.split("\n")[0]}`];
    writeFileSync(join(dir, "played.json"), JSON.stringify({ steps: plan.steps, notes }));
    return;
  }
  took("serve");
  let before;
  try {
    const { page } = await watchedPage(after);
    const film = new Film(page, { rate, dir: join(dir, "pictures"), ends: plan.ends });
    const steps = await playSteps(
      { page, film, base: after.base, manifest: after.manifest },
      plan.steps,
    );

    took("pictures");

    let compared = { stills: [], size: 0, notes: [] };
    const addresses = [...new Set(steps.flatMap((s) => (s.act === "open" ? [s.address] : [])))];
    if (plan.before !== undefined) {
      before = await servedBefore(plan.before);
      if (before.reason === undefined) compared = await stills(addresses, before, after);
      else compared.notes.push(`The pages before the change could not be served: ${before.reason}`);
    }

    took("stills");

    const bars = await drawCaptions(after.browser, steps, join(dir, "captions"));
    captionEach(steps, bars, join(dir, "captions"));
    const { notes, dropped, ...recording } =
      film.count === 0
        ? { videos: [], dropped: 0, notes: ["No page could be opened."] }
        : await encode({
            browser: after.browser,
            dir,
            rate,
            motion,
            room: plan.room - compared.size,
            ends: plan.ends + plan.toEncode,
          });
    took("encode");
    const played = {
      ...recording,
      times,
      steps: steps.map(({ last, first: _, ...step }) =>
        last === undefined ? step : { ...step, picture: join(dir, "pictures", pictureName(last)) },
      ),
      rate,
      pictures: film.count,
      dropped: film.dropped + dropped,
      seconds: film.seconds,
      stills: compared.stills,
      notes: [...compared.notes, ...notes],
    };
    writeFileSync(join(dir, "played.json"), JSON.stringify(played));
  } finally {
    await before?.close?.();
    await after.close();
  }
});

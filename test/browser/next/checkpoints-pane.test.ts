/**
 * The pane of a blueprint's checkpoints on the workbench, in a real browser: a name too long for
 * its column stays on one line and is cut, and the column keeps its width.
 */
import { expect, it } from "vitest";
import { servedSections, state } from "./support.js";

const onSection = servedSections();

interface Cell {
  width: number;
  height: number;
  cut: boolean;
  title: string | null;
  text: string | null;
}

interface Box {
  width: number;
  height: number;
}

/** As much of an element as the measure reads: the tests are typed without the browser's own types. */
interface Shown {
  scrollWidth: number;
  clientWidth: number;
  textContent: string | null;
  getAttribute(name: string): string | null;
  getBoundingClientRect(): Box;
  closest(part: string): Shown | null;
}

const measure = (code: Shown): Cell => {
  const cell = code.closest("td")?.getBoundingClientRect();
  return {
    width: Math.round(cell?.width ?? 0),
    height: Math.round(code.getBoundingClientRect().height),
    cut: code.scrollWidth > code.clientWidth,
    title: code.getAttribute("title"),
    text: code.textContent,
  };
};

it("a long gate name in the pane's table is one line, cut, whole in its title, in a column of the same width", async () => {
  await onSection("checkpoints-pane", async (page) => {
    const gate = (name: string) =>
      state(page, name)
        .locator(".ofs-checkpoint-rules tbody code")
        .first()
        .evaluate(measure);
    const short = await gate("A blueprint with checkpoints");
    const long = await gate("Long text");
    expect(short.cut).toBe(false);
    expect(long.cut).toBe(true);
    expect(long.height).toBe(short.height);
    expect(long.width).toBe(short.width);
    expect(long.title).toBe(long.text);
  });
});

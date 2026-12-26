/** Shared by the browser tests of the Tasks page: the boxes of what a selector names. */
import type { Page } from "playwright";

export type Box = Record<"x" | "y" | "width" | "height", number>;

/** The box of everything in the page that the selector names. */
export const boxesOf = (page: Page, selector: string) =>
  page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })`,
  );

/** Where a box ends, down and across. */
export const endOf = ({ y, height }: Box) => y + height;
export const rightOf = ({ x, width }: Box) => x + width;

export async function firstOf(found: Promise<Box[]>): Promise<Box> {
  const [box] = await found;
  if (box === undefined) throw new Error("it is not drawn");
  return box;
}

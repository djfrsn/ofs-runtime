/**
 * The states of each page that is built, under the page's id: the `<page id>.bench.ts` of every
 * folder beside this file, found here, so a page adds no line to a list. Apart from `registry.ts`,
 * so that the control room people use loads no made-up answer.
 */
import type { PageBench } from "./bench.ts";

const FOUND = import.meta.glob<PageBench>("./*/*.bench.ts", {
  eager: true,
  import: "BENCH",
});

/** The folder of `./<page id>/<page id>.bench.ts`. */
const folderOf = (path: string) => path.split("/")[1] ?? path;

/** By id, in the order of the ids. */
export const BENCHES: Readonly<Record<string, PageBench>> = Object.fromEntries(
  Object.entries(FOUND)
    .map(([path, bench]) => [folderOf(path), bench] as const)
    .toSorted(([a], [b]) => (a < b ? -1 : 1)),
);

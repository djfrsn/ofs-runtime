/**
 * What the workbench must draw: each section with every state of its component, by the state's label.
 * Written out in the files beside this one and not read from the app, so a state that is lost there
 * is missed here; `app/src/workbench/browser-lists.test.ts`, in the required gate, holds the names
 * of both together. Each `sections-<name>.ts` of this folder exports its sections as `SECTIONS`, and
 * every such file is found here: a page adds a file of its own (`sections-<page id>.ts`) and edits
 * no list.
 */
import { readdirSync } from "node:fs";
import { z } from "zod";

const SECTION = z.object({
  id: z.string(),
  surfaces: z.array(z.string()),
  states: z.array(z.string()),
  /** Something on it is live: only its mark moves by itself, and on no other section anything. */
  live: z.boolean().optional(),
  /**
   * The controls, as a selector, that are as wide as what they stand for and drawn lower than a hand
   * hits: each is held to 28 pixels that can be hit from top to bottom, and to no width.
   */
  toScale: z.string().optional(),
  /** Drawn on the first surface only. */
  once: z.string().optional(),
  /** What comes after the page itself, and how many of it: a test that reads the page waits for it. */
  late: z.object({ part: z.string(), count: z.number() }).optional(),
});

export type DrawnSection = z.infer<typeof SECTION>;

const HERE = new URL("./", import.meta.url);

/** What a file of sections exports. */
const FILE = z.object({ SECTIONS: z.array(SECTION) });

/** The sections of one file. */
async function sectionsOf(file: string): Promise<DrawnSection[]> {
  const found = FILE.safeParse({ ...(await import(new URL(file, HERE).href)) });
  if (!found.success)
    throw new Error(
      `${file} must export SECTIONS, the sections it expects of the workbench: ${found.error.message}`,
    );
  return found.data.SECTIONS;
}

const FILES = readdirSync(HERE)
  .filter((name) => /^sections-[\w-]+\.ts$/.test(name))
  .toSorted();

/** Every section, in the order of the files; the workbench's own order is the app's to hold. */
export const SECTIONS: DrawnSection[] = (
  await Promise.all(FILES.map(sectionsOf))
).flat();

/** In how many files the check of every section is, so that they can run side by side. */
const PARTS = 4;

/**
 * One of the parts of the sections, from 1 on, for a check of every section that is too long for one
 * file of tests: each section is in exactly one of them, also one that is added. `sections.test.ts`
 * and the files `sections-<second to fourth>.test.ts` have one each.
 */
export const partOfSections = (part: 1 | 2 | 3 | 4): DrawnSection[] =>
  SECTIONS.filter((_, at) => at % PARTS === part - 1);

const twice = SECTIONS.map(({ id }) => id).filter(
  (id, at, ids) => ids.indexOf(id) !== at,
);
if (twice.length > 0)
  throw new Error(`more than one file expects the section ${twice.join(", ")}`);

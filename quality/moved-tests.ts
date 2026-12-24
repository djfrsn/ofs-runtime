/**
 * Which tests the short check of a landing runs (quality/moved-check.ts): those that name a changed
 * file. Pure functions over the texts of the test files.
 */
import { posix } from "node:path";

/** The packages with a suite. Paths are named from the repository's root. */
export type Package = "." | "app" | "ui";

/** Test files by the package whose suite runs them. */
export interface PackageTests {
  ".": string[];
  app: string[];
  ui: string[];
}

/** A test file each suite runs by itself: not the real-model tests, nor the browser's. */
const SUITES = {
  ".": /^test\/(?!real\/|browser\/).*\.test\.ts$/,
  app: /^app\/src\/.*\.test\.tsx?$/,
  ui: /^ui\/src\/.*\.test\.tsx?$/,
} satisfies Record<Package, RegExp>;

/** A path without its ending: an import says `x.js` for `x.ts`, and `x.mjs` has `x.d.mts` beside it. */
const bare = (path: string) => path.replace(/(?:\.d)?\.[cm]?[jt]sx?$/, "");

/** Every file a text names by a relative path in quotes: an import, or `new URL("../x", ...)`. */
function named(file: string, text: string): string[] {
  return [...text.matchAll(/["'`](\.{1,2}\/[^"'`\s]+)["'`]/g)].map((found) =>
    bare(posix.join(posix.dirname(file), found[1] ?? "")),
  );
}

/**
 * The tests of each package that changed or name a changed file themselves. A test that reaches a
 * changed file through another module is not among them.
 */
export function testsNaming(
  texts: ReadonlyMap<string, string>,
  changed: readonly string[],
): PackageTests {
  const files = new Set(changed);
  const names = new Set(
    changed.flatMap((file) => {
      const name = bare(file);
      return name.endsWith("/index") ? [name, posix.dirname(name)] : [name];
    }),
  );
  const touched = [...texts]
    .filter(
      ([file, text]) =>
        files.has(file) || named(file, text).some((name) => names.has(name)),
    )
    .map(([file]) => file);
  const of = (name: Package) =>
    touched.filter((file) => SUITES[name].test(file));
  return { ".": of("."), app: of("app"), ui: of("ui") };
}

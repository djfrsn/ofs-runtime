/**
 * Counts the modules a command loads. Run it with `--import`, before the entry:
 *
 * ```sh
 * node --import ./scripts/count-modules.mjs dist/cli/main.js --version
 * ```
 *
 * It writes one line to standard error when the process exits:
 * `count-modules: <n>`, the number of modules loaded that are not Node's own built-ins —
 * the bundle, every file loaded from `dist/`, and every file of a dependency. With
 * `COUNT_MODULES_LIST=1` it writes the list after the count, one module per line, which is what
 * tells a person what still loads when a count is over its ceiling. With `COUNT_MODULES_FILE=<path>`
 * it writes that list to the file, whole: standard error is a pipe under a test, and what a pipe
 * does not take before the process is gone is lost.
 *
 * The list is what `test/cli/startup.test.ts` reads: it is the same on a loaded machine as on an
 * idle one, unlike a wall-clock measurement (`scripts/startup-time.mjs` reports those, and no
 * time fails it). The hook itself loads built-ins only, so it adds nothing to the count.
 */
import { writeFileSync } from "node:fs";
import { registerHooks } from "node:module";

const loaded = [];

registerHooks({
  load(url, context, next) {
    if (!url.startsWith("node:")) loaded.push(url);
    return next(url, context);
  },
});

process.on("exit", () => {
  process.stderr.write(`count-modules: ${loaded.length}\n`);
  if (process.env["COUNT_MODULES_LIST"] === "1")
    process.stderr.write(`${loaded.join("\n")}\n`);
  const file = process.env["COUNT_MODULES_FILE"];
  if (file !== undefined) writeFileSync(file, `${loaded.join("\n")}\n`);
});

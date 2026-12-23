// Preloaded into a child process by a test (`node --import`): writes the address of every module
// the process loads, one a line, to the file OFS_TEST_LOADED names.
import { appendFileSync } from "node:fs";
import { registerHooks } from "node:module";

const file = process.env.OFS_TEST_LOADED;

registerHooks({
  load(url, context, nextLoad) {
    if (file) appendFileSync(file, `${url}\n`);
    return nextLoad(url, context);
  },
});

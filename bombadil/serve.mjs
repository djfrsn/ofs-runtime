/**
 * The page a Bombadil run explores: the fixture home (no model, no network, a fixed clock) and the
 * control room's server over it, on a free port of this machine.
 *
 *   npm run build
 *   node bombadil/serve.mjs <dir>     # <dir> must not exist or be empty
 *
 * Prints the address on one line, then serves until SIGTERM or SIGINT. The folder is left behind.
 */
import { resolve } from "node:path";
import { startAppServer } from "../dist/app/server/server.js";
import { ReadHome } from "../dist/runtime/read.js";
import {
  FIXTURE_NOW,
  makeFixtureHome,
} from "../dist/ui/fixture/make-fixture-home.js";

const dir = process.argv[2];
if (dir === undefined) {
  process.stderr.write("usage: node bombadil/serve.mjs <dir>\n");
  process.exit(2);
}
const manifest = await makeFixtureHome(resolve(dir));
const now = () => FIXTURE_NOW;
const env = { ...process.env, OFS_HOME: manifest.home };
const home = new ReadHome({ env, now });
const server = await startAppServer({
  home,
  port: 0,
  now,
  offsetMinutes: () => 0,
});
process.stdout.write(`${server.url}\n`);

async function stop() {
  await server.close();
  home.close();
  process.exit(0);
}
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());

// Two copies of the application, on the two ports after SITE_PORT. A release is started on the port people do
// not use; once it is healthy there, the front (front.mjs, on SITE_PORT) sends people to it. The copy before
// it goes on until the next release needs its port, so going back only moves people.
//
//   node blue-green.mjs put       puts RELEASE to work
//   node blue-green.mjs health    the health check of RELEASE, asked where people reach it
//   node blue-green.mjs back      puts FROM to work again
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ask, health, main, PORT, read, runOn, say, SITE, start, until, write } from "./site.mjs";

const LIVE = join(SITE, "live.json");
const { RELEASE, FROM } = process.env;

async function put(release) {
  const live = read(LIVE);
  const other = live?.port === PORT + 1 ? PORT + 2 : PORT + 1;
  const port = live?.release === release ? live.port : other;
  await runOn(port, release);
  // Before anybody is sent there.
  await health(release, port);
  write(LIVE, { release, port });
  // The front stays when releases come and go.
  const answers = async () => (await ask(PORT)) !== undefined;
  if (!(await answers())) {
    start(fileURLToPath(new URL("front.mjs", import.meta.url)), "front", { LIVE, PORT: String(PORT) });
    if (!(await until(answers))) throw new Error(`the front does not answer on port ${PORT}`);
  }
  say(`people reach ${release} on port ${port}`);
}

await main({ put: () => put(RELEASE), health: () => health(RELEASE), back: () => put(FROM) });

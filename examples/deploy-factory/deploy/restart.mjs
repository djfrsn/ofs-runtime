// One copy of the application, on SITE_PORT: the one that runs is stopped, then the release is started in its
// place. Nobody is served between the two.
//
//   node restart.mjs put       puts RELEASE to work
//   node restart.mjs health    the health check of RELEASE
//   node restart.mjs back      puts FROM to work again
import { health, main, PORT, runOn, say } from "./site.mjs";

const { RELEASE, FROM } = process.env;

async function put(release) {
  await runOn(PORT, release);
  say(`${release} runs on port ${PORT}`);
}

await main({ put: () => put(RELEASE), health: () => health(RELEASE), back: () => put(FROM) });

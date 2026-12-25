/**
 * The machine and the server of the tests of the checks in `GET /api/doctor`
 * (`doctor-checks.test.ts`, `doctor-probes.test.ts`, `doctor-probes-gh.test.ts`). Its agents are
 * the scripted ACP agent of `test/harness/fixtures/mock-agent.ts` and a small program that refuses
 * with an error of its own.
 */
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import {
  defaultConfig,
  readConfig,
  writeConfig,
  type MachineConfig,
} from "../../src/registry/config.js";
import { ReadHome } from "../../src/runtime/read.js";
import { doctorAnswer } from "../../src/ui/server/api/doctor-types.js";
import { MOCK_AGENT } from "../harness/helpers.js";
import {
  cli,
  closeBeforeRemoval,
  makeRepo,
  personEnv,
  present,
  writeFactory,
} from "../runtime/helpers.js";
import { http, PAGE_ROOT, startUiServer } from "./helpers.js";

export const SECRET = "tok_of_the_agent_3f9a1c2e8b07d4aa";
export const KEY = "value-of-a-key-in-the-env-file";

/** Answers the first request with an error that quotes a file with a space in its path and a key. */
const REFUSES = `process.stdin.once("data", (data) => {
  const { id } = JSON.parse(String(data).split("\\n")[0]);
  const message = "cannot use " + process.env.AGENT_SETTING + " from " + process.argv[1];
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32603, message } }) + "\\n");
});
`;

/** A server over `home` whose clock the test moves; closed before the test's folders go. */
export async function serveHome(home: string, extra: NodeJS.ProcessEnv = {}) {
  const clock = { now: Date.parse("2026-12-23T12:00:00Z") };
  const now = () => clock.now;
  const read = new ReadHome({
    env: personEnv({ ...extra, OFS_HOME: home }),
    now,
  });
  const server = await startUiServer({
    home: read,
    port: 0,
    webRoot: PAGE_ROOT,
    now,
  });
  closeBeforeRemoval(async () => {
    await server.close();
    read.close();
  });
  const ask = async (query = "") => {
    const reply = await http(server.port, `/api/doctor${query}`);
    expect(reply.status, reply.body).toBe(200);
    const answer = doctorAnswer.parse(JSON.parse(reply.body));
    const check = (name: string) =>
      present(
        answer.checks.find((one) => one.name === name),
        `the check ${name} in ${reply.body}`,
      );
    return { body: reply.body, answer, check };
  };
  return { port: server.port, clock, ask };
}

export function edit(
  home: string,
  change: (config: MachineConfig) => void,
): void {
  const config = readConfig({ OFS_HOME: home });
  change(config);
  writeConfig(config, { OFS_HOME: home });
}

/**
 * A machine with checks of every state, in folders whose names hold a space. `withoutGh` is for a
 * case that probes: its checkout is of a repository on a forge, so with the `PATH` of whoever runs
 * the tests each probe would start their own `gh`, which asks that host.
 */
export async function machine(temp: (prefix: string) => string) {
  const dir = join(temp("machine"), "of a person");
  const home = join(dir, "state home");
  const sessions = join(dir, "sessions");
  const empty = join(dir, "no programs");
  for (const folder of [home, sessions, empty])
    mkdirSync(folder, { recursive: true });
  const refuses = join(dir, "refuses.mjs");
  writeFileSync(refuses, REFUSES);
  const config = defaultConfig();
  config.defaultHarness = "mock";
  const can = { capabilities: { modelSelection: true } };
  config.adapters = {
    mock: {
      command: process.execPath,
      args: [MOCK_AGENT],
      env: { MOCK_STATE_DIR: sessions },
      capabilities: { modelSelection: true, permissionRequests: true },
    },
    refuses: {
      ...can,
      command: process.execPath,
      args: [refuses],
      env: { AGENT_SETTING: SECRET },
    },
    absent: { ...can, command: join(dir, "bin", "absent-agent") },
  };
  config.roles = { reviewer: { adapter: "refuses", model: "some-model" } };
  writeConfig(config, { OFS_HOME: home });
  writeFileSync(join(home, ".env"), `SOME_API_KEY=${KEY}\n`);
  const repo = makeRepo(
    join(dir, "a checkout"),
    "git@github.com:acme-test/web.git",
  );
  const register = async (
    name: string,
    repositories: Parameters<typeof writeFactory>[1]["repositories"],
  ) => {
    const at = writeFactory(join(dir, "factories", name), {
      name,
      repositories,
    });
    const run = await cli(["register", at], { home });
    expect(run.code, run.out + run.err).toBe(0);
    return at;
  };
  await register("good", [{ owner: "acme-test", name: "web" }]);
  await register("unmapped", [{ owner: "acme-test", name: "api" }]);
  rmSync(await register("gone", []), { recursive: true });
  edit(home, (c) => void (c.checkouts = { "acme-test/web": repo }));
  // Windows names the variable `Path`. Git is found by the process's own.
  const withoutGh = { PATH: empty, Path: empty };
  return { dir, home, sessions, withoutGh };
}

/**
 * A home of its own like that of `machine`, for a test that changes the config: a copy of the
 * folder, whose factories, checkout and agents stay the ones of the first, which nobody changes.
 * It holds the three registrations as `ofs register` wrote them.
 */
export function homeLike(
  { home }: { home: string },
  temp: (prefix: string) => string,
): string {
  const copy = join(temp("machine"), "state home");
  cpSync(home, copy, { recursive: true });
  const { factories } = readConfig({ OFS_HOME: copy });
  for (const name of ["good", "unmapped", "gone"])
    expect(factories.filter((entry) => entry.name === name)).toHaveLength(1);
  return copy;
}

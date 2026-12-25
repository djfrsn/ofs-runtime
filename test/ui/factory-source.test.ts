/**
 * Where a factory is read from and the limits on its turns (`src/ui/server/api/factory-source.ts`):
 * the commit of the checkout or of the branch, and the seconds `factory.yaml` sets.
 */
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import type { FactorySourceResponse } from "../../src/ui/server/api/factory-source-types.js";
import { turnIn } from "../../src/ui/server/api/factory-source.js";
import { factoryRepo } from "../runtime/factory-source-helpers.js";
import {
  closeBeforeRemoval,
  gitIn,
  personEnv,
  present,
  useTemp,
} from "../runtime/helpers.js";
import { http, PAGE_ROOT, startUiServer } from "./helpers.js";

const temp = useTemp();

async function served() {
  const repo = factoryRepo(temp("repo"), "shop-factory");
  const env = personEnv({ OFS_HOME: temp("home") });
  await registerFactory(join(repo, "factory"), { env });
  const home = new ReadHome({ env });
  const server = await startUiServer({ home, port: 0, webRoot: PAGE_ROOT });
  closeBeforeRemoval(async () => {
    await server.close();
    home.close();
  });
  const { id } = present(readConfig(env).factories[0], "the factory");
  const read = async (): Promise<FactorySourceResponse> => {
    const reply = await http(server.port, `/api/factory/${id}/source`);
    expect(reply.status, reply.body).toBe(200);
    expect(reply.body).not.toContain(repo);
    return JSON.parse(reply.body);
  };
  return { repo, env, read, port: server.port };
}

describe("GET /api/factory/<id>/source", () => {
  it("says the commit that is checked out, and whether the folder has changes", async () => {
    const { repo, read, port } = await served();
    const commit = gitIn(repo, "rev-parse", "HEAD").trim();
    expect(await read()).toMatchObject({
      factory: { name: "shop-factory" },
      source: "checkout",
      branch: "main",
      commit,
      uncommitted: false,
      turn: { stallSeconds: 1800, stallSet: false, stages: [] },
    });
    appendFileSync(join(repo, "factory", "factory.yaml"), "\n# mine\n");
    expect(await read()).toMatchObject({ commit, uncommitted: true });
    expect((await http(port, "/api/factory/none/source")).status).toBe(404);
  });

  it("says the commit of the branch, and no commit when the branch is gone", async () => {
    const { repo, env, read } = await served();
    gitIn(repo, "branch", "released");
    const commit = gitIn(repo, "rev-parse", "released").trim();
    await registerFactory(join(repo, "factory"), {
      env,
      source: { branch: "released" },
    });
    // A commit nobody has started a task on yet: its files are not copied, and it is still said.
    gitIn(repo, "commit", "-q", "--allow-empty", "-m", "later");
    gitIn(repo, "branch", "-f", "released", "main");
    const later = gitIn(repo, "rev-parse", "main").trim();
    expect(later).not.toBe(commit);
    expect(await read()).toMatchObject({
      source: "branch",
      branch: "released",
      commit: later,
      turn: { stallSeconds: 1800 },
    });
    gitIn(repo, "branch", "-D", "released");
    const gone = await read();
    expect(gone.problem).toBe(
      "factory.yaml cannot be read on the branch released",
    );
    expect(gone).not.toHaveProperty("commit");
    expect(gone).not.toHaveProperty("turn");
  });
});

it("reads the limits of a turn as they apply: the factory's, and those a stage sets", () => {
  const text = `name: shop
x-ofs:
  defaults:
    turn: { stallSeconds: 900 }
blueprint:
  stages:
    build:
      x-ofs: { turn: { maxSeconds: 3600 } }
    plain: {}
    group:
      stages:
        inner:
          x-ofs: { turn: { stallSeconds: 120, maxSeconds: 5 } }
`;
  expect(turnIn(text)).toEqual({
    stallSeconds: 900,
    stallSet: true,
    stages: [
      { stage: "build", stallSeconds: 900, maxSeconds: 3600 },
      // Five seconds is under the least there may be: `ofs validate` refuses it.
      { stage: "inner", stallSeconds: 120 },
    ],
  });
  expect(turnIn("name: [")).toBeUndefined();
  expect(turnIn("- a list")).toBeUndefined();
});

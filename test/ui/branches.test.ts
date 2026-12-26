// @module-tag ordinary
/**
 * The branches a person can start a task from (`src/ui/server/api/branches.ts`), the one that is
 * usual (`/api/overview`), and those a task took (`/api/task/<id>`).
 */
import { join } from "node:path";
import { expect, it } from "vitest";
import type { FakeRule } from "../../src/exec/fake-agent.js";
import { ReadHome } from "../../src/runtime/read.js";
import type {
  OverviewResponse,
  TaskResponse,
} from "../../src/ui/server/api-types.js";
import type { BranchesResponse } from "../../src/ui/server/api/branches-types.js";
import { git } from "../helpers/delivery.js";
import {
  closeBeforeRemoval,
  personEnv,
  present,
  taskIdFrom,
  useTemp,
} from "../runtime/helpers.js";
import { branchSetup } from "../runtime/task-branch-kit.js";
import { http, json, PAGE_ROOT, startUiServer } from "./helpers.js";

const temp = useTemp();

async function served(base?: string, rules: FakeRule[] = []) {
  const at = await branchSetup(temp, base, rules);
  const home = new ReadHome({ env: personEnv({ OFS_HOME: at.home }) });
  const server = await startUiServer({ home, port: 0, webRoot: PAGE_ROOT });
  closeBeforeRemoval(async () => {
    await server.close();
    home.close();
  });
  const { id } = present(home.registered()[0], "the factory");
  const path = `/api/factory/${id}/branches`;
  return {
    ...at,
    port: server.port,
    branches: () => json<BranchesResponse>(server.port, path),
    usual: async () =>
      (await json<OverviewResponse>(server.port, "/api/overview")).factories[0]
        ?.defaultBranch,
    taken: async (...args: string[]) => {
      const { out } = await at.run("Add file one", ...args);
      const read = `/api/task/${taskIdFrom(out)}`;
      return (await json<TaskResponse>(server.port, read)).task.branches;
    },
  };
}

it("lists the branches the remote has now, without a fetch, and not one that is gone", async () => {
  const at = await served();
  git(at.remote, "branch", "auto", "main");
  const refs = git(at.checkout, "for-each-ref");
  expect(await at.branches()).toEqual({
    branches: ["develop", "epic", "main"],
  });
  git(at.remote, "branch", "-D", "epic");
  expect((await at.branches()).branches).toEqual(["develop", "main"]);
  expect(git(at.checkout, "for-each-ref")).toBe(refs);
  expect((await http(at.port, "/api/factory/none/branches")).status).toBe(404);
});

it("says that a remote did not answer, with the branches the checkout knows", async () => {
  const at = await served();
  git(at.checkout, "fetch", "-q", "origin");
  git(at.checkout, "remote", "set-url", "origin", join(at.checkout, "nowhere"));
  expect(await at.branches()).toEqual({
    branches: ["develop", "epic", "main"],
    unasked: true,
  });
  // The usual one is read from the checkout alone.
  expect(await at.usual()).toBe("main");
});

it("the usual branch is the one the factory declares, else the default one", async () => {
  expect(await (await served()).usual()).toBe("main");
  expect(await (await served("develop")).usual()).toBe("develop");
});

it("a task says the branch it began from and the one it lands in", async () => {
  const at = await served();
  expect(
    await at.taken("--branch", "epic", "--lands-in", "develop", "--detach"),
  ).toEqual({ from: "epic", landsIn: "develop" });
}, 60_000);

it("a task on the default branch says only what is recorded, whatever the checkout has now", async () => {
  const at = await served();
  git(at.checkout, "remote", "set-head", "origin", "--delete");
  git(at.checkout, "checkout", "-q", "-b", "elsewhere");
  expect(await at.taken("--detach")).toBeUndefined();
  git(at.checkout, "checkout", "-q", "main");
  git(at.checkout, "remote", "set-head", "origin", "main");
  // Its delivery recorded the base; nothing says by name what it was cut from.
  expect(await at.taken()).toEqual({ landsIn: "main" });
}, 60_000);

it("a task of a factory that declares its base has that one, not the default of the checkout", async () => {
  const at = await served("develop");
  expect(await at.taken("--detach")).toEqual({
    from: "develop",
    landsIn: "develop",
  });
}, 60_000);

it.each([
  [{ use: "existing", branch: "epic" }, "epic"],
  [{ use: "new", branch: "gifts", from: "main" }, "gifts"],
  [{ use: "default" }, "main"],
])(
  "AC3: a task whose agent chose %j says which, and why",
  async (choice, branch) => {
    const at = await served(undefined, [
      { kind: "branch", reply: { result: { ...choice, why: "It fits." } } },
    ]);
    expect(await at.taken("--branch", "auto")).toMatchObject({
      from: branch,
      landsIn: branch,
      choice: { use: choice.use, branch, why: "It fits." },
    });
  },
  60_000,
);

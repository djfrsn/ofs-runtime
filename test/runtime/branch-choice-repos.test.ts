// @module-tag protection
/**
 * The branch a model chooses for a task of a factory with several repositories
 * (docs/delivery.md, "A branch chosen by a model"), each with a local bare repository as its remote.
 */
import { expect, it } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import { git, makeDeliveryRepos } from "../helpers/delivery.js";
import {
  cli,
  fakeDrivers,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";
import { payloadOf } from "./task-branch-kit.js";

const temp = useTemp();
const NAME = "two-repositories";
const WHY = "It says so.";
const [WEB, API] = ["example/web", "example/api"];

/** A factory with the repositories `web` and `api`; both have `epic`, and each a branch of its own. */
async function setUp(answer: Record<string, string>) {
  const home = temp("home");
  const root = writeFactory(temp("factory"), {
    name: NAME,
    repositories: ["web", "api"].map((name) => ({ owner: "example", name })),
  });
  const [web, api] = ["web", "api"].map((name) => {
    const seed = { "README.md": `# ${name}\n` };
    const made = makeDeliveryRepos(temp("remote"), temp("work"), seed, name);
    for (const branch of ["epic", `only-${name}`])
      git(made.remote, "branch", branch, "main");
    return made;
  });
  if (web === undefined || api === undefined) throw new Error("no repository");
  const drivers = fakeDrivers([
    { kind: "branch", reply: { result: { why: WHY, ...answer } } },
    ...sampleRules(),
  ]);
  const opts = { home, cwd: home, driverFactory: drivers.factory };
  const registered = await cli(
    [
      "register",
      root,
      "--checkout",
      `example/web=${web.checkout}`,
      "--checkout",
      `example/api=${api.checkout}`,
    ],
    opts,
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  return {
    web: web.remote,
    api: api.remote,
    asked: () => drivers.calls().filter(({ kind }) => kind === "branch"),
    /** Runs one task that has its branch chosen; the events of its log. */
    async run(): Promise<OfsEvent[]> {
      const ran = await cli(
        ["run", "Change both", "--factory", NAME, "--branch", "auto"],
        opts,
      );
      const store = Store.open(
        { name: NAME, root },
        { env: { OFS_HOME: home } },
      );
      try {
        return readTaskLog(store, taskIdFrom(ran.out));
      } finally {
        store.close();
      }
    },
  };
}

const tip = (remote: string, branch: string) =>
  git(remote, "rev-parse", branch);

it("the model is given the branches every repository has, and no other one can be chosen", async () => {
  const at = await setUp({ use: "existing", branch: "only-web" });
  const events = await at.run();
  const [turn] = at.asked();
  expect(turn?.prompt).toMatch(/^epic$/m);
  expect(turn?.prompt).not.toContain("only-");
  expect(payloadOf(events, "branch.chosen")).toMatchObject({
    use: "default",
    problem: expect.stringContaining('"only-web", which is not there'),
  });
}, 60_000);

it("a new branch is made in each repository, at that one's own commit", async () => {
  const at = await setUp({ use: "new", branch: "gifts", from: "epic" });
  const events = await at.run();
  expect(tip(at.web, "epic")).not.toBe(tip(at.api, "epic"));
  expect(payloadOf(events, "branch.chosen")).toEqual({
    use: "new",
    branch: "gifts",
    from: "epic",
    commits: [
      { repository: WEB, commit: tip(at.web, "epic") },
      { repository: API, commit: tip(at.api, "epic") },
    ],
    why: WHY,
  });
  expect(tip(at.web, "gifts")).toBe(tip(at.web, "epic"));
  expect(tip(at.api, "gifts")).toBe(tip(at.api, "epic"));
}, 60_000);

it("when one repository refuses it the branch made before stays, and the record names where", async () => {
  const at = await setUp({ use: "new", branch: "gifts", from: "epic" });
  // The remote takes no push to this name, and says nothing of it to who lists its branches.
  git(at.api, "config", "receive.hideRefs", "refs/heads/gifts");
  const events = await at.run();
  expect(payloadOf(events, "branch.chosen")).toMatchObject({
    use: "default",
    problem: expect.stringMatching(
      `could not be made in ${API}: .*; it was made in ${WEB} and is left there`,
    ),
  });
  expect(tip(at.web, "gifts")).toBe(tip(at.web, "epic"));
  expect(git(at.api, "branch", "--list", "gifts")).toBe("");
}, 60_000);

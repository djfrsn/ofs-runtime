/**
 * This repository's own factory when a landing finds that the change breaks main: the implementer
 * is told and no person is asked. A local bare repository is the remote, a fake `gh` the forge and
 * the scripted agent plays the turns; the landing itself is the real one, with a stand-in for its
 * check. What `direct.mjs` decides by itself is in `test/factory/direct-recheck.test.ts`.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { stringify } from "yaml";
import { reply } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import {
  git,
  makeDeliveryRepos,
  mapRoles,
  otherClone,
  setupGh,
} from "../helpers/delivery.js";
import { createsPr, editsPr, noPrThen } from "../helpers/fake-gh.js";
import { putOn } from "../helpers/repo-again.js";
import {
  factoryCopy,
  LANDING_SEED,
  ownCriteriaFile,
  ownFactoryRules,
  readFactoryYaml,
} from "./own-factory-yaml.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  present,
  taskIdFrom,
  useTemp,
  saysOf,
} from "./helpers.js";

const temp = useTemp();
const PR_URL = "https://github.com/gigabrain-os/ofs-runtime/pull/42";
const REASON = "the greeting of main is not polite";

/** The scripted change: the greeting in this word. */
const greeting = (word: string) => ({
  "src/exec/greet.ts": `export const greet = "${word}";\n`,
});

/**
 * The copy whose landing check, and the run after it, fail while the change is not polite and main
 * holds the other change: nothing before the landing can see it.
 */
function landingCopy(): string {
  const root = factoryCopy(temp("factory"), join(temp("checks"), "log"));
  const check = join(root, "landing-check.cjs");
  writeFileSync(
    check,
    `const fs = require("node:fs");
     const file = "src/exec/greet.ts";
     if (fs.existsSync("other.txt") && fs.existsSync(file) && fs.readFileSync(file, "utf8").includes("rude")) {
       console.log(${JSON.stringify(REASON)});
       process.exit(1);
     }`,
  );
  const file = join(root, "factory.yaml");
  const doc = readFactoryYaml(file);
  const env = present(
    doc.blueprint.stages["land"]?.["x-ofs"]?.run?.env,
    "the environment of the land stage",
  );
  env["LAND_CHECK"] = `node "${check}"`;
  env["LAND_RECHECK"] = `node "${check}"`;
  writeFileSync(file, stringify(doc));
  return root;
}

it("starts an implement visit with the reason when a landing is broken, and lands the repair without asking again", async () => {
  const home = temp("home");
  const factory = landingCopy();
  const seed = {
    ...LANDING_SEED,
    "src/exec/keep.ts": "export const keep = 1;\n",
  };
  const { remote, checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    seed,
    "ofs-runtime",
  );
  // The landing writes the commit as whoever the checkout names.
  git(checkout, "config", "user.name", "ofs-test");
  git(checkout, "config", "user.email", "ofs-test@example.invalid");
  mapRoles(home, ["reporter"]);
  const registered = await cli(
    ["register", factory, "--checkout", `gigabrain-os/ofs-runtime=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const gh = setupGh(temp("gh"), home, [
    ...noPrThen(42, PR_URL),
    createsPr(PR_URL),
    editsPr(PR_URL),
    {
      match: ["pr", "view"],
      stdout: JSON.stringify({
        number: 42,
        title: "Add greet()",
        body: "",
        state: "OPEN",
        baseRefName: "main",
        mergeCommit: null,
      }),
    },
    { match: ["pr", "close"] },
  ]);
  const drivers = fakeDrivers([
    // The repair first does what the landing tells it to, as its prompt has it.
    {
      kind: "stage",
      stage: "implement",
      visit: 2,
      reply: (turn) => {
        const merge = /git merge --no-ff --no-commit ([0-9a-f]{40})/;
        const tip = present(
          merge.exec(turn.prompt)?.[1],
          "the merge in the implementer's prompt",
        );
        git(turn.cwd, "merge", "--no-ff", "--no-commit", tip);
        return reply.done(
          { summary: "made it polite" },
          { files: greeting("kind") },
        );
      },
    },
    ...ownFactoryRules(PR_URL, () => greeting("rude")),
  ]);
  const opts = {
    home,
    cwd: checkout,
    driverFactory: drivers.factory,
    env: gh.env,
  };
  const run = await cli(
    ["run", "Add greet().", "--criteria", ownCriteriaFile(temp("criteria"))],
    opts,
  );
  const taskId = taskIdFrom(run.out);

  // Somebody else's change lands while the task waits for its answer.
  const other = otherClone(temp("other"), remote, seed, {
    "other.txt": "somebody else's\n",
  });
  const moved = putOn(remote, other);

  const answered = await cli(["answer", gateIdFrom(run.out), "ship"], opts);
  expect(answered.out + answered.err).toMatch(saysOf(taskId, "completed"));

  const store = Store.open(
    { name: "ofs-runtime", root: factory },
    { env: { OFS_HOME: home } },
  );
  const events = readTaskLog(store, taskId);
  store.close();
  expect(
    events.flatMap((e) => (e.type === "stage.started" ? [e.stage] : [])),
  ).toEqual([
    "implement",
    "review",
    "pages_changed",
    "deliver",
    "full_checks",
    "ship",
    "land",
    "implement",
    "review",
    "pages_changed",
    "deliver",
    "full_checks",
    "land",
  ]);
  expect(events.filter((e) => e.type === "gate.opened")).toHaveLength(1);

  // The implementer has the reason, that it is a landing that failed, and that main has moved.
  const prompt = drivers
    .calls()
    .find((c) => c.meta.stage === "implement" && c.meta.visit === 2)?.prompt;
  expect(prompt).toContain("Outputs of stage `land` (visit 1)");
  expect(prompt).toContain('"result": "broken"');
  expect(prompt).toContain(REASON);
  expect(prompt).toContain("main has moved since this branch");
  expect(prompt).toContain(`git merge --no-ff --no-commit ${moved}`);
  expect(prompt).toContain("this is a failed landing and not a review");

  // One commit concludes the merge the implementer left uncommitted, with the repair in it.
  const merged = git(checkout, "log", "--all", "--merges", "--format=%H %P")
    .split("\n")
    .find((line) => line.endsWith(` ${moved}`));
  const [commit, before] = present(merged, "the merge of main").split(" ");
  const file = "src/exec/greet.ts";
  expect(git(checkout, "show", `${before}:${file}`)).toContain("rude");
  expect(git(checkout, "show", `${commit}:${file}`)).toContain("kind");

  // Only the repair reached main, on top of the other change.
  expect(git(remote, "rev-parse", "main^")).toBe(moved);
  expect(git(remote, "show", "main:src/exec/greet.ts")).toContain("kind");
});

/**
 * This repository's own factory when a task's work turns out to be on main already
 * (docs/delivery.md, "Nothing to deliver"): the review reads the criteria against the tree as it
 * is, an approval completes the task without a pull request, and anything else goes back to the
 * implementer. The rest of the route is in `own-factory-early.test.ts` and `own-factory.test.ts`.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import {
  emptyTaskSpend,
  foldTaskSpend,
  numbersReport,
  taskNumbers,
} from "../../src/numbers/index.js";
import { git, makeDeliveryRepos, mapRoles } from "../helpers/delivery.js";
import { createsPr, noPrThen } from "../helpers/fake-gh.js";
import { setupShellGh } from "../helpers/fake-gh-shell.js";
import {
  factoryCopy,
  ownCriteriaFile,
  ownFactoryRules,
} from "./own-factory-yaml.js";
import { cli, fakeDrivers, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp("file");
const PR_URL = "https://github.com/gigabrain-os/ofs-runtime/pull/42";
const FINDING = "the greeting is not polite";

const REFUSED = reply.done({
  verdict: "changes_requested",
  criteria: [{ id: "AC1", met: false, evidence: "scripted" }],
  findings: [
    {
      severity: "high",
      file: "src/exec/keep.ts",
      line: 1,
      description: FINDING,
      blocks: "criterion",
    },
  ],
});

/**
 * Runs one task whose implementer changes `files(visit)`; `reviews` are the reviews before the
 * approvals.
 */
async function run(input: {
  files: (visit: number) => Record<string, string>;
  reviews?: FakeRule[];
}) {
  const home = temp("home");
  const factory = factoryCopy(
    temp("factory"),
    join(temp("checks"), "log"),
    "wait",
  );
  const { remote, checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    { "src/exec/keep.ts": "export const keep = 1;\n" },
    "ofs-runtime",
  );
  mapRoles(home, ["reporter"]);
  const registered = await cli(
    ["register", factory, "--checkout", `gigabrain-os/ofs-runtime=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const gh = setupShellGh(temp("gh"), home, [
    ...noPrThen(42, PR_URL, true),
    createsPr(PR_URL),
  ]);
  const drivers = fakeDrivers([
    ...(input.reviews ?? []),
    {
      kind: "stage",
      stage: "early_checks",
      reply: reply.done({
        title: "Add greet()",
        summary: "Adds greet().",
        approach: "A draft: the review has not ended.",
        keyFunctions: [],
      }),
    },
    ...ownFactoryRules(PR_URL, input.files),
  ]);
  const opts = {
    home,
    cwd: checkout,
    env: gh.env,
    driverFactory: drivers.factory,
  };
  const criteria = ownCriteriaFile(temp("criteria"));
  const ran = await cli(["run", "Add greet().", "--criteria", criteria], opts);
  const id = taskIdFrom(ran.out);
  const store = Store.open(
    { name: "ofs-runtime", root: factory },
    { env: { OFS_HOME: home } },
  );
  const events = readTaskLog(store, id);
  store.close();
  return {
    id,
    events,
    gh,
    said: ran.out + ran.err,
    of: (type: string) => events.filter((e) => e.type === type),
    main: git(remote, "rev-parse", "main"),
    show: async () => (await cli(["show", id], opts)).out,
    prompts: (stage: string) =>
      drivers
        .calls()
        .filter((c) => c.meta.stage === stage)
        .map((c) => c.prompt),
  };
}

const stagesOf = (events: readonly OfsEvent[]) =>
  events.flatMap((e) => (e.type === "stage.started" ? [e.stage ?? ""] : []));

describe.concurrent("factory/ when the work is on main already", () => {
  it("completes the task on an approving review, with no pull request and no visit to ship or land", async () => {
    const t = await run({ files: () => ({}) });
    expect(stagesOf(t.events), t.said).toEqual([
      "implement",
      "early_checks",
      "review",
      "nothing_to_land",
    ]);
    expect(t.gh.calls()).toEqual([]);
    expect(t.prompts("early_checks")).toHaveLength(1);
    expect(t.of("task.completed")).toHaveLength(1);
    // Done autonomously, with no pull request and no landing to count.
    const { total } = numbersReport([taskNumbers(t.id, t.events)]);
    expect(total.clean.share.value).toBe(1);
    const spend = emptyTaskSpend(t.id);
    for (const event of t.events) foldTaskSpend(spend, event);
    expect(spend.pullRequest).toBeUndefined();
    expect(spend.merged).toBeUndefined();
    // What the implementer and the reviewer said is in the task's outputs.
    const shown = await t.show();
    expect(shown).toContain(
      `  status: completed: nothing to change; the work is on main as ${t.main.slice(0, 12)}\n`,
    );
    expect(shown).toContain("made the change");
    expect(shown).toContain('"evidence":"scripted"');
    expect(shown).not.toContain("  pull request:");
  });

  it("goes back to the implementer with the findings when the review asks for changes, and then delivers", async () => {
    const t = await run({
      files: (visit): Record<string, string> =>
        visit === 1
          ? {}
          : { "src/exec/greet.ts": "export const greet = () => 'hi';\n" },
      reviews: [{ kind: "stage", stage: "review", visit: 1, reply: REFUSED }],
    });
    expect(stagesOf(t.events).slice(0, 8), t.said).toEqual([
      "implement",
      "early_checks",
      "review",
      "nothing_to_land",
      "implement",
      "early_checks",
      "early_started",
      "review",
    ]);
    expect(t.prompts("implement")[1]).toContain(FINDING);
    // The second round had a change, and one pull request was opened for it.
    expect(
      t.gh.calls().filter(({ args }) => args[1] === "create"),
    ).toHaveLength(1);
  });
});

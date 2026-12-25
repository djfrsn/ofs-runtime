/**
 * A delivery with nothing to deliver (docs/delivery.md, "Nothing to deliver"): the task's branch
 * holds no commit its base lacks, so the forge is not asked, no turn is made again, and the log
 * and the stage's outputs say so. What follows is the blueprint's. The scripted agent, a fake `gh`
 * and a local bare repository: no network, no model.
 */
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { z } from "zod";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { BESIDE } from "../helpers/beside.js";
import {
  git,
  makeDeliveryRepos,
  writeDeliverFactory,
  setupGh,
} from "../helpers/delivery.js";
import { createsPr, noPrThen } from "../helpers/fake-gh.js";
import { logOf } from "../review/helpers.js";
import * as sync from "./deliver-sync-setup.js";
import { cli, fakeDrivers, parseJson, taskIdFrom, useTemp } from "./helpers.js";
import {
  readFactoryYaml,
  type FactoryYamlDocument,
} from "./own-factory-yaml.js";

const temp = useTemp("file");
const PR_URL = "https://github.com/example/demo-app/pull/11";

type Stages = FactoryYamlDocument["blueprint"]["stages"];

/** What these tests read of `ofs show --json`. */
const Shown = z.looseObject({
  status: z.string(),
  failureReason: z.string().optional(),
  outputs: z.record(
    z.string(),
    z.object({ visit: z.number(), outputs: z.unknown() }),
  ),
  nothingDelivered: z.unknown().optional(),
});

/** Runs one task whose implementer changes `files`, in a factory `edit` has changed. */
async function run(input: {
  files?: Record<string, string>;
  /** What the delivering turn writes beside the words of the description. */
  extra?: Record<string, string>;
  edit?: (stages: Stages) => void;
  /** Replies that go before the usual ones. */
  rules?: FakeRule[];
}) {
  const home = temp("home");
  const factory = writeDeliverFactory(join(temp("factory"), "nothing"), {
    name: "nothing",
    maxAttempts: 3,
  });
  const file = join(factory, "factory.yaml");
  const doc = readFactoryYaml(file);
  input.edit?.(doc.blueprint.stages);
  writeFileSync(file, stringify(doc));
  const { remote, checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    { "README.md": "# demo app\n" },
  );
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const gh = setupGh(temp("gh"), home, [
    ...noPrThen(11, PR_URL),
    createsPr(PR_URL),
  ]);
  const rules: FakeRule[] = [
    ...(input.rules ?? []),
    {
      kind: "stage",
      stage: "implement",
      reply: reply.done(
        { summary: "nothing was missing" },
        { files: input.files ?? {} },
      ),
    },
    {
      kind: "stage",
      stage: "deliver",
      reply: reply.done({
        title: "Add the greeting",
        summary: "Adds greet().",
        approach: "One file.",
        keyFunctions: [],
        ...input.extra,
      }),
    },
    { kind: "stage", stage: "verify", reply: reply.done({ status: "done" }) },
  ];
  const drivers = fakeDrivers(rules);
  const opts = {
    home,
    cwd: checkout,
    env: gh.env,
    driverFactory: drivers.factory,
  };
  const ran = await cli(["run", "Add a greeting."], opts);
  const id = taskIdFrom(ran.out);
  const events = await logOf(home, id);
  const shown = parseJson(Shown, (await cli(["show", id, "--json"], opts)).out);
  return {
    ran,
    id,
    events,
    shown,
    gh,
    main: git(remote, "rev-parse", "main"),
    text: async () => (await cli(["show", id], opts)).out,
    turnsOf: (stage: string) =>
      drivers.calls().filter((c) => c.meta.stage === stage).length,
    of: (type: string) => events.filter((e) => e.type === type),
  };
}

/** A command stage after the delivery that is given the pull request, as a landing is. */
function needsPullRequest(marker: string) {
  return (stages: Stages) => {
    const { deliver } = stages;
    if (deliver !== undefined) deliver.to = "publish";
    stages["publish"] = {
      worker: "foreman",
      prompt: "The runtime publishes the pull request.",
      outputs: "Nothing.",
      "x-ofs": {
        run: {
          shell: "sh",
          command: `touch "${marker}"`,
          env: { PULL_REQUEST: "{{outputs.deliver.pullRequest}}" },
        },
      },
      to: "end",
    };
  };
}

describe("a delivery with nothing to deliver", BESIDE, () => {
  it("records the base's commit, asks neither the forge nor the agent again, and goes on along the ordinary edge", async () => {
    const t = await run({});
    expect(t.ran.code, t.ran.out + t.ran.err).toBe(0);
    expect(t.gh.calls()).toEqual([]);
    expect(t.turnsOf("deliver")).toBe(1);
    expect(t.of("deliver.nothing").map((e) => e.payload)).toEqual([
      {
        visit: 1,
        attempt: 1,
        branch: expect.stringContaining(t.id),
        head: t.main,
        base: "main",
        commit: t.main,
      },
    ]);
    expect(t.of("deliver.failed")).toEqual([]);
    expect(t.of("deliver.started")).toEqual([]);
    expect(t.turnsOf("verify")).toBe(1);
    expect(t.shown.status).toBe("completed");
    expect(t.shown.outputs["deliver"]?.outputs).toMatchObject({
      delivered: "nothing",
      nothingDelivered: `nothing was delivered: the branch holds what main holds (${t.main})`,
    });
    expect(t.shown.nothingDelivered).toMatchObject({
      base: "main",
      commit: t.main,
    });
    expect(await t.text()).toContain(
      `  status: completed: nothing to change; the work is on main as ${t.main.slice(0, 12)}\n`,
    );
  });

  it("is followed by the edge that reads it", async () => {
    const t = await run({
      edit: ({ deliver }) => {
        if (deliver === undefined) return;
        deliver.to = [
          {
            stage: "end",
            when: "There was nothing to deliver.",
            "x-ofs": { when: { output: "delivered", equals: "nothing" } },
          },
          { stage: "verify", when: "Any other delivery." },
        ];
      },
    });
    expect(t.shown.status, t.ran.err).toBe("completed");
    expect(t.turnsOf("verify")).toBe(0);
  });

  it("fails a later stage that needs the pull request once, before its command, with a reason that names the fact", async () => {
    const marker = join(temp("marker"), "ran");
    const t = await run({ edit: needsPullRequest(marker) });
    expect(t.shown.status).toBe("failed");
    expect(t.shown.failureReason).toContain(
      `{{outputs.deliver.pullRequest}}, and nothing was delivered: the branch holds what main holds (${t.main})`,
    );
    expect(existsSync(marker)).toBe(false);
    expect(
      t.of("stage.started").filter((e) => e.stage === "publish"),
    ).toHaveLength(1);
    expect(t.gh.calls()).toEqual([]);
  });

  // The output decides an edge, so no turn may write it.
  it("is never what a turn says: a change is delivered whatever its outputs claim", async () => {
    const t = await run({
      files: { "greet.js": "export const greet = () => 'hi';\n" },
      extra: { delivered: "nothing", nothingDelivered: "made up" },
    });
    expect(t.shown.outputs["deliver"]?.outputs).toMatchObject({
      pullRequest: PR_URL,
    });
    expect(t.shown.outputs["deliver"]?.outputs).not.toHaveProperty("delivered");
    expect(t.shown.outputs["deliver"]?.outputs).not.toHaveProperty(
      "nothingDelivered",
    );
    expect(t.of("deliver.nothing")).toEqual([]);
  });
});

describe("a delivery that syncs and has nothing to deliver", BESIDE, () => {
  it("leaves a later delivery that does not sync to look for itself", async () => {
    const words = {
      title: "Add the greeting",
      summary: "Adds greet().",
      approach: "One file.",
      keyFunctions: [],
    };
    const t = await run({
      files: { "greet.js": "export const greet = () => 'hi';\n" },
      edit: (stages) => {
        const { deliver } = stages;
        if (deliver === undefined) return;
        deliver["x-ofs"] = {
          checks: [{ name: "check", run: "git --version" }],
          deliver: { base: "main", rework: "implement", sync: true },
        };
        deliver.to = "redeliver";
        stages["redeliver"] = {
          worker: "implementer",
          prompt: "Write the pull request's description.",
          outputs: "The parts of the description the runtime asks for.",
          "x-ofs": { deliver: { base: "main" } },
          to: "end",
        };
      },
      rules: [
        {
          kind: "stage",
          stage: "redeliver",
          // Somebody merges the pull request after the sync, and the checkout sees it.
          reply: (turn) => {
            git(turn.cwd, "push", "-q", "origin", "HEAD:main");
            return reply.done(words);
          },
        },
      ],
    });
    expect(t.shown.status, t.ran.out + t.ran.err).toBe("completed");
    expect(t.of("deliver.synced").length).toBeGreaterThan(0);
    expect(t.of("deliver.pushed")).toHaveLength(1);
    expect(
      t.of("deliver.nothing").map((e) => [e.stage, e.payload]),
    ).toMatchObject([["redeliver", { attempt: 1, commit: t.main }]]);
    // The merge is noted without a commit: which one it was is not known here.
    const [merge] = t.of("task.intervened").map((e) => e.payload);
    expect(merge).toMatchObject({
      kind: "merge",
      noticed: { in: "delivery" },
    });
    expect(merge).not.toHaveProperty("noticed.commit");
  });

  it("counts the runtime's own merge of the base as nothing", async () => {
    let target = "";
    const s = await sync.setup(temp, {
      files: () => ({}),
      implement: { 1: () => (target = s.moveMain({ "other.txt": "x\n" })) },
    });
    const id = await sync.runTask(s);
    const events = sync.logOf(s, id);
    expect(s.gh.calls()).toEqual([]);
    expect(sync.pushed(events)).toEqual([]);
    expect(
      events.flatMap((e) => (e.type === "deliver.nothing" ? [e.payload] : [])),
    ).toMatchObject([{ base: "main", commit: target }]);
  });

  it("finds a pull request that somebody merged meanwhile, and records that merge", async () => {
    const s = await sync.setup(temp, {
      files: sync.FEATURE,
      again: (visit) => visit === 1,
      verify: {
        1: (cwd) =>
          git(
            s.remote,
            "update-ref",
            "refs/heads/main",
            git(cwd, "rev-parse", "HEAD"),
          ),
      },
    });
    const id = await sync.runTask(s);
    const events = sync.logOf(s, id);
    const [delivered] = sync.pushed(events);
    expect(sync.pushed(events)).toHaveLength(1);
    expect(
      events.flatMap((e) => (e.type === "deliver.nothing" ? [e.payload] : [])),
    ).toMatchObject([{ visit: 2, commit: delivered }]);
    expect(
      events.flatMap((e) => (e.type === "task.intervened" ? [e.payload] : [])),
    ).toMatchObject([{ kind: "merge", by: "runtime" }]);
    // The task has a pull request, so `ofs show` names that and not the end without one.
    const shown = (await cli(["show", id], s.opts)).out;
    expect(shown).toContain("  status: completed\n");
    expect(shown).toContain("  pull request:");
  });
});

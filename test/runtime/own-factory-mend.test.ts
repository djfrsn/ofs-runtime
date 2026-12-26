/**
 * This repository's own factory when a landing broke main (docs/delivery.md, "When the target branch is red"),
 * from the poll of `self-healing` to the end of its task: a copy of `factory/`, a bare repository as
 * the remote, a fake `gh` as the forge and the scripted agent. What `mend.mjs` decides by itself is in
 * `test/factory/mend.test.ts`.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import type { OfsEvent } from "../../src/exec/events.js";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import { comparePath } from "../../factory/poll/main.mjs";
import {
  forge,
  type MadeRun,
  NO_BUILD,
  onWindows,
  type Red,
} from "../factory/main-forge.js";
import { BESIDE } from "../helpers/beside.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import {
  git,
  makeDeliveryRepos,
  mapRoles,
  setupGh,
} from "../helpers/delivery.js";
import { createsPr, editsPr, noPrThen } from "../helpers/fake-gh.js";
import { commitAgain, putOn, refOf } from "../helpers/repo-again.js";
import { copyCheckout } from "../helpers/repo-template.js";
import {
  FACTORY,
  factoryCopy,
  LANDING_SEED,
  ownFactoryRules,
  readFactoryYaml,
} from "./own-factory-yaml.js";
import { cli, fakeDrivers, gateIdFrom, present, useTemp } from "./helpers.js";

const temp = useTemp("file");
const { entry } = useBuiltCli("modules");
const PR_URL = "https://github.com/gigabrain-os/ofs-runtime/pull/42";
const SEED = {
  ...LANDING_SEED,
  "factory/factory.yaml": readFileSync(join(FACTORY, "factory.yaml"), "utf8"),
  "src/exec/keep.ts": "export const keep = 1;\n",
};
const RUN = 50;
/** The message of the commit that broke main, as a landing writes it. */
const LANDED = "Greet louder (#12)\n\nTicket: X-greet\n\nofs-task: t-abc123";
const PLAIN = [onWindows("test/cli/greet.test.ts")];

/** This build's `ofs` first on the path, as a command has it from a built runner. */
function withOfs(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const bin = temp("bin");
  const run = `"${process.execPath}" "${entry()}"`;
  writeFileSync(join(bin, "ofs"), `#!/bin/sh\nexec ${run} "$@"\n`, {
    mode: 0o755,
  });
  writeFileSync(join(bin, "ofs.cmd"), `@${run} %*\r\n`);
  const path = `${bin}${delimiter}${env["PATH"] ?? ""}`;
  return { ...env, PATH: path, Path: path };
}

/** The turns of a repair: it takes in the broken main as it is told, and is approved. */
const rules = (): FakeRule[] => [
  {
    kind: "stage",
    stage: "implement",
    reply: (turn) => {
      const tips = [
        ...turn.prompt.matchAll(
          /git merge --no-ff --no-commit ([0-9a-f]{40})/g,
        ),
      ];
      const tip = tips.at(-1)?.[1];
      if (tip !== undefined)
        git(turn.cwd, "merge", "--no-ff", "--no-commit", tip);
      return reply.done(
        { summary: "mended it" },
        { files: { "broken.txt": `try ${turn.meta.visit}\n` } },
      );
    },
  },
  {
    kind: "stage",
    stage: "review",
    reply: reply.done({
      verdict: "approved",
      criteria: ["AC1", "AC2"].map((id) => ({
        id,
        met: true,
        evidence: "scripted",
      })),
      findings: [],
    }),
  },
  ...ownFactoryRules(PR_URL, () => ({})),
];

/** A machine whose main somebody's landing broke, and which the poll has not looked at yet. */
async function broken(what: Red[]) {
  const home = temp("home");
  const { remote, checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    SEED,
    "ofs-runtime",
  );
  const green = refOf(remote, "refs/heads/main");
  const other = copyCheckout(join(temp("other"), "work"), SEED, remote);
  commitAgain(other, { "broken.txt": "x\n" }, LANDED);
  const red = putOn(remote, other);
  // The landing writes the commit as whoever the checkout names.
  appendFileSync(
    join(checkout, ".git", "config"),
    "[user]\n\tname = ofs-test\n\temail = ofs-test@example.invalid\n",
  );

  const factory = factoryCopy(temp("factory"), join(temp("checks"), "log"));
  const file = join(factory, "factory.yaml");
  const doc = readFactoryYaml(file);
  const run = present(doc.blueprint.stages["mend"]?.["x-ofs"]?.run, "mend");
  run.env = { ...run.env, MEND_KEY: `${red}:${RUN}` };
  writeFileSync(file, stringify(doc));
  mapRoles(home, ["reporter"]);
  const registered = await cli(
    ["register", factory, "--checkout", `gigabrain-os/ofs-runtime=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);

  const runs: MadeRun[] = [
    { id: RUN, sha: red, red: what, attempt: 2 },
    { id: RUN - 1, sha: green },
  ];
  const pulls = [
    {
      match: ["pr", "view"],
      stdout: JSON.stringify({
        number: 42,
        title: "Mend it",
        body: "",
        state: "OPEN",
        baseRefName: "main",
        mergeCommit: null,
      }),
    },
    { match: ["pr", "close"] },
    ...noPrThen(42, PR_URL),
    createsPr(PR_URL),
    editsPr(PR_URL),
  ];
  const gh = setupGh(temp("gh"), home, []);
  const says = (suspects: Parameters<typeof forge>[0]["suspects"] = []) =>
    gh.script([
      ...forge({ main: runs, suspects }),
      {
        match: ["api", comparePath(green, red)],
        stdout: JSON.stringify({
          commits: [{ sha: red, commit: { message: LANDED } }],
        }),
      },
      ...pulls,
    ]);
  says();
  const drivers = fakeDrivers(rules());
  let now = Date.parse("2026-12-23T10:01:00Z");
  const opts = {
    home,
    cwd: checkout,
    driverFactory: drivers.factory,
    env: withOfs(gh.env),
    runtime: { now: () => now, pollMs: 1 },
  };
  const stored = <T>(read: (store: Store) => T): T => {
    const store = Store.open(
      { name: "ofs-runtime", root: factory },
      { env: { OFS_HOME: home } },
    );
    try {
      return read(store);
    } finally {
      store.close();
    }
  };
  /** The runner works until nothing is due any more; each call is a minute later. */
  const go = async () => {
    const ran = await cli(["start", "--drain"], opts);
    now += 70_000;
    return ran.out + ran.err;
  };
  await go();
  const said = await go();
  const tasks = () => stored((store) => store.listTasks());
  const [task] = tasks();
  const id = present(task?.id, `a task in:\n${said}`);
  const events = (): OfsEvent[] => stored((store) => readTaskLog(store, id));
  return {
    red,
    green,
    remote,
    says,
    go,
    tasks,
    events,
    id,
    show: async () => (await cli(["show", id], opts)).out,
    /** Main is tested with what landed last. */
    tested: (how: Red[] | undefined) => {
      runs.unshift({
        id: (runs[0]?.id ?? RUN) + 1,
        sha: refOf(remote, "refs/heads/main"),
        ...(how !== undefined && { red: how }),
      });
      says();
    },
    stages: () =>
      events().flatMap((e) =>
        e.type === "stage.started" ? [e.stage ?? ""] : [],
      ),
    gates: () =>
      events().flatMap((e) =>
        e.type === "gate.opened" ? [e.payload.gate] : [],
      ),
    answer: async (choice: string) => {
      const gates = await cli(["gates"], opts);
      const answered = await cli(
        ["answer", gateIdFrom(gates.out), choice, "--no-run"],
        opts,
      );
      expect(answered.code, answered.out + answered.err).toBe(0);
      await go();
    },
  };
}

const REPAIR = [
  "implement",
  "review",
  "pages_changed",
  "deliver",
  "ship_facts",
  "ship",
  "land",
  "mend",
];

describe("factory/ when a landing broke main", BESIDE, () => {
  it("AC3, AC4: starts one repair, first in line, shows its suspects, and asks after two that did not help", async () => {
    const m = await broken(PLAIN);
    expect(m.stages(), JSON.stringify(m.events().at(-1))).toEqual([
      "mend",
      ...REPAIR.slice(0, -2),
    ]);
    expect(m.tasks()[0]?.trigger).toMatchObject({
      automation: "self-healing",
      key: `${m.red}:${RUN}`,
      urgent: true,
    });
    // `ofs show` has the suspects: in the request, and as the stage recorded them.
    const shown = await m.show();
    expect(shown).toContain(
      `- ${m.red} "Greet louder (#12)": pull request #12, task t-abc123, ticket X-greet`,
    );
    expect(shown).toContain(
      `"suspects":[{"sha":"${m.red}","title":"Greet louder (#12)","pull":12,"task":"t-abc123","ticket":"X-greet"}]`,
    );
    // The change stays on main, and a later look starts no second repair.
    await m.go();
    expect(m.tasks()).toHaveLength(1);
    expect(refOf(m.remote, "refs/heads/main")).toBe(m.red);

    await m.answer("ship");
    expect(m.stages()).toEqual(["mend", ...REPAIR]);
    expect(git(m.remote, "rev-parse", "main^")).toBe(m.red);
    // It did not help: the implementer goes on. The second does not help either.
    m.tested(PLAIN);
    await m.go();
    expect(m.stages()).toEqual(["mend", ...REPAIR, ...REPAIR.slice(0, -2)]);
    await m.answer("ship");
    m.tested(PLAIN);
    await m.go();
    expect(m.gates()).toEqual(["ship", "ship", "mend"]);
    expect(m.tasks()).toHaveLength(1);
  }, 180_000);

  it("AC5: takes a landing after which main does not build back out, and asks nobody", async () => {
    const m = await broken([NO_BUILD]);
    expect(m.stages()).toEqual(["mend"]);
    m.says([
      {
        run: {
          id: 70,
          sha: m.red,
          title: `suspects ${m.red.slice(0, 12)}-${m.id}`,
        },
        ended: { [m.green]: "success", [m.red]: "failure" },
      },
    ]);
    await m.go();
    expect(m.stages(), JSON.stringify(m.events().at(-1))).toEqual([
      "mend",
      "deliver",
      "ship_facts",
      "ship",
      "land",
      "mend",
    ]);
    expect(m.gates()).toEqual([]);
    expect(git(m.remote, "rev-parse", "main^")).toBe(m.red);
    expect(git(m.remote, "rev-parse", "main^{tree}")).toBe(
      git(m.remote, "rev-parse", `${m.green}^{tree}`),
    );
    m.tested(undefined);
    await m.go();
    expect(m.events().map(({ type }) => type)).toContain("task.completed");
  }, 180_000);
});

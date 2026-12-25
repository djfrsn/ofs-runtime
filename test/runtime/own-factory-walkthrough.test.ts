/**
 * The two stages of this repository's own factory that record a changed page (`pages_changed` and
 * `walkthrough`, docs/delivery.md), end to end with the scripted agent: which tasks reach the
 * second, what is attached, and that nothing they miss stops a task. The repository of the task
 * holds the scripts and no page that could be built, so nothing is recorded here; a real
 * recording is in `test/browser/next/walkthrough.test.ts`.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";
import { storedDocuments } from "../../src/documents/log.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { reply } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import type { Json } from "../../src/model/types.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { makeDeliveryRepos, mapRoles } from "../helpers/delivery.js";
import { createsPr, noPrThen } from "../helpers/fake-gh.js";
import { setupShellGh } from "../helpers/fake-gh-shell.js";
import {
  FACTORY,
  factoryCopy,
  LANDING_SEED,
  landingGh,
  ownCriteriaFile,
  ownFactoryRules,
  ownFactoryStages,
} from "./own-factory-yaml.js";
import { cli, fakeDrivers, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp("file");
const { entry } = useBuiltCli("modules");
const PR_URL = "https://github.com/gigabrain-os/ofs-runtime/pull/42";

const SCRIPTS = Object.fromEntries(
  readdirSync(join(FACTORY, "walkthrough")).map((name) => [
    `factory/walkthrough/${name}`,
    readFileSync(join(FACTORY, "walkthrough", name), "utf8"),
  ]),
);
const PAGE = { "app/src/kit/button.tsx": "export const Button = 1;\n" };
const WALKTHROUGH: Json = {
  steps: [
    {
      open: "/workbench?section=button",
      caption: "The new button",
      criterion: "AC1",
    },
    { click: { role: "button", name: "Save" }, caption: "It saves" },
  ],
};

/**
 * `env` with an `ofs` first on its path: this build's, as a command has it from a built runner.
 * The runner of these tests is the sources, which give a command none (`ownCliFolder`).
 */
function withOfs(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const bin = temp("bin");
  writeFileSync(
    join(bin, "ofs"),
    `#!/bin/sh\nexec '${process.execPath}' '${entry()}' "$@"\n`,
    { mode: 0o755 },
  );
  writeFileSync(
    join(bin, "ofs.cmd"),
    `@"${process.execPath}" "${entry()}" %*\r\n`,
  );
  const path = `${bin}${delimiter}${env["PATH"] ?? ""}`;
  return { ...env, PATH: path, Path: path };
}

/** Runs a task whose implementer changes `files` and ends with `outputs`, up to its gate. */
async function task(
  files: Record<string, string>,
  outputs: Record<string, Json>,
  scripts: Record<string, string> = SCRIPTS,
) {
  const home = temp("home");
  const factory = factoryCopy(temp("factory"), join(temp("checks"), "log"));
  const { checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    {
      ...LANDING_SEED,
      ...scripts,
      ".gitignore": "test-output/\n",
      "src/exec/keep.ts": "export const keep = 1;\n",
      "app/src/kit/button.tsx": "export const Button = 0;\n",
    },
    "ofs-runtime",
  );
  mapRoles(home, ["reporter"]);
  const registered = await cli(
    ["register", factory, "--checkout", `gigabrain-os/ofs-runtime=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const gh = setupShellGh(
    temp("gh"),
    home,
    landingGh([...noPrThen(42, PR_URL), createsPr(PR_URL)]),
  );
  const drivers = fakeDrivers([
    {
      kind: "stage",
      stage: "implement",
      reply: reply.done({ summary: "made the change", ...outputs }, { files }),
    },
    ...ownFactoryRules(PR_URL, () => files),
  ]);
  const criteria = ownCriteriaFile(temp("criteria"));
  const run = await cli(["run", "Change it.", "--criteria", criteria], {
    home,
    cwd: checkout,
    driverFactory: drivers.factory,
    env: withOfs(gh.env),
  });
  expect(run.err).toBe("");
  const id = taskIdFrom(run.out);
  const store = Store.open(
    { name: "ofs-runtime", root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    return {
      out: run.out,
      events: readTaskLog(store, id),
      attached: storedDocuments(store, id),
      turns: drivers.calls().map((call) => call.meta.stage),
      prompt: drivers.calls().findLast((c) => c.meta.stage === "deliver")
        ?.prompt,
      published: gh
        .calls()
        .filter((call) => call.args.join(" ").includes("artifacts/")),
    };
  } finally {
    store.close();
  }
}

const stagesOf = (events: readonly OfsEvent[]) =>
  events.flatMap((e) => (e.type === "stage.started" ? [e.stage] : []));

/** What a stage ended with. */
const outputsOf = (events: readonly OfsEvent[], stage: string) =>
  events.flatMap((e) =>
    e.type === "output.accepted" && e.stage === stage
      ? [e.payload.outputs]
      : [],
  );

const kindsOf = (events: readonly OfsEvent[]) =>
  events.map((e) => e.type).filter((type) => type.startsWith("document."));

describe.concurrent("the walkthrough stages of factory/", () => {
  it("attach one document for a changed page, publish it and nothing else on the pull request, and go on when it could not be recorded", async () => {
    const t = await task(PAGE, { walkthrough: WALKTHROUGH });
    expect(t.out).toContain("waits at a gate");
    expect(stagesOf(t.events)).toEqual([
      "implement",
      "review",
      "pages_changed",
      "walkthrough",
      "deliver",
      "ship",
    ]);
    expect(t.turns).toEqual(["implement", "review", "deliver", "ship"]);
    expect(t.attached).toMatchObject([
      { name: "walkthrough.html", by: { kind: "stage", stage: "walkthrough" } },
    ]);
    expect(outputsOf(t.events, "walkthrough")).toMatchObject([
      {
        recorded: false,
        missing: [
          "The walkthrough could not be recorded: the packages of app/ are not installed",
        ],
      },
    ]);
    // A stage after it is given its words: each caption, and what is missing.
    expect(t.prompt).toContain("The new button AC1");
    expect(t.prompt).toContain("The walkthrough could not be recorded");
    // The recording, by its name, and no other document of the task (D-walkthrough-9).
    expect(t.published.map((call) => call.args.slice(0, 4))).toEqual([
      [
        "api",
        "--method",
        "PUT",
        expect.stringMatching(
          /^repos\/[^/]+\/[^/]+\/pulls\/42\/artifacts\/ofs-document-t-\w+-walkthrough\.html$/,
        ),
      ],
    ]);
  });

  it("attach nothing for a page without a walkthrough, and say so", async () => {
    const t = await task(PAGE, {});
    expect(stagesOf(t.events)).toContain("ship");
    expect(kindsOf(t.events)).toEqual(["document.not_found"]);
    expect(outputsOf(t.events, "walkthrough")).toMatchObject([
      {
        recorded: false,
        missing: ["the implementer gave no walkthrough with steps"],
      },
    ]);
  });

  it("cost a task that changes no page one short command and no word about a document", async () => {
    const t = await task(
      { "src/exec/greet.ts": "export const greet = 1;\n" },
      { walkthrough: WALKTHROUGH },
    );
    expect(stagesOf(t.events)).toEqual([
      "implement",
      "review",
      "pages_changed",
      "deliver",
      "ship",
    ]);
    expect(t.turns).toEqual(["implement", "review", "deliver", "ship"]);
    expect(kindsOf(t.events)).toEqual([]);
    const [at] = t.events.filter((e) => e.stage === "pages_changed");
    const next = t.events.find(
      (e) => e.type === "stage.started" && e.stage === "deliver",
    );
    expect(
      Date.parse(next?.time ?? "") - Date.parse(at?.time ?? ""),
    ).toBeLessThan(5000);
  });

  it("go on in a branch cut before the scripts were on main, and past one that crashes", async () => {
    const before = await task(PAGE, { walkthrough: WALKTHROUGH }, {});
    expect(stagesOf(before.events)).not.toContain("walkthrough");
    expect(outputsOf(before.events, "pages_changed")).toEqual([
      { pages: "none", reason: "this branch has no factory/walkthrough/" },
    ]);
    expect(stagesOf(before.events)).toContain("ship");
    const broken = await task(
      PAGE,
      { walkthrough: WALKTHROUGH },
      { ...SCRIPTS, "factory/walkthrough/record.mjs": "process.exit(3);\n" },
    );
    expect(stagesOf(broken.events)).toContain("walkthrough");
    expect(stagesOf(broken.events)).toContain("ship");
  });
});

// A command that is ended at its stage's limit fails the task: the script's own bounds fit in it.
it("gives the recording more time than the script gives itself", () => {
  const script = SCRIPTS["factory/walkthrough/record.mjs"] ?? "";
  const seconds = (name: string) =>
    Number(new RegExp(`const ${name} = (\\d+);`).exec(script)?.[1]);
  const own =
    2 * seconds("BUILD") + seconds("PICTURES") + seconds("ENCODE") + 300;
  const { run } = ownFactoryStages()["walkthrough"]?.["x-ofs"] ?? {};
  expect(run?.["timeoutSeconds"]).toBeGreaterThan(own);
});

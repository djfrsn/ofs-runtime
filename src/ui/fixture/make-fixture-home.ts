/**
 * Makes a `$OFS_HOME` for the control room's tests, screenshots and demos, with the fake agent
 * (no model, no network) and a fixed clock, so every run has the same counts, costs and texts
 * (ids, check durations and the runtime's own commit SHAs still differ between runs).
 *
 *   node dist/ui/fixture/make-fixture-home.js <dir> [--large]
 *   npm run ui:fixture -- <dir> [--large]
 *
 * `<dir>` must not exist or be empty. It gets `home/` (the `$OFS_HOME`), `factories/` (three
 * factory folders), `components/` (a local component registry) and `repos/` (their git
 * checkouts), and `fixture.json` (the manifest: which task and gate is which). Then:
 * `OFS_HOME=<dir>/home ofs ui`.
 *
 * What it holds: three factories; a task in each status (queued, running, waiting at a gate,
 * completed, failed, cancelled); open gates; a kickback; a failed check; a denied permission; a
 * retry; a cancel; a turn with no reported cost; scores of a validated and an unvalidated scorer;
 * a benchmark run of three configurations over two tasks, one of whose cells did not run and one
 * of whose configurations reported no cost; an event of an unknown type and one with a newer `schemaVersion`; a reply
 * holding markup; a proof plan with evidence and a review assignment; a task waiting at a gate
 * with an approved proof plan, so it has an evidence sheet; a task with a turn in flight (its
 * runner died mid-turn, so its log ends in a `turn.started` with no answer); a result the runtime
 * sent back because it did not match the stage's output schema; a refused command holding markup;
 * a benchmark configuration whose provider error holds the same markup. Every task of the first
 * factory carries two **documents** its `plan` stage attached (`x-ofs.documents`): a design and a
 * mock-up, both self-contained HTML, the mock-up holding a script that must never run.
 * The second factory also carries the improve loop: refused edge answers, reached visit limits and
 * recorded errors that repeat (one candidate, one roll-up, one pattern under the thresholds), its
 * folder in git, and three proposal records — one open on a branch, one dismissed as a patch, one
 * refused — written the way the runtime writes them, with no model asked.
 * The third factory (`release-train`)
 * is registered but never run: it holds a nested scope, three loops, a gate a command opens and a
 * worker that extends a shared component, for the Blueprint. `--large` adds a fourth factory
 * with 500 tasks and one task with 5,000 events.
 *
 * Human actions go through `runtime/human.ts`, nearly all as a non-interactive operator does
 * (`interactive: false`), so the log carries what such an operator leaves; one gate answer is
 * recorded as a person's at a terminal (`interactive: true`), so a reader can tell the two apart.
 * This module is not part of the control room's server and is never imported by it.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { stringify } from "yaml";
import { runCli } from "../../cli/program.js";
import { EVENT_SCHEMA_VERSION } from "../../exec/events.js";
import { factoryPaths } from "../../exec/home.js";
import { rootRunId } from "../../exec/ids.js";
import { Store } from "../../exec/store.js";
import { computeAgreement, writeAgreement } from "../../measure/agreement.js";
import { openBenchStore, runBenchmark } from "../../measure/index.js";
import { labelSamples } from "../../measure/labels.js";
import { registeredScorers } from "../../measure/veil.js";
import type { RegisteredFactory } from "../../registry/config.js";
import { registerFactory } from "../../registry/registry.js";
import { runtimeMeasureDeps } from "../../runtime/measure.js";
import { openRuntime, type RuntimeOptions } from "../../runtime/runtime.js";
import { docsFactory, makeRepo, storefrontFactory } from "./files.js";
import { makeImprove } from "./improve.js";
import { makeLarge } from "./large.js";
import {
  FIXTURE_NOW,
  type FixtureImprove,
  type FixtureManifest,
  type FixtureOptions,
} from "./manifest.js";
import { makePlugins } from "./plugins.js";
import { componentRegistry, releaseFactory } from "./release-factory.js";
import { Clock, operatorEnv, Script } from "./script.js";
import { docsStory, FixtureRun, storefrontStory } from "./story.js";

export {
  DESIGN_DOCUMENT,
  FIXTURE_NOW,
  MARKUP_IMAGE,
  MARKUP_SCRIPT,
  MOCK_DOCUMENT_NAME,
  type FixtureImprove,
  type FixtureManifest,
  type FixtureOptions,
} from "./manifest.js";

/** The three registered factories of the fixture. */
interface FixtureFactories {
  shop: RegisteredFactory;
  docs: RegisteredFactory;
  release: RegisteredFactory;
}

/** The machine config, the git checkouts, the factory folders and their registration. */
async function setUpHome(
  root: string,
  home: string,
  env: NodeJS.ProcessEnv,
): Promise<FixtureFactories> {
  // Machine config: roles for the review stage (the reviewer on another model family). The
  // reviewer role lists a second candidate, so the map shows that the review policy picks one of
  // them per task rather than always the first.
  writeFileSync(
    join(home, "config.yaml"),
    stringify({
      roles: {
        implementer: { adapter: "claude-code", model: "fixture-author" },
        reviewer: {
          adapter: "codex",
          model: "fixture-reviewer",
          candidates: [
            { adapter: "claude-code", model: "fixture-second-reviewer" },
          ],
        },
      },
    }),
  );
  const repo = (name: string, files: Record<string, string>) =>
    makeRepo(
      join(root, "repos", name),
      `https://github.com/example-org/${name}.git`,
      files,
    );
  const [shopRepo, docsRepo, platformRepo] = await Promise.all([
    repo("storefront", {
      "README.md": "# storefront\n",
      "src/templates/product.html": "<main></main>\n",
    }),
    repo("docs", {
      "README.md": "# docs\n",
      "docs/limits.md": "# Rate limits\n\nTo be written.\n",
    }),
    repo("platform", { "README.md": "# platform\n" }),
  ]);
  componentRegistry(join(root, "components"));
  const shopDir = storefrontFactory(join(root, "factories", "storefront"));
  const docsDir = docsFactory(join(root, "factories", "docs-site"));
  const releaseDir = releaseFactory(join(root, "factories", "release-train"));
  const shop = (
    await registerFactory(shopDir, {
      env,
      checkouts: { "example-org/storefront": shopRepo },
    })
  ).factory;
  const docs = (
    await registerFactory(docsDir, {
      env,
      checkouts: { "example-org/docs": docsRepo },
    })
  ).factory;
  // Registered, never run: the map shows its blueprint, and the overview shows an empty card.
  const release = (
    await registerFactory(releaseDir, {
      env,
      checkouts: { "example-org/platform": platformRepo },
    })
  ).factory;
  return { shop, docs, release };
}

/**
 * The agreement record of docs-quality as twenty labels would have made it: with its one scored
 * task no person could give them. The counts are made up; the rubric and the model are the judge's.
 */
function trustDocsQuality(
  env: NodeJS.ProcessEnv,
  entry: RegisteredFactory,
): void {
  const scorer = registeredScorers(entry, env)?.find(
    ({ slug }) => slug === "docs-quality",
  );
  if (scorer === undefined) throw new Error("docs-site has no docs-quality");
  const store = Store.open({ name: entry.name, root: entry.path }, { env });
  try {
    const [sample] = labelSamples(store, scorer);
    if (sample === undefined) throw new Error("docs-quality scored nothing");
    writeAgreement(store.paths, {
      ...computeAgreement({
        store,
        scorer,
        human: { [sample.key]: sample.judge.label },
        now: () => Date.parse(sample.at),
      }),
      n: 20,
      failed: { n: 10, agreed: 9 },
      passed: { n: 10, agreed: 10 },
      models: [{ model: sample.model, n: 20 }],
      agreement: 0.9,
      kappa: 0.84,
      validated: true,
    });
  } finally {
    store.close();
  }
}

/** Scores: docs-quality (validated after a person's labels agree) and clarity (never validated), and a benchmark run. */
async function scoreAndBench(
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
  runtimeOptions: RuntimeOptions,
  run: FixtureRun,
): Promise<void> {
  const clock = run.clock;
  const cli = async (args: string[]) => {
    let out = "";
    let err = "";
    const code = await runCli(
      args,
      { stdout: (t) => void (out += t), stderr: (t) => void (err += t) },
      { env, runtime: runtimeOptions, interactive: false },
    );
    if (code !== 0)
      throw new Error(`ofs ${args.join(" ")} exited ${code}: ${err}${out}`);
    return out;
  };
  clock.at(-1, 18);
  await cli(["score", run.taskOf("proof"), "--factory", "docs-site"]);
  trustDocsQuality(env, entry);
  clock.at(0, 9);
  await cli(["score", run.taskOf("proofSecond"), "--factory", "docs-site"]);
  // A benchmark run (its trial tasks live in the factory's separate benchmark area).
  clock.at(0, 9, 30);
  await smallBenchmark(runtimeOptions);
}

/** Two tasks are too few for a run a person queues, so its trials run here, without a runner. */
async function smallBenchmark(options: RuntimeOptions): Promise<void> {
  const measured = await runtimeMeasureDeps(options).openFactory("docs-site");
  const { factory, checkouts, commands, actor, env = {} } = measured;
  const store = openBenchStore(factory, { env });
  const judgeDriver = measured.createDriver({ kind: "judge" });
  try {
    await runBenchmark({
      factory,
      suite: "smoke",
      store,
      driverFor: ({ name }, hiddenFiles) =>
        measured.createDriver({
          kind: "trial",
          configuration: name,
          hiddenFiles,
        }),
      judgeDriver,
      checkouts,
      actor,
      ...(commands && { commands }),
    });
  } finally {
    await judgeDriver.close();
    store.close();
    await measured.close();
  }
}

export async function makeFixtureHome(
  dir: string,
  options: FixtureOptions = {},
  // A prepared copy may supply the standard histories. Both paths apply the same
  // size option and write the manifest here, including for the --large command.
  copyBase?: (root: string) => FixtureManifest,
): Promise<FixtureManifest> {
  mkdirSync(dir, { recursive: true });
  if (readdirSync(dir).length > 0) throw new Error(`${dir} is not empty`);
  const root = realpathSync.native(dir);
  const home = join(root, "home");
  const clock = new Clock();
  const script = new Script();
  // `OFS_ACTOR`: a fixture names no user of the machine it is made on.
  const env = operatorEnv({
    OFS_HOME: home,
    OFS_NO_OPEN: "1",
    OFS_ACTOR: "owner",
  });
  const manifest = copyBase
    ? copyBase(root)
    : await populateHome(root, home, env, script);
  if (options.large)
    manifest.large = await makeLarge(root, env, clock, script, manifest);
  writeFileSync(
    join(root, "fixture.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  return manifest;
}

/** The improve loop of docs-site: signals that repeat, and three proposals (no model is asked). */
function improveLoop(
  env: NodeJS.ProcessEnv,
  clock: Clock,
  entry: RegisteredFactory,
  run: FixtureRun,
): Promise<FixtureImprove> {
  const proof = run.taskOf("proof");
  const second = run.taskOf("proofSecond");
  const waiting = run.taskOf("proofWaiting");
  return makeImprove({
    env,
    clock,
    entry,
    tasks: {
      candidate: [proof, second, waiting],
      underThreshold: [proof, run.taskOf("docsWaiting")],
      visitLimit: [proof, proof, second],
      dismissed: [proof, second, waiting],
    },
  });
}

/** Runs one factory's story in a runtime of its own, and closes it. */
async function tell(
  story: (run: FixtureRun) => Promise<void>,
  options: RuntimeOptions,
  script: Script,
  clock: Clock,
): Promise<FixtureRun> {
  const runtime = openRuntime(options);
  const run = new FixtureRun(runtime, script, clock);
  try {
    await story(run);
  } finally {
    await runtime.close();
  }
  return run;
}

async function populateHome(
  root: string,
  home: string,
  env: NodeJS.ProcessEnv,
  script: Script,
): Promise<FixtureManifest> {
  mkdirSync(home);
  const { shop, docs, release } = await setUpHome(root, home, env);

  // The two factories share no task, no store and no checkout, so their stories are told beside
  // each other: most of the time here is waiting for git. A clock moves each time it is read, so
  // each story has its own, and its times do not depend on what the other does meanwhile.
  const options = (clock: Clock) => ({
    env,
    driverFactory: script.driver,
    now: clock.now,
    pollMs: 20,
  });
  const storefront = async () => {
    const clock = new Clock();
    const run = await tell(storefrontStory, options(clock), script, clock);
    // Two events this version does not read as their type: an unknown type and a newer schemaVersion.
    const { stateDb } = factoryPaths({ name: shop.name, root: shop.path }, env);
    return {
      run,
      injected: injectEvents(stateDb, shop.id, run.taskOf("completed")),
    };
  };
  const docsSite = async () => {
    const clock = new Clock();
    const run = await tell(docsStory, options(clock), script, clock);
    await scoreAndBench(docs, env, options(clock), run);
    return { run, improve: await improveLoop(env, clock, docs, run) };
  };
  const stories = [storefront(), docsSite()] as const;
  // Both have ended before a failure is passed on: none goes on in a folder that is removed.
  await Promise.allSettled(stories);
  const [{ run: shopRun, injected }, { run: docsRun, improve }] =
    await Promise.all(stories);

  const plugins = await makePlugins(root, env, { shop, docs });

  return {
    home,
    plugins,
    now: new Date(FIXTURE_NOW).toISOString(),
    factories: {
      storefront: { id: shop.id, name: shop.name },
      docs: { id: docs.id, name: docs.name },
      release: { id: release.id, name: release.name },
    },
    tasks: { ...shopRun.tasks, ...docsRun.tasks },
    gates: { ...shopRun.gates, ...docsRun.gates },
    injected,
    improve,
  };
}

function injectEvents(
  stateDb: string,
  factoryId: string,
  taskId: string,
): FixtureManifest["injected"] {
  const db = new DatabaseSync(stateDb);
  try {
    const last = db
      .prepare("SELECT COALESCE(MAX(seq), 0) AS seq FROM events")
      .get();
    const max = Number(last?.["seq"]);
    const base = { factoryId, taskId, runId: rootRunId(taskId) };
    const unknown = {
      schemaVersion: EVENT_SCHEMA_VERSION,
      id: "e-fixtureunk1",
      seq: max + 1,
      time: "2026-03-02T09:30:00.000Z",
      ...base,
      type: "deploy.announced",
      payload: {
        environment: "staging",
        note: "An event type from a later runtime version.",
      },
    };
    const newer = {
      schemaVersion: EVENT_SCHEMA_VERSION + 1,
      id: "e-fixturenew1",
      seq: max + 2,
      time: "2026-03-02T09:30:01.000Z",
      ...base,
      stage: "report",
      type: "stage.ended",
      payload: { visit: 1, headCommit: null, summary: { lines: 3 } },
    };
    const insert = db.prepare(
      "INSERT INTO events (seq, id, task_id, type, body) VALUES (?, ?, ?, ?, ?)",
    );
    for (const e of [unknown, newer])
      insert.run(e.seq, e.id, taskId, e.type, JSON.stringify(e));
    return { unknownType: unknown.id, newerSchema: newer.id };
  } finally {
    db.close();
  }
}

// ---------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------

async function main(argv: string[]): Promise<number> {
  const args = argv.filter((a) => !a.startsWith("--"));
  const large = argv.includes("--large");
  const [dir] = args;
  if (dir === undefined || args.length !== 1 || argv.includes("--help")) {
    process.stderr.write(
      "usage: make-fixture-home <dir> [--large]\n  <dir> must not exist or be empty; the $OFS_HOME is <dir>/home\n",
    );
    return 2;
  }
  const target = resolve(dir);
  if (existsSync(target) && readdirSync(target).length > 0) {
    process.stderr.write(`error: ${target} is not empty\n`);
    return 2;
  }
  const manifest = await makeFixtureHome(target, { large });
  process.stdout.write(
    `fixture home: ${manifest.home}\n  OFS_HOME=${manifest.home} ofs ui\n`,
  );
  return 0;
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      process.stderr.write(
        `error: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
      );
      process.exit(1);
    },
  );
}

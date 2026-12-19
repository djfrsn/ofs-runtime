import type {
  EffectiveFactory,
  Json,
  JsonObject,
  LeafStage,
  LoadedBenchmarkSuite,
} from "../model/types.js";
import {
  DEFAULT_CHECK_TIMEOUT_SECONDS,
  type CheckSpec,
} from "../exec/config.js";
import { BlueprintIndex } from "../exec/graph.js";
import { isObject, isString, objectList, stringList } from "../load/json.js";
import { workerHarness } from "../resolve/workers.js";
import { MeasureError, scorerModel } from "./scorers.js";

/** A benchmark suite as the runtime runs it (SPEC §5.8, plus `x-ofs` on its tasks). */

export interface StartingRef {
  codeForge: string;
  owner: string;
  name: string;
  /** 40 hex characters, lower case. */
  commit: string;
  /** `owner/name`: the key of the checkout map. */
  key: string;
}

/** A scripted answer to a gate: a choice (for gates with `x-ofs.answers`) or free text. */
export type GateScript = { choice?: string; text?: string };

export interface BenchTask {
  slug: string;
  title: string;
  prompt: string;
  successCriteria: string;
  tags: string[];
  refs: StartingRef[];
  /** `x-ofs.checks`: run in the trial workspace after the run; exit codes decide the outcome. */
  checks: CheckSpec[];
  /** `x-ofs.gateAnswers`, keyed by gate name or `<stage>/<gate>`. */
  gateAnswers: Record<string, GateScript | string>;
  file: string;
}

export interface WorkerOverride {
  worker: string;
  model?: string;
  harness?: JsonObject;
}

export interface BenchConfiguration {
  name: string;
  overrides: WorkerOverride[];
  /** True for the `default` configuration of a suite that declares none. */
  implicit: boolean;
}

export type BenchTarget =
  | { kind: "worker"; worker: string }
  | { kind: "stage"; stage: string }
  | { kind: "task" };

export interface BenchSuite {
  slug: string;
  name: string;
  description?: string;
  target: BenchTarget;
  configurations: BenchConfiguration[];
  tasks: BenchTask[];
  /** `correctnessScorer.model`, else `scorerDefaults.model`. */
  judgeModel?: string;
}

const SHORTHAND = /^([^\s/:@]+):([^\s:@]+)@([0-9a-fA-F]{40})$/;

function parseStartingRef(value: Json): StartingRef {
  if (isString(value)) {
    const [, forge, repoPath, commit] = SHORTHAND.exec(value) ?? [];
    const path = repoPath?.split("/") ?? [];
    const name = path.at(-1);
    if (
      forge === undefined ||
      commit === undefined ||
      name === undefined ||
      path.length < 2
    )
      throw new MeasureError(
        `startingRepoRefs entry ${JSON.stringify(value)} is not <host>:<owner>/<repo>@<sha>`,
      );
    const owner = path.slice(0, -1).join("/");
    return {
      codeForge: forge,
      owner,
      name,
      commit: commit.toLowerCase(),
      key: `${owner}/${name}`,
    };
  }
  if (
    isObject(value) &&
    isString(value["owner"]) &&
    isString(value["repo"]) &&
    isString(value["ref"])
  ) {
    const forge = isString(value["codeForge"]) ? value["codeForge"] : "";
    return {
      codeForge: forge,
      owner: value["owner"],
      name: value["repo"],
      commit: value["ref"].toLowerCase(),
      key: `${value["owner"]}/${value["repo"]}`,
    };
  }
  throw new MeasureError(
    `startingRepoRefs entry ${JSON.stringify(value)} is not valid`,
  );
}

/** The parts of a task that come from its `x-ofs`. */
type TaskXOfs = Pick<BenchTask, "checks" | "gateAnswers">;

function taskXOfs(data: JsonObject, file: string): TaskXOfs {
  const x = data["x-ofs"];
  if (x === undefined || x === null) return { checks: [], gateAnswers: {} };
  if (!isObject(x)) throw new MeasureError(`${file}: x-ofs must be a mapping`);
  const checks = objectList(x["checks"]).map((c, i): CheckSpec => {
    if (!isString(c["run"]) || c["run"].trim() === "")
      throw new MeasureError(`${file}: x-ofs.checks[${i}] needs a run command`);
    return {
      name:
        isString(c["name"]) && c["name"] !== "" ? c["name"] : `check-${i + 1}`,
      run: c["run"],
      timeoutSeconds:
        typeof c["timeoutSeconds"] === "number" && c["timeoutSeconds"] > 0
          ? c["timeoutSeconds"]
          : DEFAULT_CHECK_TIMEOUT_SECONDS,
    };
  });
  const gateAnswers: BenchTask["gateAnswers"] = {};
  if (isObject(x["gateAnswers"])) {
    for (const [gate, answer] of Object.entries(x["gateAnswers"])) {
      if (isString(answer)) gateAnswers[gate] = answer;
      else if (isObject(answer)) {
        const script: GateScript = {};
        if (isString(answer["choice"])) script.choice = answer["choice"];
        if (isString(answer["text"])) script.text = answer["text"];
        gateAnswers[gate] = script;
      }
    }
  }
  return { checks, gateAnswers };
}

function buildTask(
  slug: string,
  file: { file: string; data: JsonObject },
): BenchTask {
  const d = file.data;
  return {
    slug,
    title: isString(d["title"]) ? d["title"] : slug,
    prompt: isString(d["prompt"]) ? d["prompt"] : "",
    successCriteria: isString(d["successCriteria"]) ? d["successCriteria"] : "",
    tags: stringList(d["tags"]),
    refs: (Array.isArray(d["startingRepoRefs"])
      ? d["startingRepoRefs"]
      : []
    ).map(parseStartingRef),
    ...taskXOfs(d, file.file),
    file: file.file,
  };
}

/** A suite by slug or name. */
export function loadSuite(
  factory: EffectiveFactory,
  selector: string,
): BenchSuite {
  const suites = Object.values(factory.loaded.benchmarks);
  const loaded: LoadedBenchmarkSuite | undefined =
    suites.find((s) => s.slug === selector) ??
    suites.find((s) => s.suite.data["name"] === selector);
  if (!loaded) {
    const known = suites
      .map((s) => s.slug)
      .toSorted()
      .join(", ");
    throw new MeasureError(
      `no benchmark suite ${JSON.stringify(selector)}${known ? `; suites: ${known}` : "; the factory has no benchmarks"}`,
    );
  }
  const d = loaded.suite.data;
  let target: BenchTarget;
  if (isString(d["worker"])) target = { kind: "worker", worker: d["worker"] };
  else if (isString(d["stage"])) target = { kind: "stage", stage: d["stage"] };
  else target = { kind: "task" };

  const declared = objectList(d["configurations"]);
  const configurations: BenchConfiguration[] =
    declared.length === 0
      ? [{ name: "default", overrides: [], implicit: true }]
      : declared.map((c) => ({
          name: String(c["name"]),
          implicit: false,
          overrides: objectList(c["workers"]).map((w) => {
            const o: WorkerOverride = { worker: String(w["worker"]) };
            if (isString(w["model"])) o.model = w["model"];
            if (isObject(w["harness"])) o.harness = w["harness"];
            return o;
          }),
        }));
  const order = stringList(d["tasks"]);
  const tasks = order.flatMap((slug) => {
    const file = loaded.tasks[slug];
    return file ? [buildTask(slug, file)] : [];
  });
  const suite: BenchSuite = {
    slug: loaded.slug,
    name: isString(d["name"]) ? d["name"] : loaded.slug,
    target,
    configurations,
    tasks,
  };
  if (isString(d["description"])) suite.description = d["description"];
  const cs = isObject(d["correctnessScorer"]) ? d["correctnessScorer"] : {};
  const judgeModel = scorerModel(factory, cs["model"]);
  if (judgeModel !== undefined) suite.judgeModel = judgeModel;
  return suite;
}

/**
 * A copy of the factory with a configuration's worker overrides applied, by the rules of the
 * worker cascade: `model` selects that model on the default harness type and replaces the
 * harness; `harness` overrides the inherited harness field by field.
 */
export function applyConfiguration(
  factory: EffectiveFactory,
  configuration: BenchConfiguration,
  defaultHarnessType: string,
): EffectiveFactory {
  const workers = { ...factory.workers };
  for (const o of configuration.overrides) {
    const worker = workers[o.worker];
    if (!worker)
      throw new MeasureError(
        `configuration ${configuration.name}: no worker ${o.worker}`,
      );
    const override: JsonObject =
      o.model !== undefined ? { model: o.model } : { harness: o.harness ?? {} };
    workers[o.worker] = {
      ...worker,
      harness: workerHarness(worker.harness, override, { defaultHarnessType }),
    };
  }
  return { ...factory, workers };
}

/** The stage a worker-target trial runs: the task prompt (the request) as one stage-style turn. */
const WORKER_TARGET_STAGE = "benchmark";

/**
 * For a suite that targets a worker: the factory with a one-stage blueprint staffed by that worker,
 * so a trial is one stage turn with the usual result protocol and re-ask bound.
 */
export function workerTargetFactory(
  factory: EffectiveFactory,
  workerId: string,
): EffectiveFactory {
  if (!factory.workers[workerId])
    throw new MeasureError(
      `the suite targets worker ${workerId}, which the factory does not have`,
    );
  const stage: LeafStage = {
    kind: "leaf",
    name: WORKER_TARGET_STAGE,
    worker: workerId,
    prompt:
      "Do the work the task request above describes, in the current directory. When you are done, summarise what you changed and how you checked it.",
    outputs: "A short summary of the change and how it was checked.",
    gates: [],
    to: [{ to: "end", ext: {} }],
    ext: {},
  };
  return {
    ...factory,
    blueprint: {
      root: {
        name: "root",
        worker: workerId,
        start: [{ to: WORKER_TARGET_STAGE, ext: {} }],
        stages: { [WORKER_TARGET_STAGE]: stage },
      },
      // The one-stage blueprint a worker benchmark runs carries no `x-ofs` of its own.
      ext: {},
    },
  };
}

/** Checks that a stage target exists. */
export function assertStage(factory: EffectiveFactory, stage: string): void {
  if (!factory.blueprint || !BlueprintIndex.of(factory).hasStage(stage)) {
    throw new MeasureError(
      `the suite targets stage ${stage}, which the blueprint does not have`,
    );
  }
}

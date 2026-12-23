/**
 * What a factory's own files say about measuring it, for `GET /api/measure?factory=<id>`: how each
 * scorer scores (its sampling, what it scores, the model of its judge) and each benchmark suite
 * with its tasks and the commits they start from. Read as the map reads the factory, offline and
 * without writing; a factory whose files do not load has neither, which is not an error here: the
 * map says what is wrong with it. No path of this machine, no secret's name and no server of a
 * scorer goes into the answer.
 */
import { effectiveScorers } from "../../measure/scorers.js";
import { loadSuite } from "../../measure/suite.js";
import type { EffectiveFactory } from "../../model/types.js";
import type { RegisteredFactory } from "../../registry/config.js";
import type { BenchSuiteView, ScorerConfigView } from "./api-types.js";
import type { UiContext } from "./context.js";
import { effectiveFactory } from "./factory-map.js";

export interface MeasureFiles {
  /** By scorer slug. */
  scorers: Map<string, ScorerConfigView>;
  suites: BenchSuiteView[];
}

type Scorer = ReturnType<typeof effectiveScorers>[number];
type Suite = ReturnType<typeof loadSuite>;

function scorerConfig(scorer: Scorer): ScorerConfigView {
  const { target } = scorer;
  const names =
    target.kind === "workers"
      ? target.workers
      : target.kind === "stages"
        ? target.stages
        : [];
  const view: ScorerConfigView = {
    samplingRate: scorer.samplingRate,
    target: { kind: target.kind, names: [...names] },
    passingScore: scorer.passingScore,
    labels: scorer.labels.map((label) => ({ ...label })),
    rubricDigest: scorer.rubricDigest,
    minSamples: scorer.validation.minSamples,
    minAgreement: scorer.validation.minAgreement,
  };
  if (scorer.description !== undefined) view.description = scorer.description;
  if (scorer.model !== undefined) view.model = scorer.model;
  return view;
}

/** What a configuration overrides, in the words a run's report uses. */
function overridesText(
  overrides: Suite["configurations"][number]["overrides"],
) {
  if (overrides.length === 0) return "factory as declared";
  return overrides
    .map(({ worker, model, harness }) => {
      if (model !== undefined) return `${worker}: ${model}`;
      const type =
        typeof harness?.["type"] === "string"
          ? harness["type"]
          : "(inherited type)";
      const of = typeof harness?.["model"] === "string" ? harness["model"] : "";
      return `${worker}: ${`${type} ${of}`.trim()}`;
    })
    .join("; ");
}

/** One override apart; a harness or a model it does not name is left out. */
function partOf(
  override: Suite["configurations"][number]["overrides"][number],
) {
  const { worker, model, harness } = override;
  const part: { worker: string; harness?: string; model?: string } = { worker };
  const type = harness?.["type"];
  const of = model ?? harness?.["model"];
  if (typeof type === "string") part.harness = type;
  if (typeof of === "string") part.model = of;
  return part;
}

function targetText(target: Suite["target"]): string {
  if (target.kind === "worker") return `worker ${target.worker}`;
  if (target.kind === "stage") return `stage ${target.stage}`;
  return "the whole task (scopeMode: task)";
}

function suiteView(suite: Suite): BenchSuiteView {
  const view: BenchSuiteView = {
    slug: suite.slug,
    name: suite.name,
    target: targetText(suite.target),
    configurations: suite.configurations.map(({ name, overrides }) => ({
      name,
      overrides: overridesText(overrides),
      parts: overrides.map(partOf),
    })),
    tasks: suite.tasks.map(({ slug, title, checks, refs }) => ({
      slug,
      title,
      checks: checks.length,
      refs: refs.map(({ key, commit }) => ({ repository: key, commit })),
    })),
    command: `ofs bench ${suite.slug}`,
  };
  if (suite.description !== undefined) view.description = suite.description;
  if (suite.judgeModel !== undefined) view.judgeModel = suite.judgeModel;
  return view;
}

/** A file one part of which cannot be read is left out; the rest is still shown. */
function each<In, Out>(items: readonly In[], read: (item: In) => Out): Out[] {
  return items.flatMap((item) => {
    try {
      return [read(item)];
    } catch {
      return [];
    }
  });
}

function scorersOf(factory: EffectiveFactory): Map<string, ScorerConfigView> {
  try {
    return new Map(
      effectiveScorers(factory).map((s) => [s.slug, scorerConfig(s)]),
    );
  } catch {
    return new Map();
  }
}

/** Undefined when the factory's files cannot be loaded. */
export async function measureFiles(
  ctx: UiContext,
  entry: RegisteredFactory,
): Promise<MeasureFiles | undefined> {
  const factory = await effectiveFactory(ctx, entry);
  if (factory === undefined) return undefined;
  const slugs = Object.keys(factory.loaded.benchmarks).toSorted();
  return {
    scorers: scorersOf(factory),
    suites: each(slugs, (slug) => suiteView(loadSuite(factory, slug))),
  };
}

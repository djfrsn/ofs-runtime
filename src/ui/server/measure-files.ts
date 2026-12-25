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
import { z } from "zod";
import type {
  BenchSuitePartView,
  BenchSuiteView,
  ScorerConfigView,
} from "./api-types.js";
import { suiteStates } from "../../runtime/bench-task-read.js";
import { withoutFolders } from "./api/bench-runs.js";
import type { UiContext } from "./context.js";
import { effectiveFactory } from "./effective-factory.js";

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
  view.file = scorer.file;
  view.rubric = scorer.rubric;
  if (scorer.description !== undefined) view.description = scorer.description;
  if (scorer.model !== undefined) view.model = scorer.model;
  return view;
}

/** Of a harness's settings, the two this view names; one that is no text is left out. */
const HarnessWords = z.object({
  type: z.string().optional().catch(undefined),
  model: z.string().optional().catch(undefined),
});

type Override = Suite["configurations"][number]["overrides"][number];

/** What a configuration overrides, in the words a run's report uses. */
function overridesText(overrides: readonly Override[]) {
  if (overrides.length === 0) return "factory as declared";
  return overrides
    .map(({ worker, model, harness }) => {
      if (model !== undefined) return `${worker}: ${model}`;
      const words = HarnessWords.parse(harness ?? {});
      const type = words.type ?? "(inherited type)";
      return `${worker}: ${`${type} ${words.model ?? ""}`.trim()}`;
    })
    .join("; ");
}

/** One override apart; a harness or a model it does not name is left out. */
function partOf({ worker, model, harness }: Override): BenchSuitePartView {
  const words = HarnessWords.parse(harness ?? {});
  const part: BenchSuitePartView = { worker };
  const of = model ?? words.model;
  if (words.type !== undefined) part.harness = words.type;
  if (of !== undefined) part.model = of;
  return part;
}

function targetText(target: Suite["target"]): string {
  if (target.kind === "worker") return `worker ${target.worker}`;
  if (target.kind === "stage") return `stage ${target.stage}`;
  return "the whole task (scopeMode: task)";
}

type TaskView = BenchSuiteView["tasks"][number];

/** How each task of the suite stands on its checks, by slug, without a folder of this machine. */
function statesFor(
  ctx: UiContext,
  entry: RegisteredFactory,
  suite: Suite,
): Map<string, NonNullable<TaskView["state"]>> {
  const told = (text: string) => withoutFolders(ctx, entry, text);
  return new Map(
    suiteStates(entry, ctx.home.env, suite).map((state) => [
      state.task,
      {
        ...state,
        checks: state.checks.map((c) => ({ ...c, text: told(c.text) })),
        ...(state.gaps && {
          gaps: {
            ...state.gaps,
            examAsks: state.gaps.examAsks.map(told),
            requestAsks: state.gaps.requestAsks.map(told),
          },
        }),
        ...(state.decision && {
          decision: { ...state.decision, reason: told(state.decision.reason) },
        }),
      },
    ]),
  );
}

function suiteView(
  suite: Suite,
  states: ReturnType<typeof statesFor>,
): BenchSuiteView {
  const view: BenchSuiteView = {
    slug: suite.slug,
    name: suite.name,
    target: targetText(suite.target),
    configurations: suite.configurations.map(({ name, overrides }) => ({
      name,
      overrides: overridesText(overrides),
      parts: overrides.map(partOf),
    })),
    tasks: suite.tasks.map(({ slug, title, checks, refs, origin }) => {
      const task: TaskView = {
        slug,
        title,
        checks: checks.length,
        refs: refs.map(({ key, commit }) => ({ repository: key, commit })),
      };
      const state = states.get(slug);
      if (state !== undefined) task.state = state;
      if (origin?.author !== undefined) task.author = origin.author;
      return task;
    }),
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
    suites: each(slugs, (slug) => {
      const suite = loadSuite(factory, slug);
      return suiteView(suite, statesFor(ctx, entry, suite));
    }),
  };
}

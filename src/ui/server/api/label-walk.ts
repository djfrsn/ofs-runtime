/**
 * `GET /api/label-walk?factory=<id>&scorer=<slug>[&key=<task>/<target>]`: the label walk of one
 * scorer, as a read. It says which samples a person is still asked to label and gives one of them
 * with what the judge was shown, and never what the judge said of any sample: that is the answer of
 * the act to the last label of the walk (`src/app/server/act/label.ts`).
 */
import { scorerValidation } from "../../../measure/agreement.js";
import { buildEvidence } from "../../../measure/evidence.js";
import {
  labelSamples,
  latestJudge,
  readLabels,
  targetKey,
  walkState,
  type LabelSample,
} from "../../../measure/labels.js";
import {
  effectiveScorers,
  type EffectiveScorer,
} from "../../../measure/scorers.js";
import { agreementFacts } from "../../../measure/standing.js";
import type { Store } from "../../../exec/store.js";
import type { EffectiveFactory } from "../../../model/types.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import { titleOf, type UiContext } from "../context.js";
import { effectiveFactory } from "../effective-factory.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";
import type {
  LabelWalkResponse,
  WalkCheckView,
  WalkSampleView,
} from "./label-walk-types.js";

/** The text without the two folders of this machine it may name: the runtime's home and the factory's. */
const pathless = (text: string, ctx: UiContext, entry: RegisteredFactory) =>
  text.replaceAll(ctx.home.home, "$OFS_HOME").replaceAll(entry.path, ".");

/** The last result of each check of the task, in the order they first ran. */
function checksOf(store: Store, taskId: string): WalkCheckView[] {
  const last = new Map<string, WalkCheckView>();
  for (const event of store.eventsOf(taskId, ["check.ran"])) {
    const { name, command, passed } = event.payload;
    last.set(`${event.stage ?? ""}/${name}`, { name, command, passed });
  }
  return [...last.values()];
}

function sampleView(
  ctx: UiContext,
  entry: RegisteredFactory,
  factory: EffectiveFactory,
  store: Store,
  sample: LabelSample,
): WalkSampleView | undefined {
  const task = store.getTask(sample.taskId);
  if (task === undefined) return undefined;
  return {
    key: sample.key,
    target: targetKey(sample.target),
    title: titleOf(task.request),
    evidence: pathless(
      buildEvidence({ factory, store, task, target: sample.target }),
      ctx,
      entry,
    ),
    checks: checksOf(store, sample.taskId).map((check) => ({
      ...check,
      command: pathless(check.command, ctx, entry),
    })),
  };
}

function scorerView(scorer: EffectiveScorer): LabelWalkResponse["scorer"] {
  const view: LabelWalkResponse["scorer"] = {
    slug: scorer.slug,
    name: scorer.name,
    labels: scorer.labels.map(({ value, description }) =>
      description === undefined ? { value } : { value, description },
    ),
    minSamples: scorer.validation.minSamples,
    minAgreement: scorer.validation.minAgreement,
  };
  if (scorer.description !== undefined) view.description = scorer.description;
  return view;
}

/** The factory and the scorer the address names, or why there is nothing to label. */
async function askedScorer(ctx: UiContext, url: URL) {
  const id = url.searchParams.get("factory");
  const entry = ctx.home.registered().find((one) => one.id === id);
  if (entry === undefined) throw new HttpError(404, "no such factory");
  const factory = await effectiveFactory(ctx, entry);
  if (factory === undefined)
    throw new HttpError(
      409,
      "the factory's files could not be read, so its scorers are not known",
    );
  const slug = url.searchParams.get("scorer");
  let scorers: EffectiveScorer[];
  try {
    scorers = effectiveScorers(factory);
  } catch {
    throw new HttpError(409, "the factory's scorers could not be read");
  }
  const scorer = scorers.find((one) => one.slug === slug);
  if (scorer === undefined) throw new HttpError(404, "no such scorer");
  return { entry, factory, scorer };
}

async function labelWalk(ctx: UiContext, url: URL): Promise<LabelWalkResponse> {
  const { entry, factory, scorer } = await askedScorer(ctx, url);
  const store = ctx.home.tryStore(entry);
  const samples = store === undefined ? [] : labelSamples(store, scorer);
  const paths = store?.paths;
  const labels = paths === undefined ? {} : readLabels(paths, scorer).labels;
  const { walk, done, todo, later, over } = walkState(scorer, samples, {
    labels,
  });
  const response: LabelWalkResponse = {
    factory: { id: entry.id, name: entry.name },
    scorer: scorerView(scorer),
    samples: samples.length,
    labelled: done.length,
    of: walk.length,
    todo: todo.map(({ key }) => key),
    later: over ? later.map(({ key }) => key) : [],
  };
  const asked = url.searchParams.get("key");
  // Only a sample that waits for its label is given. One outside the walk is, when it is asked for
  // by name and the walk is over.
  const next =
    todo.find(({ key }) => key === asked) ??
    todo[0] ??
    (over ? later.find(({ key }) => key === asked) : undefined);
  if (next !== undefined && store !== undefined) {
    const view = sampleView(ctx, entry, factory, store, next);
    if (view !== undefined) response.sample = view;
  }
  // Before the walk is over neither the state nor the counts are said: one that moved with the last
  // label would say what the judge said of it.
  if (paths !== undefined && over) {
    const status = scorerValidation(paths, scorer, latestJudge(samples));
    response.validated = status.validated;
    if (!status.validated) response.reason = status.reason;
    if (status.record !== undefined)
      response.agreement = agreementFacts(status.record);
  }
  return response;
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/label-walk$/,
    handle: ({ ctx, url }) => labelWalk(ctx, url),
  },
];

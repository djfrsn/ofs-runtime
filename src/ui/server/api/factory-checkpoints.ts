/**
 * What a factory's file says of checkpoints: `GET /api/factory/<id>/checkpoints`. The places where
 * an answer can tell a task to stop (`x-ofs.checkpoints`), whether an approval that runs past a gate
 * answers it (`x-ofs.preApprovable`), and how many tasks stopped at each place, from the factory's
 * log. A factory whose files do not load has none here; the map says why.
 */
import { isMap, isScalar, isNode, parseDocument } from "yaml";
import { ConfigError } from "../../../exec/config.js";
import { BlueprintIndex } from "../../../exec/graph.js";
import { checkpointsOf, preApprovable } from "../../../exec/run-to-stop.js";
import type { Store } from "../../../exec/store.js";
import { readText } from "../../../load/fs.js";
import type { ExpandedBlueprint, Stage } from "../../../model/types.js";
import { fieldsOf, textOf } from "../../../numbers/payload.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import type { UiContext } from "../context.js";
import { effectiveFactory } from "../effective-factory.js";
import { readEventBody } from "../event-body.js";
import { mapRoot } from "../factory-map.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";
import type {
  BlueprintCheckpointsResponse,
  BlueprintCheckpointView,
  BlueprintGateRuleView,
} from "./checkpoint-types.js";
import {
  checkpointAt,
  checkpointsUnder,
  DIGEST_EVENTS,
  digestGiven,
} from "./task-checkpoints.js";

const FILE = "factory.yaml";

/**
 * How many tasks stopped at each checkpoint, by its name. The files the task ran under when it
 * stopped say which that was: a checkpoint the factory got later was not there to stop at.
 */
function stopsOf(store: Store): Map<string, number> {
  const tasks = new Map<string, Set<string>>();
  const digests = new Map<string, string>();
  const under = checkpointsUnder(store);
  const types = [...DIGEST_EVENTS, "gate.opened"];
  for (const row of store.rawEvents({ types })) {
    const event = readEventBody(row.body);
    if (event?.taskId === undefined) continue;
    const digest = digestGiven(event);
    if (digest !== undefined) digests.set(event.taskId, digest);
    if (event.type !== "gate.opened") continue;
    const said = textOf(fieldsOf(fieldsOf(event.payload)["reached"])["at"]);
    if (said === undefined) continue;
    const at = checkpointAt(
      said,
      event.stage,
      under(digests.get(event.taskId)),
    );
    if (at === undefined) continue;
    tasks.set(at, (tasks.get(at) ?? new Set()).add(event.taskId));
  }
  return new Map([...tasks].map(([at, of]) => [at, of.size]));
}

/** The one stage that follows; none where the way forks or a scope ends. */
function followerOf(stage: Stage): string | undefined {
  const [next, ...others] = new Set(stage.to.map(({ to }) => to));
  return others.length > 0 || next === "end" ? undefined : next;
}

function rulesOf(stages: readonly Stage[]): BlueprintGateRuleView[] {
  return stages.flatMap((stage) =>
    stage.gates.map((gate) => {
      const view: BlueprintGateRuleView = {
        gate: gate.name,
        stage: stage.name,
      };
      const answer = preApprovable(stage, gate);
      if (answer !== undefined) view.answer = answer;
      return view;
    }),
  );
}

/** The lines of `text` that hold `blueprint.x-ofs.checkpoints`, moved to the start of the line. */
export function checkpointLines(text: string): string | undefined {
  const ext = parseDocument(text).getIn(["blueprint", "x-ofs"], true);
  if (!isMap(ext)) return undefined;
  const pair = ext.items.find(
    ({ key }) => isScalar(key) && key.value === "checkpoints",
  );
  const from = isNode(pair?.key) ? pair.key.range?.[0] : undefined;
  const to = isNode(pair?.value) ? pair.value.range?.[1] : undefined;
  if (from === undefined || to === undefined) return undefined;
  const indent = from - (text.lastIndexOf("\n", from - 1) + 1);
  return text
    .slice(from, to)
    .split("\n")
    .map((line, at) =>
      at > 0 && line.slice(0, indent).trim() === "" ? line.slice(indent) : line,
    )
    .join("\n")
    .trimEnd();
}

async function sourceOf(
  ctx: UiContext,
  entry: RegisteredFactory,
): Promise<Pick<BlueprintCheckpointsResponse, "source">> {
  const root = await mapRoot(entry, ctx.home.env);
  const text = "problem" in root ? undefined : readText(root.root, FILE, []);
  const lines = text === undefined ? undefined : checkpointLines(text);
  return lines === undefined ? {} : { source: { file: FILE, text: lines } };
}

function declaredIn(
  blueprint: ExpandedBlueprint,
  store: Store | undefined,
): Omit<BlueprintCheckpointsResponse, "source"> {
  const graph = new BlueprintIndex(blueprint);
  const declared = checkpointsOf({ blueprint });
  const stops =
    declared.length === 0 || store === undefined ? undefined : stopsOf(store);
  return {
    checkpoints: declared
      .filter(({ stage }) => graph.hasStage(stage))
      .map(({ name, stage }) => {
        const after = graph.stage(stage);
        const view: BlueprintCheckpointView = {
          name,
          after: stage,
          tasks: stops?.get(name) ?? 0,
        };
        const gate = after.gates.at(-1)?.name;
        if (gate !== undefined) view.gate = gate;
        const before = followerOf(after);
        if (before !== undefined) view.before = before;
        return view;
      }),
    gates: rulesOf(graph.allStages()),
  };
}

async function factoryCheckpoints(
  ctx: UiContext,
  id: string,
): Promise<BlueprintCheckpointsResponse> {
  const entry = ctx.home.registered().find((one) => one.id === id);
  if (entry === undefined) throw new HttpError(404, "no such factory");
  const blueprint = (await effectiveFactory(ctx, entry))?.blueprint;
  if (blueprint === undefined) return { checkpoints: [], gates: [] };
  try {
    const said = declaredIn(blueprint, ctx.home.tryStore(entry));
    return said.checkpoints.length === 0
      ? said
      : { ...said, ...(await sourceOf(ctx, entry)) };
  } catch (error) {
    if (error instanceof ConfigError) return { checkpoints: [], gates: [] };
    throw error;
  }
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/checkpoints$/,
    handle: ({ ctx, params }) => factoryCheckpoints(ctx, params["id"] ?? ""),
  },
];

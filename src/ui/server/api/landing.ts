/**
 *   GET /api/factory/<id>/landing   how the factory's file says its changes land: the way, the
 *                                   checks beside the review, what happens when the target branch
 *                                   is red, and the tag that names a task, each with its line
 *
 * Only the tag is a setting of the runtime. The rest are conventions of the landing scripts
 * (docs/delivery.md, "Landing"): variables a command stage gives its script, and which stage an edge
 * goes to. They are read here and nowhere else, from the factory's own `factory.yaml` as it is
 * written; what it does not say is left out of the answer and never guessed. It runs nothing.
 */
import { isMap, isNode, isScalar, LineCounter, parseDocument } from "yaml";
import {
  type RawStageVisit,
  walkRawStages,
} from "../../../load/blueprint-walk.js";
import { readText, walkPath } from "../../../load/fs.js";
import {
  indexedObjects,
  isObject,
  isString,
  objectList,
} from "../../../load/json.js";
import { type FactoryTree, readFactoryTree } from "../../../load/loader.js";
import { DEFAULT_TASK_TAG, isTaskTag } from "../../../deliver/tracker.js";
import type { JsonObject } from "../../../model/types.js";
import type { UiContext } from "../context.js";
import { mapRoot } from "../factory-map.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";
import type { LandingResponse, LandsBy, RedDoes } from "./landing-types.js";

const FILE = "factory.yaml";
const WAYS: readonly LandsBy[] = ["direct", "queue", "merge", "person"];
/** The script that reads the early checks, in the command of its stage. */
const EARLY = /\bearly\.mjs\b/;
/** The stage whose output an environment variable takes: the one that opened the draft. */
const OPENED_BY = /^\{\{\s*outputs\.([^.\s}]+)\.pullRequest\s*\}\}$/;
/** The script a command runs with node. */
const SCRIPT = /\bnode\s+(\S+\.mjs)\b/;
/** A strategy that only ever prints one word, as the ones that ship do. */
const ONE_WORD =
  /^process\.stdout\.write\(\s*(["'`])(ask|revert|fix)(?:\\n)?\1\s*\);?$/;
/** A name of a branch, and not a template or a text. */
const BRANCH = /^[\w][\w./-]{0,199}$/;
const MOST_NAME = 200;

type Path = readonly (string | number)[];

interface Stage {
  readonly name: string;
  readonly at: Path;
  readonly stage: JsonObject;
  readonly env: JsonObject;
  readonly command: string;
}

const objectAt = (value: unknown, key: string): JsonObject => {
  const found = isObject(value) ? value[key] : undefined;
  return isObject(found) ? found : {};
};

function stageOf({ name, path, stage }: RawStageVisit): Stage {
  const run = objectAt(stage["x-ofs"], "run");
  const command = run["command"];
  return {
    name,
    at: ["blueprint", ...[...path, name].flatMap((one) => ["stages", one])],
    stage,
    env: objectAt(run, "env"),
    command: isString(command) ? command : "",
  };
}

const envAt = ({ at }: Stage, name: string): Path => [
  ...at,
  "x-ofs",
  "run",
  "env",
  name,
];

/** The stages a stage goes to, each with where that is written. */
function edgesOf({ stage, at }: Stage): [to: string, at: Path][] {
  const { to } = stage;
  if (isString(to)) return [[to, [...at, "to"]]];
  if (!Array.isArray(to)) return [];
  return [
    ...to.flatMap((one, i): [string, Path][] =>
      isString(one) ? [[one, [...at, "to", i]]] : [],
    ),
    ...indexedObjects(to).flatMap(([edge, i]): [string, Path][] =>
      isString(edge["stage"])
        ? [[edge["stage"], [...at, "to", i, "stage"]]]
        : [],
    ),
  ];
}

/** The lines of a YAML text: where the key at a path stands, or the entry of a list. */
function linesOf(text: string): (at: Path) => { line?: number } {
  const counter = new LineCounter();
  const doc = parseDocument(text, { lineCounter: counter });
  return (at) => {
    const parent = doc.getIn(at.slice(0, -1), true);
    const node = isMap(parent)
      ? parent.items
          .map((pair) => pair.key)
          .find((key) => isScalar(key) && key.value === at.at(-1))
      : doc.getIn(at, true);
    const start = isNode(node) ? node.range?.[0] : undefined;
    return start === undefined ? {} : { line: counter.linePos(start).line };
  };
}

type LineAt = ReturnType<typeof linesOf>;

/**
 * The stage that lands: it has `LAND_BY`, an edge goes to it, and it is no stage that mends a red
 * branch (`MEND_*`). A stage only a visit limit leads to waits for a merge and is not the way.
 */
function landingStage(stages: readonly Stage[]): Stage | undefined {
  const entered = new Set(stages.flatMap(edgesOf).map(([to]) => to));
  return stages.find(
    ({ name, env }) =>
      env["LAND_BY"] !== undefined &&
      entered.has(name) &&
      !Object.keys(env).some((key) => key.startsWith("MEND_")),
  );
}

function landsOf(
  stage: Stage | undefined,
  lineAt: LineAt,
): Pick<LandingResponse, "lands"> {
  if (stage === undefined) return {};
  const by = WAYS.find((way) => way === stage.env["LAND_BY"]);
  return {
    lands: {
      ...lineAt(envAt(stage, "LAND_BY")),
      ...(by !== undefined && { by }),
    },
  };
}

/** The early checks are on when an edge goes to the stage that opens the draft they run on. */
function earlyOf(
  stages: readonly Stage[],
  lineAt: LineAt,
): Pick<LandingResponse, "early"> {
  const reads = stages.find(({ command }) => EARLY.test(command));
  const from = reads?.env["PULL_REQUEST"];
  const name = isString(from) ? OPENED_BY.exec(from)?.[1] : undefined;
  const opens = stages.find((stage) => stage.name === name);
  if (opens === undefined) return {};
  const edge = stages.flatMap(edgesOf).find(([to]) => to === opens.name);
  return {
    early: {
      ...lineAt(edge?.[1] ?? opens.at),
      wait: edge !== undefined,
    },
  };
}

/** What a strategy's script does, from its text: its one word, else it decides by itself. */
export function strategyDoes(text: string): RedDoes {
  const code = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("//"))
    .join("\n");
  switch (ONE_WORD.exec(code)?.[2]) {
    case "ask":
      return "ask";
    case "revert":
      return "revert";
    case "fix":
      return "fix";
    default:
      return "custom";
  }
}

type Strategy = Pick<NonNullable<LandingResponse["red"]>, "script" | "does">;

/**
 * The strategy's script, which stands beside the script that asks it. The command names that one
 * from the root of a repository, the factory's folder may be below it: the longest end of its path
 * that is a file of the factory's folder is it. No symlink is followed.
 */
function strategyIn(root: string, { command }: Stage, named: string): Strategy {
  const segments = named.split(/[/\\]/);
  const unread: Strategy = {
    script: (segments.at(-1) ?? "").slice(0, MOST_NAME),
  };
  const outside = /^([/\\]|[A-Za-z]:)/.test(named) || segments.includes("..");
  const parts = SCRIPT.exec(command)?.[1]?.split("/") ?? [];
  if (outside || parts.includes("..")) return unread;
  const asks = parts
    .map((_, i) => parts.slice(i))
    .find((end) => walkPath(root, end.join("/")).kind === "file");
  if (asks === undefined) return unread;
  const script = [
    ...asks.slice(0, -1),
    ...segments.filter((part) => part !== "."),
  ].join("/");
  const text = readText(root, script, []);
  return text === undefined ? unread : { script, does: strategyDoes(text) };
}

function redOf(
  tree: FactoryTree,
  stages: readonly Stage[],
  lineAt: LineAt,
): Pick<LandingResponse, "red"> {
  const stage = stages.find(({ env }) => isString(env["MEND_STRATEGY"]));
  const named = stage?.env["MEND_STRATEGY"];
  if (stage === undefined || !isString(named)) return {};
  const watches = Object.entries(tree.automations)
    .filter(([, { data }]) => data["stage"] === stage.name)
    .map(([automation, { data }]) => ({
      automation,
      on: data["enabled"] !== false,
    }));
  const watch = watches.find(({ on }) => on) ?? watches[0];
  return {
    red: {
      ...lineAt(envAt(stage, "MEND_STRATEGY")),
      ...strategyIn(tree.root, stage, named),
      ...(watch !== undefined && { watch }),
    },
  };
}

function tagOf(data: JsonObject, lineAt: LineAt): Pick<LandingResponse, "tag"> {
  const tag = objectAt(data, "x-ofs")["taskTag"];
  if (tag === undefined) return {};
  return {
    tag: {
      ...lineAt(["x-ofs", "taskTag"]),
      ...(isString(tag) && isTaskTag(tag) && { tag }),
    },
  };
}

type Said = Omit<LandingResponse, "now" | "factory">;

const nothing = (problem?: string): Said => ({
  repositories: [],
  defaultTag: DEFAULT_TASK_TAG,
  ...(problem !== undefined && { problem }),
});

/** What the factory in the folder at `root` says of its landing. */
export function landingOf(root: string): Said {
  const { tree } = readFactoryTree(root);
  const text = readText(tree.root, FILE, []);
  const data = tree.factory?.data;
  if (data === undefined || text === undefined)
    return nothing(`${FILE} cannot be read`);
  const stages: Stage[] = [];
  walkRawStages(data["blueprint"], "", (visit) => stages.push(stageOf(visit)));
  const lineAt = linesOf(text);
  const lands = landingStage(stages);
  const base = lands?.env["LAND_BASE"] ?? baseOf(stages);
  return {
    ...nothing(),
    repositories: objectList(data["repositories"])
      .map(({ name }) => name)
      .filter(isString)
      .map((name) => name.slice(0, MOST_NAME)),
    ...(isString(base) && BRANCH.test(base) && { base }),
    ...landsOf(lands, lineAt),
    ...earlyOf(stages, lineAt),
    ...redOf(tree, stages, lineAt),
    ...tagOf(data, lineAt),
  };
}

/** The branch the stages agree on, for a landing stage that does not name its own. */
function baseOf(stages: readonly Stage[]) {
  const named = new Set(
    stages.map(({ env }) => env["LAND_BASE"]).filter(isString),
  );
  return named.size === 1 ? [...named][0] : undefined;
}

async function landing(ctx: UiContext, id: string): Promise<LandingResponse> {
  const entry = ctx.home.registered().find((e) => e.id === id);
  if (!entry) throw new HttpError(404, "no such factory");
  const source = await mapRoot(entry, ctx.home.env);
  return {
    now: ctx.nowIso(),
    factory: { id: entry.id, name: entry.name },
    ...("problem" in source
      ? nothing("the factory's files cannot be read")
      : landingOf(source.root)),
  };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/landing$/,
    handle: ({ ctx, params }) => landing(ctx, params["id"] ?? ""),
  },
];

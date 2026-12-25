/**
 *   GET /api/factory/<id>/source   where the factory is read from, at which commit, and the limits
 *                                  its file sets on an agent's turn
 *
 * A viewer's read: a branch is read as it was last fetched, nothing is copied out of git, and a
 * problem is said without the folder it is about. The limits are what `factory.yaml` itself says
 * (`x-ofs.defaults.turn`, and `x-ofs.turn` of a stage); a component it extends is not resolved.
 */
import { parse } from "yaml";
import { walkRawStages } from "../../../load/blueprint-walk.js";
import { readText } from "../../../load/fs.js";
import { isObject } from "../../../load/json.js";
import {
  DEFAULT_TURN_SETTINGS,
  type JsonObject,
  MIN_TURN_SECONDS,
} from "../../../model/types.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import type { UiContext } from "../context.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";
import type {
  FactorySourceResponse,
  TurnLimitsView,
} from "./factory-source-types.js";

const FILE = "factory.yaml";

const objectAt = (value: unknown, key: string): JsonObject => {
  const found = isObject(value) ? value[key] : undefined;
  return isObject(found) ? found : {};
};

/** A limit as it is written; one the runtime would refuse is left to `ofs validate`. */
function seconds(turn: JsonObject, key: string): number | undefined {
  const value = Number(turn[key]);
  return Number.isInteger(value) && value >= MIN_TURN_SECONDS
    ? value
    : undefined;
}

/** What `turn` sets, over what applies without it: each limit falls back on its own. */
function limitsOver(turn: JsonObject, before: TurnLimitsView): TurnLimitsView {
  const max = seconds(turn, "maxSeconds") ?? before.maxSeconds;
  return {
    stallSeconds: seconds(turn, "stallSeconds") ?? before.stallSeconds,
    ...(max !== undefined && { maxSeconds: max }),
  };
}

const sets = (turn: JsonObject) =>
  seconds(turn, "stallSeconds") !== undefined ||
  seconds(turn, "maxSeconds") !== undefined;

/** The limits on a turn in the text of a `factory.yaml`; undefined when it is no factory's. */
export function turnIn(text: string): FactorySourceResponse["turn"] {
  let factory: unknown;
  try {
    factory = parse(text);
  } catch {
    return undefined;
  }
  if (!isObject(factory)) return undefined;
  const defaults = objectAt(objectAt(factory["x-ofs"], "defaults"), "turn");
  const base = limitsOver(defaults, DEFAULT_TURN_SETTINGS);
  const stages: (TurnLimitsView & { stage: string })[] = [];
  walkRawStages(factory["blueprint"], "", ({ name, stage }) => {
    const turn = objectAt(stage["x-ofs"], "turn");
    if (sets(turn)) stages.push({ stage: name, ...limitsOver(turn, base) });
  });
  return {
    ...base,
    stallSet: seconds(defaults, "stallSeconds") !== undefined,
    stages,
  };
}

type Read = Omit<FactorySourceResponse, "now" | "factory">;

async function checkoutOf(path: string): Promise<Read> {
  const { worktreeRecord } = await import(
    "../../../registry/worktree-state.js"
  );
  const { commit, checkedOut, dirty } = await worktreeRecord(path);
  const text = readText(path, FILE, []);
  const turn = text === undefined ? undefined : turnIn(text);
  return {
    source: "checkout",
    ...(checkedOut !== undefined && { branch: checkedOut }),
    ...(commit !== undefined && { commit }),
    ...(dirty !== undefined && { uncommitted: dirty }),
    ...(turn === undefined
      ? { problem: `${FILE} cannot be read in the checkout` }
      : { turn }),
  };
}

async function branchOf(
  entry: RegisteredFactory,
  branch: string,
): Promise<Read> {
  const { branchFactoryYaml } = await import(
    "../../../registry/factory-source.js"
  );
  const read = await branchFactoryYaml({ ...entry, source: { branch } });
  const turn = "problem" in read ? undefined : turnIn(read.text);
  return {
    source: "branch",
    branch,
    ...("at" in read && { commit: read.at.commit }),
    ...(turn === undefined
      ? { problem: `${FILE} cannot be read on the branch ${branch}` }
      : { turn }),
  };
}

async function source(
  ctx: UiContext,
  id: string,
): Promise<FactorySourceResponse> {
  const entry = ctx.home.registered().find((e) => e.id === id);
  if (!entry) throw new HttpError(404, "no such factory");
  const read = await (entry.source === undefined
    ? checkoutOf(entry.path)
    : branchOf(entry, entry.source.branch));
  return {
    now: ctx.nowIso(),
    factory: { id: entry.id, name: entry.name },
    ...read,
  };
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/factory\/(?<id>[^/]+)\/source$/,
    handle: ({ ctx, params }) => source(ctx, params["id"] ?? ""),
  },
];

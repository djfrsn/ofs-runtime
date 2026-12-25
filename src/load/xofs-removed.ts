/**
 * Settings of `x-ofs` that were removed (docs/removed.md). The schema still accepts each for one
 * version, the runtime does not read it, and `ofs validate` says so. On the expanded graph, so
 * that a stage a shared blueprint supplies is reported too.
 */
import { MAX_TARGET_ROUNDS } from "../exec/target-round.js";
import type {
  Diagnostic,
  EffectiveFactory,
  Json,
  Scope,
} from "../model/types.js";
import { DEFAULT_MAX_DIFF_BYTES } from "../review/settings.js";
import { diag } from "./codes.js";
import { isObject, pointer } from "./json.js";

const KEY = "x-ofs";

/** What holds in the place of each removed key. */
type Removed = Readonly<Record<string, string>>;

/** Keys of a stage's `x-ofs`. */
const OF_STAGE = {
  maxTargetRounds: `a stage may start ${MAX_TARGET_ROUNDS} rounds that only its moved target caused`,
} satisfies Removed;

/** Keys of a stage's `x-ofs.review`. */
const OF_REVIEW = {
  maxDiffBytes: `a review prompt holds up to ${DEFAULT_MAX_DIFF_BYTES} bytes of diff`,
} satisfies Removed;

/** Keys of a gate's `x-ofs.autonomy`. */
const OF_AUTONOMY = {
  mode: "a policy records what it would have done, and the gate opens all the same",
} satisfies Removed;

/** A mapping of the factory that may still have a removed key, and where it is. */
interface Place {
  value: Json | undefined;
  removed: Removed;
  /** The mapping in words: `x-ofs.review of stage "review"`. */
  named: string;
  at: string;
}

function placesIn(scope: Scope, at: string): Place[] {
  return Object.values(scope.stages).flatMap((stage) => {
    const stageAt = pointer(at, "stages", stage.name);
    const x = stage.ext[KEY];
    const of = `of stage ${JSON.stringify(stage.name)}`;
    const own: Place[] = [
      {
        value: x,
        removed: OF_STAGE,
        named: `x-ofs ${of}`,
        at: pointer(stageAt, KEY),
      },
      {
        value: isObject(x) ? x["review"] : undefined,
        removed: OF_REVIEW,
        named: `x-ofs.review ${of}`,
        at: pointer(stageAt, KEY, "review"),
      },
      ...stage.gates.map((gate) => {
        const gx = gate.ext[KEY];
        return {
          value: isObject(gx) ? gx["autonomy"] : undefined,
          removed: OF_AUTONOMY,
          named: `x-ofs.autonomy of gate ${JSON.stringify(gate.name)}`,
          at: pointer(stageAt, "gates", gate.name, KEY, "autonomy"),
        };
      }),
    ];
    return stage.kind === "scope"
      ? [...own, ...placesIn(stage.scope, stageAt)]
      : own;
  });
}

export function checkRemovedSettings(
  effective: EffectiveFactory,
  file = "factory.yaml",
): Diagnostic[] {
  const root = effective.blueprint?.root;
  if (root === undefined) return [];
  return placesIn(root, "/blueprint").flatMap(({ value, removed, named, at }) =>
    Object.entries(isObject(value) ? value : {}).flatMap(([key]) => {
      const now = Object.hasOwn(removed, key) ? removed[key] : undefined;
      return now === undefined
        ? []
        : [
            diag(
              "x-ofs/removed-setting",
              `${key} in ${named} does nothing now: ${now}; remove it`,
              { file, pointer: pointer(at, key) },
            ),
          ];
    }),
  );
}

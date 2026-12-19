/**
 * Checks of `x-ofs.turn` (a stage) and `x-ofs.defaults.turn` (the factory): the limits on one
 * agent turn, in whole seconds (docs/harness.md). Each mistake has its own diagnostic code.
 *
 * The keys and each value are checked where they are written. The two limits **in effect**
 * against each other needs both documents — either may be inherited from the factory default —
 * so that check runs on the expanded graph instead.
 */
import {
  DEFAULT_STALL_SECONDS,
  MIN_TURN_SECONDS,
  type Diagnostic,
  type EffectiveFactory,
  type Json,
  type JsonObject,
  type Scope,
  type Stage,
} from "../model/types.js";
import { diag } from "./codes.js";
import { isObject, pointer } from "./json.js";

const TURN_KEYS = ["stallSeconds", "maxSeconds"];

/** The limit when it is usable; a value already reported by the checks below is not read again. */
function limit(value: Json | undefined): number | undefined {
  if (!Number.isInteger(value)) return undefined;
  const seconds = Number(value);
  return seconds < MIN_TURN_SECONDS ? undefined : seconds;
}

function checkLimit(
  value: Json | undefined,
  file: string,
  at: string,
  tooShort: "x-ofs/turn-stall-too-short" | "x-ofs/turn-max-too-short",
): Diagnostic[] {
  // A key that is written holds a number; an empty value (`stallSeconds:` alone) is a mistake,
  // not a way to say "unset". Only leaving the key out does that.
  if (value === undefined) return [];
  if (!Number.isInteger(value)) {
    return [
      diag("x-ofs/invalid-turn-seconds", "must be a whole number of seconds", {
        file,
        pointer: at,
      }),
    ];
  }
  if (Number(value) < MIN_TURN_SECONDS) {
    return [
      diag(
        tooShort,
        `must be at least ${MIN_TURN_SECONDS} seconds; a shorter limit cuts a working agent`,
        { file, pointer: at },
      ),
    ];
  }
  return [];
}

/** One `turn` mapping where it is written: its keys and each limit on its own. */
export function checkTurn(
  value: Json | undefined,
  file: string,
  at: string,
): Diagnostic[] {
  if (!isObject(value)) return [];
  const out: Diagnostic[] = [];
  for (const key of Object.keys(value)) {
    if (!TURN_KEYS.includes(key)) {
      out.push(
        diag(
          "x-ofs/unknown-turn-key",
          `unknown key ${JSON.stringify(key)} under turn; it takes ${TURN_KEYS.join(" and ")}`,
          { file, pointer: pointer(at, key) },
        ),
      );
    }
  }
  out.push(
    ...checkLimit(
      value["stallSeconds"],
      file,
      pointer(at, "stallSeconds"),
      "x-ofs/turn-stall-too-short",
    ),
    ...checkLimit(
      value["maxSeconds"],
      file,
      pointer(at, "maxSeconds"),
      "x-ofs/turn-max-too-short",
    ),
  );
  return out;
}

function turnOf(ext: JsonObject): JsonObject {
  const x = ext["x-ofs"];
  if (!isObject(x)) return {};
  const turn = x["turn"];
  return isObject(turn) ? turn : {};
}

/** One limit as it applies here: the value, and where it comes from when it is not written here. */
interface InEffect {
  seconds: number;
  /** Empty when the value is written in this `turn`; else a note naming where it comes from. */
  from: string;
}

/** The stall limit written here, else the one inherited. An unusable value is already reported. */
function stallInEffect(
  written: Json | undefined,
  fallback: InEffect,
): InEffect {
  const own = limit(written);
  return own === undefined ? fallback : { seconds: own, from: "" };
}

/** The same for `maxSeconds`, which may apply nowhere: there is no built-in maximum. */
function maxInEffect(
  written: Json | undefined,
  fallback: InEffect | undefined,
): InEffect | undefined {
  const own = limit(written);
  return own === undefined ? fallback : { seconds: own, from: "" };
}

/** The same limit as a stage inherits it: the factory's own value, or the built-in default. */
function inherited(value: InEffect): InEffect {
  return {
    seconds: value.seconds,
    from: value.from === "" ? " (the factory default)" : value.from,
  };
}

/**
 * The `maxSeconds` in effect must not be below the `stallSeconds` in effect, or the hard limit
 * would cut every turn before the stall limit could. Either value may be inherited, so the
 * diagnostic points at the one written here and the message names where the other comes from.
 */
function checkPair(
  stall: InEffect,
  max: InEffect | undefined,
  file: string,
  at: string,
): Diagnostic[] {
  if (max === undefined || max.seconds >= stall.seconds) return [];
  // Neither is written here: the pair is the factory's own and is reported on the factory.
  if (max.from !== "" && stall.from !== "") return [];
  return [
    diag(
      "x-ofs/turn-max-below-stall",
      `maxSeconds ${max.seconds}${max.from} is below the stall limit in effect, ${stall.seconds} s${stall.from}, so maxSeconds would always cut the turn first`,
      {
        file,
        pointer: pointer(at, max.from === "" ? "maxSeconds" : "stallSeconds"),
      },
    ),
  ];
}

function collect(
  scope: Scope,
  at: string,
  out: Array<{ stage: Stage; pointer: string }>,
): void {
  for (const stage of Object.values(scope.stages)) {
    const stageAt = pointer(at, "stages", stage.name);
    out.push({ stage, pointer: stageAt });
    if (stage.kind === "scope") collect(stage.scope, stageAt, out);
  }
}

/**
 * The cross-document rule, on the expanded graph: the two limits in effect for every stage —
 * each its own value, else the factory's default, else the built-in one — against each other,
 * and the factory's own pair. A stage that raises only its stall limit above an inherited
 * `maxSeconds` is caught here, as the executor's reader would refuse it when the stage runs.
 */
export function checkTurnSettings(
  effective: EffectiveFactory,
  file = "factory.yaml",
): Diagnostic[] {
  const x = effective.ext["x-ofs"];
  const defaults = isObject(x) && isObject(x["defaults"]) ? x["defaults"] : {};
  const factoryTurn = isObject(defaults["turn"]) ? defaults["turn"] : {};
  const factoryStall = stallInEffect(factoryTurn["stallSeconds"], {
    seconds: DEFAULT_STALL_SECONDS,
    from: " (the built-in default)",
  });
  const factoryMax = maxInEffect(factoryTurn["maxSeconds"], undefined);
  const out = checkPair(factoryStall, factoryMax, file, "/x-ofs/defaults/turn");
  if (!effective.blueprint) return out;
  const stages: Array<{ stage: Stage; pointer: string }> = [];
  collect(effective.blueprint.root, "/blueprint", stages);
  const stallFallback = inherited(factoryStall);
  const maxFallback =
    factoryMax === undefined ? undefined : inherited(factoryMax);
  for (const { stage, pointer: at } of stages) {
    const turn = turnOf(stage.ext);
    out.push(
      ...checkPair(
        stallInEffect(turn["stallSeconds"], stallFallback),
        maxInEffect(turn["maxSeconds"], maxFallback),
        file,
        pointer(at, "x-ofs", "turn"),
      ),
    );
  }
  return out;
}

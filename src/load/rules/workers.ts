/** §5.2 worker rules that need other files, and runner references everywhere. */
import type { Diagnostic, Json, JsonObject } from "../../model/types.js";
import { diag } from "../codes.js";
import { isObject, isString, pointer } from "../json.js";
import type { RuleContext } from "./context.js";

/** "If `runner` is specified, `runners/<runner>.yaml` MUST exist." Applied to every runner reference. */
export function checkRunnerRef(
  value: Json | undefined,
  file: string,
  at: string,
  ctx: RuleContext,
): Diagnostic[] {
  if (!isString(value) || ctx.tree.present.runners.has(value)) return [];
  return [
    diag(
      "runner/not-found",
      `runner ${JSON.stringify(value)} has no runners/${value}.yaml`,
      { file, pointer: at },
    ),
  ];
}

export function checkSpawnableBy(
  worker: JsonObject,
  file: string,
  ctx: RuleContext,
): Diagnostic[] {
  const list = worker["spawnableBy"];
  if (!Array.isArray(list)) return [];
  if (ctx.hasBlueprint) {
    return [
      diag(
        "workers/spawnable-by-with-blueprint",
        "spawnableBy must not be declared when factory.yaml defines a blueprint; the blueprint graph decides who spawns whom",
        { file, pointer: "/spawnableBy" },
      ),
    ];
  }
  const out: Diagnostic[] = [];
  list.forEach((name, i) => {
    if (isString(name) && !ctx.tree.present.workers.has(name)) {
      out.push(
        diag(
          "workers/unknown-spawner",
          `no worker directory workers/${name}/`,
          { file, pointer: pointer("/spawnableBy", i) },
        ),
      );
    }
  });
  return out;
}

/** Runner references of factory.yaml (`workerDefaults.runner`, `scorerDefaults.runner`). */
export function checkFactoryRunners(
  factory: JsonObject,
  file: string,
  ctx: RuleContext,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const key of ["workerDefaults", "scorerDefaults"]) {
    const section = factory[key];
    if (isObject(section))
      out.push(
        ...checkRunnerRef(section["runner"], file, `/${key}/runner`, ctx),
      );
  }
  return out;
}

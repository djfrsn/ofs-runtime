/** §5.4 automation rules that JSON Schema cannot express (stage existence is post-expansion). */
import type { Diagnostic, JsonObject } from "../../model/types.js";
import { diag } from "../codes.js";
import { indexedObjects, isObject, isString, pointer } from "../json.js";
import type { RuleContext } from "./context.js";

export function checkAutomation(
  automation: JsonObject,
  file: string,
  ctx: RuleContext,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  if (
    isString(automation["worker"]) &&
    !ctx.tree.present.workers.has(automation["worker"])
  ) {
    out.push(
      diag(
        "automations/unknown-worker",
        `no worker directory workers/${automation["worker"]}/`,
        { file, pointer: "/worker" },
      ),
    );
  }
  if (isString(automation["stage"]) && !ctx.hasBlueprint) {
    out.push(
      diag(
        "automations/stage-without-blueprint",
        "targeting a stage requires a blueprint in factory.yaml",
        { file, pointer: "/stage" },
      ),
    );
  }
  // "At most one inline schedule per automation may omit schedule.name." Null or blank counts as omitted.
  let unnamed: number | undefined;
  const names = new Map<string, number>();
  for (const [trigger, i] of indexedObjects(automation["triggers"])) {
    const schedule = trigger["schedule"];
    if (!isObject(schedule)) continue;
    const at = pointer("/triggers", i, "schedule");
    const name =
      isString(schedule["name"]) && schedule["name"].trim() !== ""
        ? schedule["name"]
        : undefined;
    if (name === undefined) {
      if (unnamed !== undefined) {
        out.push(
          diag(
            "automations/multiple-unnamed-schedules",
            `only one inline schedule may omit name; /triggers/${unnamed}/schedule omits it too`,
            { file, pointer: at },
          ),
        );
      } else {
        unnamed = i;
      }
    } else if (names.has(name)) {
      out.push(
        diag(
          "automations/duplicate-schedule-name",
          `schedule name ${JSON.stringify(name)} is already used by /triggers/${names.get(name)}/schedule`,
          { file, pointer: pointer(at, "name") },
        ),
      );
    } else {
      names.set(name, i);
    }
  }
  return out;
}

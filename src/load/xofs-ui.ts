/**
 * Checks of `x-ofs.ui`, the icon and the tint of a stage or a gate in the control room's Blueprint
 * (docs/architecture.md). The schema holds its shape; the names are checked here, against the one
 * list, so that the message can say which stage, which value, and what the list holds. A name
 * that is not in the list is a warning: how a stage is drawn stops no task.
 */
import { STAGE_ICONS, STAGE_TINTS } from "../app/stage-looks.js";
import type { Diagnostic, JsonObject } from "../model/types.js";
import { diag } from "./codes.js";
import { isObject, isString, pointer } from "./json.js";

/**
 * `ui` of one `x-ofs` value whose shape the schema has accepted. `what` names the stage or the
 * gate ("stage plan", "gate approve of stage plan"); `at` points at the `x-ofs` value.
 */
export function checkUi(
  xofs: JsonObject,
  what: string,
  file: string,
  at: string,
): Diagnostic[] {
  const ui = xofs["ui"];
  if (!isObject(ui)) return [];
  const out: Diagnostic[] = [];
  const { icon, tint } = ui;
  if (isString(icon) && !STAGE_ICONS.some((known) => known === icon))
    out.push(
      diag(
        "x-ofs/unknown-icon",
        `${what}: x-ofs.ui.icon is ${JSON.stringify(icon)}, which is no icon of the control room; it is one of ${STAGE_ICONS.join(", ")}`,
        { file, pointer: pointer(at, "ui", "icon") },
      ),
    );
  if (isString(tint) && !STAGE_TINTS.some((known) => known === tint))
    out.push(
      diag(
        "x-ofs/unknown-tint",
        `${what}: x-ofs.ui.tint is ${JSON.stringify(tint)}, which is no tint of the control room; it is one of ${STAGE_TINTS.join(", ")}`,
        { file, pointer: pointer(at, "ui", "tint") },
      ),
    );
  return out;
}

/** The last name of a pointer: the stage's, for one that points at a stage. */
export const lastOf = (at: string): string =>
  (at.split("/").at(-1) ?? "").replaceAll("~1", "/").replaceAll("~0", "~");

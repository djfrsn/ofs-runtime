/** The part of a factory's map that says how a stage or a gate is drawn (`x-ofs.ui`, `x-ofs.group`). */
import {
  type StageIcon,
  type StageTint,
  stageIconOf,
  stageTintOf,
} from "../../app/stage-looks.js";
import { isObject, isString } from "../../load/json.js";
import type { JsonObject } from "../../model/types.js";

/**
 * The icon and the tint the factory chose (`x-ofs.ui`). A name the control room does not have is
 * left out, so the page draws what it would without it; `ofs validate` warns of it.
 */
export function addLook(
  view: { icon?: StageIcon; tint?: StageTint },
  ext: JsonObject,
): void {
  const xofs = ext["x-ofs"];
  const ui = isObject(xofs) ? xofs["ui"] : undefined;
  if (!isObject(ui)) return;
  const icon = stageIconOf(ui["icon"]);
  const tint = stageTintOf(ui["tint"]);
  if (icon !== undefined) view.icon = icon;
  if (tint !== undefined) view.tint = tint;
}

/** The name of the group the stage is drawn in (`x-ofs.group`); absent when the file gives none. */
export function addGroup(view: { group?: string }, ext: JsonObject): void {
  const xofs = ext["x-ofs"];
  const group = isObject(xofs) ? xofs["group"] : undefined;
  if (isString(group)) view.group = group.trim();
}

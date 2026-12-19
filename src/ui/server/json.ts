import type { Json, JsonObject } from "../../model/types.js";

/** An object of parsed JSON: not an array, not null, not a string, number or boolean. */
export function isJsonObject(value: Json): value is JsonObject {
  return value instanceof Object && !Array.isArray(value);
}

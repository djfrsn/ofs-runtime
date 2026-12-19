/** A value `JSON.parse` returns: what the server reads from a stored event body or a record file. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | JsonObject;

export interface JsonObject {
  [key: string]: JsonValue;
}

/** An object of parsed JSON: not an array, not null, not a string, number or boolean. */
export function isJsonObject(value: JsonValue): value is JsonObject {
  return value instanceof Object && !Array.isArray(value);
}

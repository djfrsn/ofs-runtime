import type { Json, JsonObject } from "../model/types.js";

/** Escapes one JSON pointer reference token (RFC 6901). */
export function escapeToken(token: string | number): string {
  return String(token).replace(/~/g, "~0").replace(/\//g, "~1");
}

/** Appends reference tokens to a JSON pointer. */
export function pointer(base: string, ...tokens: (string | number)[]): string {
  return base + tokens.map((t) => "/" + escapeToken(t)).join("");
}

export function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isString(value: unknown): value is string {
  return typeof value === "string";
}

/** The `x-*` extension fields of an object, by key. */
export function extensionFields(value: JsonObject): JsonObject {
  const ext: JsonObject = {};
  for (const [key, v] of Object.entries(value)) {
    if (key.startsWith("x-")) ext[key] = v;
  }
  return ext;
}

/** Strings of an array value, ignoring anything else (callers run after schema validation). */
export function stringList(value: Json | undefined): string[] {
  return Array.isArray(value) ? value.filter(isString) : [];
}

export function objectList(value: Json | undefined): JsonObject[] {
  return Array.isArray(value) ? value.filter(isObject) : [];
}

/**
 * The entries of a record sorted by key, in the order of `Array#sort` on the keys (UTF-16
 * code units). Keys of a record are unique, so no two compare equal.
 */
export function entriesByKey<T>(
  record: Readonly<Record<string, T>>,
): [string, T][] {
  return Object.entries(record).toSorted(([a], [b]) => (a < b ? -1 : 1));
}

/** Object items of an array value with their original indexes (for accurate pointers). */
export function indexedObjects(
  value: Json | undefined,
): [JsonObject, number][] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, i): [JsonObject, number][] =>
    isObject(item) ? [[item, i]] : [],
  );
}

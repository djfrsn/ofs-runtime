/** A file of the branch `plans` as a YAML mapping, and what its fields may leave out. */
import { z } from "zod";
import { parseYamlMapping } from "../../../load/yaml.js";
import type { Diagnostic, JsonObject } from "../../../model/types.js";

/** The most bytes of one file. */
const MOST = 256 * 1024;

/** A list that a person may have left empty, or out. */
export const list = <T extends z.ZodType>(item: T) =>
  z
    .array(item)
    .nullish()
    .transform((found) => found ?? []);
export const text = z.string().nullish();

export function mappingIn(
  file: string,
  content: string,
): { data: JsonObject } | { reason: string } {
  if (Buffer.byteLength(content) > MOST) return { reason: "it is too large" };
  const problems: Diagnostic[] = [];
  const options = { file, emptyIsObject: false };
  const data = parseYamlMapping(content, options, problems);
  if (data !== undefined) return { data };
  return {
    reason:
      problems.find(({ severity }) => severity === "error")?.message ??
      "it is not a YAML mapping",
  };
}

/**
 * Turns Ajv errors into short, stable diagnostics.
 *
 * Ajv reports every failing branch of a `oneOf`/`anyOf`. When exactly one branch has the
 * right JSON type, its errors are kept (they say what is wrong with the intended form);
 * otherwise the branch errors collapse into one message for the `oneOf` itself.
 */
import type { ErrorObject } from "ajv/dist/2020.js";
import type { Diagnostic } from "../model/types.js";
import { type Code, diag } from "./codes.js";
import { escapeToken, isObject, isString } from "./json.js";

/** `JSON.stringify(oneOf/anyOf branch array)` -> message. */
export type MessageOverrides = Map<string, string>;

export interface ConvertOptions {
  file: string;
  /** Pointer of the validated value inside its document. */
  basePointer: string;
  overrides: MessageOverrides;
}

function within(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(prefix + "/");
}

function quoteList(values: unknown[]): string {
  return values.map((v) => JSON.stringify(v)).join(", ");
}

function lastToken(instancePath: string): string {
  const token = instancePath.slice(instancePath.lastIndexOf("/") + 1);
  return token.replace(/~1/g, "/").replace(/~0/g, "~");
}

function describeNot(schema: unknown, data: unknown): string {
  if (isObject(schema)) {
    const required = schema["required"];
    if (Array.isArray(required)) {
      return required.length === 1
        ? `must not declare ${quoteList(required)}`
        : `must not declare ${quoteList(required)} together`;
    }
    const anyOf = schema["anyOf"];
    if (Array.isArray(anyOf)) {
      const keys = anyOf.flatMap((b) =>
        isObject(b) && Array.isArray(b["required"]) ? b["required"] : [],
      );
      const present = isObject(data)
        ? keys.filter((k) => isString(k) && k in data)
        : keys;
      return `must not declare ${quoteList(present.length > 0 ? present : keys)} here`;
    }
    if (Array.isArray(schema["enum"]))
      return `must not be one of ${quoteList(schema["enum"])}`;
  }
  return "is a forbidden combination";
}

/** The diagnostic code of each keyword that reports its own error. */
const CODE_BY_KEYWORD: ReadonlyMap<string, Code> = new Map<string, Code>([
  ["required", "schema/required"],
  ["additionalProperties", "schema/unknown-property"],
  ["false schema", "schema/forbidden-property"],
  ["type", "schema/type"],
  ["const", "schema/const"],
  ["enum", "schema/enum"],
  ["pattern", "schema/pattern"],
  ["minLength", "schema/min-length"],
  ["minItems", "schema/min-items"],
  ["uniqueItems", "schema/unique-items"],
  ["minProperties", "schema/min-properties"],
  ["minimum", "schema/minimum"],
  ["maximum", "schema/maximum"],
  ["oneOf", "schema/one-of"],
  ["anyOf", "schema/any-of"],
  ["not", "schema/not"],
  ["dependentRequired", "schema/dependent-required"],
]);

function codeFor(e: ErrorObject): Code {
  if (e.propertyName !== undefined) return "schema/property-name";
  // The vendored and x-ofs schemas use no other keyword that reports its own error.
  return CODE_BY_KEYWORD.get(e.keyword) ?? "schema/one-of";
}

/**
 * The `params` of an Ajv error that the messages read, as unknown values (Ajv types
 * `params` as a record of `any`).
 */
interface AjvParams {
  missingProperty?: unknown;
  additionalProperty?: unknown;
  property?: unknown;
  type?: unknown;
  allowedValue?: unknown;
  allowedValues?: unknown;
  pattern?: unknown;
  limit?: unknown;
  comparison?: unknown;
  i?: unknown;
  j?: unknown;
  passingSchemas?: unknown;
}

/** The message of one keyword's error, from the error's `params` and the error itself. */
type KeywordMessage = (p: AjvParams, e: ErrorObject) => string;

function patternMessage(p: AjvParams, e: ErrorObject): string {
  if (p.pattern === "\\S") return "must not be blank";
  const description = isObject(e.parentSchema)
    ? e.parentSchema["description"]
    : undefined;
  return isString(description)
    ? `does not match the expected form: ${description}`
    : `must match the pattern ${String(p.pattern)}`;
}

const MESSAGE_BY_KEYWORD: ReadonlyMap<string, KeywordMessage> = new Map<
  string,
  KeywordMessage
>([
  [
    "required",
    (p) => `missing required property ${JSON.stringify(p.missingProperty)}`,
  ],
  [
    "additionalProperties",
    (p) =>
      `unknown property ${JSON.stringify(p.additionalProperty)} (only \`x-\` extension keys may be added)`,
  ],
  [
    "false schema",
    (_p, e) =>
      `${JSON.stringify(lastToken(e.instancePath))} is not allowed here`,
  ],
  [
    "type",
    (p) =>
      `must be ${Array.isArray(p.type) ? p.type.join(" or ") : String(p.type).replace(/,/g, " or ")}`,
  ],
  ["const", (p) => `must be ${JSON.stringify(p.allowedValue)}`],
  [
    "enum",
    (p) =>
      `must be one of ${quoteList(Array.isArray(p.allowedValues) ? p.allowedValues : [])}`,
  ],
  ["pattern", patternMessage],
  [
    "minLength",
    (p) =>
      p.limit === 1
        ? "must not be empty"
        : `must have at least ${String(p.limit)} characters`,
  ],
  ["minItems", (p) => `must have at least ${String(p.limit)} item(s)`],
  [
    "uniqueItems",
    (p) =>
      `must not hold duplicate items (items ${String(p.j)} and ${String(p.i)} are identical)`,
  ],
  [
    "minProperties",
    (p) =>
      `must have at least ${String(p.limit)} entr${p.limit === 1 ? "y" : "ies"}`,
  ],
  ["minimum", (p) => `must be ${String(p.comparison)} ${String(p.limit)}`],
  ["maximum", (p) => `must be ${String(p.comparison)} ${String(p.limit)}`],
  ["not", (_p, e) => describeNot(e.schema, e.data)],
  [
    "dependentRequired",
    (p) =>
      `${JSON.stringify(p.property)} requires ${JSON.stringify(p.missingProperty)}`,
  ],
]);

function messageFor(e: ErrorObject, overrides: MessageOverrides): string {
  if (e.keyword === "oneOf" || e.keyword === "anyOf")
    return (
      overrides.get(JSON.stringify(e.schema)) ??
      (e.keyword === "oneOf"
        ? "must match exactly one of the allowed forms"
        : "must match one of the allowed forms")
    );
  const message = MESSAGE_BY_KEYWORD.get(e.keyword);
  if (message === undefined) return e.message ?? `fails the ${e.keyword} rule`;
  const params: AjvParams = e.params;
  return message(params, e);
}

const ANNOTATIONS = new Set([
  "description",
  "title",
  "examples",
  "default",
  "$comment",
]);

/**
 * Removes and returns the errors of `out` that come from the branches of the failing
 * `oneOf`/`anyOf` error `e`, leaving errors of sibling keywords in place.
 *
 * Inline branches report schema paths below the `oneOf` itself. Branches behind a `$ref`
 * report the referenced schema's path; for those, the errors directly before `e` under
 * the same instance path are taken, but only when the `oneOf` is the only validation
 * keyword of its schema object (so no sibling keyword can have produced them).
 */
function takeBranchErrors(out: ErrorObject[], e: ErrorObject): ErrorObject[] {
  const branches = Array.isArray(e.schema) ? e.schema : [];
  const inline = branches.every((b) => !(isObject(b) && "$ref" in b));
  const alone =
    isObject(e.parentSchema) &&
    Object.keys(e.parentSchema).every(
      (k) => k === e.keyword || ANNOTATIONS.has(k),
    );
  if (!inline && alone) {
    const block: ErrorObject[] = [];
    for (
      let last = out.at(-1);
      last !== undefined && within(last.instancePath, e.instancePath);
      last = out.at(-1)
    ) {
      out.pop();
      block.unshift(last);
    }
    return block;
  }
  const prefix = e.schemaPath + "/";
  const block = out.filter(
    (b) =>
      within(b.instancePath, e.instancePath) && b.schemaPath.startsWith(prefix),
  );
  for (const b of block) out.splice(out.indexOf(b), 1);
  return block;
}

/** Keeps the errors worth reporting, collapsing `oneOf`/`anyOf` branch noise. */
function prune(errors: readonly ErrorObject[]): ErrorObject[] {
  const out: ErrorObject[] = [];
  for (const e of errors) {
    if (e.keyword === "if" || e.keyword === "propertyNames") continue;
    if (e.keyword === "pattern" && e.data === "") continue; // minLength already reports it
    if (e.keyword !== "oneOf" && e.keyword !== "anyOf") {
      out.push(e);
      continue;
    }
    const block = takeBranchErrors(out, e);
    const branches = Array.isArray(e.schema) ? e.schema.length : 0;
    const typeMismatches = block.filter(
      (b) =>
        b.keyword === "type" &&
        b.instancePath === e.instancePath &&
        b.propertyName === undefined,
    );
    const params: AjvParams = e.params;
    const passing = params.passingSchemas;
    const rest = block.filter((b) => !typeMismatches.includes(b));
    if (
      (passing === null || passing === undefined) &&
      branches > 1 &&
      typeMismatches.length === branches - 1 &&
      rest.length > 0
    ) {
      out.push(...rest);
    } else {
      out.push(e);
    }
  }
  return out;
}

export function ajvErrorsToDiagnostics(
  errors: readonly ErrorObject[],
  options: ConvertOptions,
): Diagnostic[] {
  const seen = new Set<string>();
  const result: Diagnostic[] = [];
  for (const e of prune(errors)) {
    let pointer = options.basePointer + e.instancePath;
    let message = messageFor(e, options.overrides);
    if (e.propertyName !== undefined) {
      pointer += "/" + escapeToken(e.propertyName);
      message = `invalid name ${JSON.stringify(e.propertyName)}: ${message}`;
    } else if (
      e.keyword === "additionalProperties" &&
      isString(e.params["additionalProperty"])
    ) {
      pointer += "/" + escapeToken(e.params["additionalProperty"]);
    }
    const d = diag(codeFor(e), message, { file: options.file, pointer });
    const key = `${d.code}\u0000${pointer}\u0000${message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(d);
  }
  return result;
}

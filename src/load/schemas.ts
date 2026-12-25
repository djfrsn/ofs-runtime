/**
 * JSON Schema validation against the vendored OFS v0.2.0 schemas and this runtime's
 * `x-ofs` schema. The schemas are the source of truth for field shapes.
 */
import { readFileSync } from "node:fs";
import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";
import type { Diagnostic, Json, JsonObject } from "../model/types.js";
import { ajvErrorsToDiagnostics, type MessageOverrides } from "./ajv-errors.js";
import { isObject } from "./json.js";

export type DocumentKind =
  | "factory"
  | "worker"
  | "automation"
  | "runner"
  | "webhook"
  | "scorer"
  | "benchmark-suite"
  | "benchmark-task";
export type XOfsKind =
  | "factory"
  | "blueprint"
  | "stage"
  | "gate"
  | "edge"
  | "mcpServer"
  | "scorer"
  | "benchmarkSuite"
  | "benchmarkTask"
  | "worker"
  | "poll";

const OFS_SCHEMA_FILES = [
  "common",
  "factory",
  "worker",
  "automation",
  "runner",
  "webhook",
  "scorer",
  "benchmark-suite",
  "benchmark-task",
] as const;

/** Resolves a file under the package's `schemas/` folder; works from `src/load` and `dist/load`. */
function schemaUrl(rel: string): URL {
  return new URL(`../../schemas/${rel}`, import.meta.url);
}

function readSchema(rel: string): JsonObject {
  const parsed: unknown = JSON.parse(readFileSync(schemaUrl(rel), "utf8"));
  if (!isObject(parsed)) throw new Error(`schema ${rel} is not an object`);
  return parsed;
}

function at(obj: Json | undefined, ...path: string[]): Json | undefined {
  let cur = obj;
  for (const key of path) {
    if (!isObject(cur) && !Array.isArray(cur)) return undefined;
    cur = Array.isArray(cur) ? cur[Number(key)] : cur[key];
  }
  return cur;
}

class SchemaRegistry {
  private readonly ajv: Ajv2020;
  private readonly validators = new Map<string, ValidateFunction>();
  readonly overrides: MessageOverrides = new Map();

  constructor() {
    // Compiled in every process that loads a factory, so without what only costs time there: these
    // are the package's own files, held to the meta-schema by `test/load/schemas.test.ts`, and the
    // code of a validator that runs a few times gains nothing from being optimized.
    this.ajv = new Ajv2020({
      allErrors: true,
      strict: false,
      verbose: true,
      validateSchema: false,
      code: { optimize: false },
    });
    const loaded: Record<string, JsonObject> = {};
    for (const name of OFS_SCHEMA_FILES) {
      const schema = readSchema(`ofs-0.2.0/${name}.schema.json`);
      loaded[name] = schema;
      this.ajv.addSchema(schema, `${name}.schema.json`);
    }
    const xofs = readSchema("x-ofs.schema.json");
    this.ajv.addSchema(xofs, "x-ofs.schema.json");
    this.registerMessages(loaded, xofs);
  }

  private registerMessages(
    s: Record<string, JsonObject>,
    xofs: JsonObject,
  ): void {
    const add = (schema: Json | undefined, message: string): void => {
      if (schema !== undefined)
        this.overrides.set(JSON.stringify(schema), message);
    };
    add(
      at(s["factory"], "$defs", "blueprintStage", "else", "oneOf"),
      "a stage needs either `prompt` (leaf stage) or both `start` and `stages` (nested scope), not both",
    );
    add(
      at(s["factory"], "$defs", "blueprintEdges", "oneOf"),
      "must be a stage name or a list of `{ stage, when }` entries",
    );
    add(
      at(
        s["factory"],
        "$defs",
        "blueprintStage",
        "properties",
        "prompt",
        "oneOf",
      ),
      "must be non-empty text or `{ file: <path> }`",
    );
    add(
      at(
        s["factory"],
        "$defs",
        "blueprintImportParams",
        "additionalProperties",
        "additionalProperties",
        "oneOf",
      ),
      "must be a non-empty string or `{ text: <string> }`",
    );
    add(
      at(s["common"], "$defs", "promptParam", "oneOf"),
      "must be a non-empty string or `{ text: <string> }`",
    );
    add(
      at(s["common"], "$defs", "mcpServerEntry", "oneOf"),
      "must declare exactly one of `command` (stdio) or `url` (HTTP)",
    );
    add(
      at(s["common"], "$defs", "modelXorHarnessRequired", "oneOf"),
      "must declare exactly one of `model` or `harness`",
    );
    add(
      at(s["common"], "$defs", "harnessOverride", "allOf", "1", "anyOf"),
      "must declare at least one of `type`, `model`, `reasoningLevel` or `auth`",
    );
    add(
      at(s["scorer"], "oneOf"),
      "must target exactly one of `workers`, `stages` or `scopeMode`",
    );
    add(
      at(s["benchmark-suite"], "oneOf"),
      "must target exactly one of `worker`, `stage` or `scopeMode`",
    );
    add(
      at(
        s["benchmark-task"],
        "properties",
        "startingRepoRefs",
        "items",
        "oneOf",
      ),
      'must be "<host>:<owner>/<repo>@<sha>" or `{ codeForge, owner, repo, ref }`, pinned to a 40-character hexadecimal commit SHA',
    );
    add(
      at(xofs, "$defs", "source", "oneOf"),
      "a source is either `{ git, ref?, path? }` or `{ path }`",
    );
  }

  private validator(id: string): ValidateFunction {
    let v = this.validators.get(id);
    if (!v) {
      v = this.ajv.getSchema(id);
      if (!v) throw new Error(`unknown schema ${id}`);
      this.validators.set(id, v);
    }
    return v;
  }

  validate(
    id: string,
    data: Json,
    file: string,
    basePointer: string,
  ): Diagnostic[] {
    const v = this.validator(id);
    if (v(data)) return [];
    return ajvErrorsToDiagnostics(v.errors ?? [], {
      file,
      basePointer,
      overrides: this.overrides,
    });
  }
}

let registry: SchemaRegistry | undefined;

function getRegistry(): SchemaRegistry {
  registry ??= new SchemaRegistry();
  return registry;
}

/** Validates one OFS document against its vendored schema. */
export function validateDocument(
  kind: DocumentKind,
  data: Json,
  file: string,
): Diagnostic[] {
  return getRegistry().validate(`${kind}.schema.json`, data, file, "");
}

/**
 * Validates an `x-ofs` value found at `pointer` (the pointer of the `x-ofs` key itself)
 * against `schemas/x-ofs.schema.json`. Exported for reuse on imported graphs.
 */
export function validateXOfs(
  kind: XOfsKind,
  value: Json,
  file: string,
  pointer: string,
): Diagnostic[] {
  return getRegistry().validate(
    `x-ofs.schema.json#/$defs/${kind}`,
    value,
    file,
    pointer,
  );
}

/** Holds a factory's own schemas to the meta-schema, which is compiled once: most of a check's cost. */
let metaSchema: Ajv2020 | undefined;

/** Returns an error message if `schema` is not a usable JSON Schema 2020-12 document. */
export function checkJsonSchema(schema: Json): string | undefined {
  metaSchema ??= new Ajv2020({ strict: false, code: { optimize: false } });
  try {
    if (!metaSchema.validateSchema(schema as object | boolean)) {
      return metaSchema.errorsText(metaSchema.errors, {
        dataVar: "outputSchema",
      });
    }
    // This compiles to check the schema, then discards the validator with its instance: one that
    // was kept would refuse a second schema of the same id.
    const ajv = new Ajv2020({
      strict: false,
      validateSchema: false,
      code: { optimize: false },
    });
    ajv.compile(schema as object | boolean);
    return undefined;
  } catch (err) {
    return err instanceof Error
      ? (err.message.split("\n")[0] ?? "invalid schema")
      : "invalid schema";
  }
}

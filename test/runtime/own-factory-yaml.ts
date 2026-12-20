/**
 * Reading `factory/factory.yaml` — this repository's own factory — in a test: the path, and as
 * much of the file's shape as the tests of it read and write. Everything else of the file is kept
 * as it is (`looseObject`), so a copy written back from this is the same factory with the one
 * change a test made. `ofs validate` is what really holds the file to its schema.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { z } from "zod";

/** The factory folder of this repository. */
export const FACTORY = fileURLToPath(new URL("../../factory", import.meta.url));

/** One `x-ofs.checks` entry, as a test reads it. */
const Check = z.looseObject({ name: z.string() });

const StageSettings = z.looseObject({
  checks: z.array(Check).optional(),
  atVisitLimit: z.looseObject({ accept: z.string().optional() }).optional(),
  deliver: z.unknown().optional(),
});

const FactoryYaml = z.looseObject({
  blueprint: z.looseObject({
    stages: z.record(
      z.string(),
      z.looseObject({ "x-ofs": StageSettings.optional() }),
    ),
  }),
});

export type FactoryYamlDocument = z.infer<typeof FactoryYaml>;

/** The factory's YAML as that shape. Throws when the file is not one, which is a test failure. */
export function readFactoryYaml(file: string): FactoryYamlDocument {
  return FactoryYaml.parse(parse(readFileSync(file, "utf8")));
}

/** The stages of this repository's own `factory.yaml`, as it stands in the repository. */
export function ownFactoryStages(): FactoryYamlDocument["blueprint"]["stages"] {
  return readFactoryYaml(join(FACTORY, "factory.yaml")).blueprint.stages;
}

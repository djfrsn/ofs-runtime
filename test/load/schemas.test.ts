/**
 * The runtime compiles its own schemas without holding them to the meta-schema, which every process
 * that loads a factory would pay for (D-fast-processes-1). They are held to it here. A factory's
 * own schemas are still checked when it is loaded.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { checkJsonSchema } from "../../src/load/schemas.js";

const SCHEMAS = fileURLToPath(new URL("../../schemas", import.meta.url));

describe("the package's own schemas", () => {
  const files = readdirSync(SCHEMAS, { recursive: true, encoding: "utf8" });
  it.each(files.filter((file) => file.endsWith(".schema.json")))(
    "%s holds to the meta-schema",
    (file) => {
      const schema: object = JSON.parse(
        readFileSync(join(SCHEMAS, file), "utf8"),
      );
      const ajv = new Ajv2020({ strict: false });
      expect(ajv.validateSchema(schema), ajv.errorsText()).toBe(true);
    },
  );
});

describe("a schema of a factory", () => {
  it("is refused when it does not hold to the meta-schema, each time", () => {
    for (let time = 0; time < 2; time++)
      expect(checkJsonSchema({ type: "strin" })).toContain("outputSchema/type");
  });

  it("is refused when it holds to the meta-schema and cannot be compiled", () => {
    expect(checkJsonSchema({ $ref: "#/$defs/missing" })).toContain("missing");
  });

  it("is accepted after a refused one, and beside another with the same $id", () => {
    const $id = "https://example.test/answer";
    expect(checkJsonSchema({ type: 1 })).toBeDefined();
    expect(checkJsonSchema({ $id, type: "string" })).toBeUndefined();
    expect(checkJsonSchema({ $id, type: "number" })).toBeUndefined();
  });
});

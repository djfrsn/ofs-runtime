/** Reads a `guarantees.yaml`: the YAML, then the schema, then what the schema cannot say. */
import { readFileSync } from "node:fs";
import { parseDocument } from "yaml";
import { validate } from "./validate.mjs";

const schema = JSON.parse(
  readFileSync(new URL("./schema.json", import.meta.url), "utf8"),
);

export const VERSION = schema.properties.version.const;
export const KINDS = schema.$defs.guarantee.properties.kind.enum;

/** What is wrong with a file or a command line: nothing was run. */
export class InvalidError extends Error {
  constructor(problems) {
    super(problems.join("\n"));
    this.problems = problems;
  }
}

/** Where a problem is, with the id of the guarantee when it has one. */
function placeOf(path, data) {
  const place = path
    .map((key) => (Number.isInteger(key) ? `[${key}]` : `.${key}`))
    .join("")
    .replace(/^\./, "");
  const id =
    path[0] === "guarantees" ? data.guarantees?.[path[1]]?.id : undefined;
  if (typeof id === "string") return `${place} (${JSON.stringify(id)})`;
  return place === "" ? "the file" : place;
}

/** A YAML text as its document and its data; the first line of a problem says where it is. */
export function parseYaml(text) {
  const document = parseDocument(text);
  if (document.errors.length > 0)
    throw new InvalidError(
      document.errors.map((error) => error.message.split("\n")[0]),
    );
  return { document, data: document.toJS() };
}

function repeatedIds(guarantees) {
  const seen = new Map();
  return guarantees.flatMap(({ id }, index) => {
    const first = seen.get(id);
    if (first === undefined) seen.set(id, index);
    return first === undefined
      ? []
      : [`guarantees[${index}] has the id "${id}" of guarantees[${first}]`];
  });
}

/** The guarantees of a file, or an `InvalidError` with every problem found. */
export function readGuarantees(file) {
  const invalid = (problems) =>
    new InvalidError(problems.map((problem) => `${file}: ${problem}`));
  let data;
  try {
    ({ data } = parseYaml(readFileSync(file, "utf8")));
  } catch (error) {
    throw invalid(error.problems ?? [error.message]);
  }
  const found = validate(schema, data).map(
    ({ path, message }) => `${placeOf(path, data)} ${message}`,
  );
  const problems = found.length > 0 ? found : repeatedIds(data.guarantees);
  if (problems.length > 0) throw invalid(problems);
  return data.guarantees;
}

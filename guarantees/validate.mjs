/**
 * Holds a value against a JSON Schema, for the keywords `schema.json` uses and no others: a
 * keyword this file does not know is an error, so the schema never promises a rule that nothing
 * checks. It is here, and not a library, so that the checker needs nothing but a YAML reader.
 */

const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const TYPES = {
  array: { name: "a list", test: Array.isArray },
  boolean: { name: "true or false", test: (v) => typeof v === "boolean" },
  integer: { name: "a whole number", test: Number.isInteger },
  number: { name: "a number", test: Number.isFinite },
  object: { name: "a mapping", test: isObject },
  string: { name: "a string", test: (v) => typeof v === "string" },
};

const quoted = (names) => names.map((name) => JSON.stringify(name)).join(", ");
const has = (value, key) => Object.hasOwn(value, key);

/** Keywords that say nothing about a value by themselves; `then` and `else` are read by `if`. */
const PASSIVE = new Set([
  "$schema",
  "$defs",
  "title",
  "description",
  "then",
  "else",
]);

/** One function per keyword: the problems of `value`, each `{ path, message }`. */
const KEYWORDS = {
  $ref: (ref, value, at) => at.check(at.resolve(ref), value),
  type(type, value, at) {
    const allowed = [type].flat();
    if (allowed.some((name) => TYPES[name].test(value))) return [];
    const names = allowed.map((name) => TYPES[name].name).join(" or ");
    return at.problem(`must be ${names}`);
  },
  const: (wanted, value, at) =>
    value === wanted ? [] : at.problem(`must be ${JSON.stringify(wanted)}`),
  enum: (wanted, value, at) =>
    wanted.includes(value) ? [] : at.problem(`must be one of ${quoted(wanted)}`),
  pattern: (pattern, value, at) =>
    typeof value !== "string" || new RegExp(pattern, "u").test(value)
      ? []
      : at.problem(
          `is ${JSON.stringify(value)}, which does not match ${pattern}`,
        ),
  minimum: (limit, value, at) =>
    Number.isFinite(value) && value < limit
      ? at.problem(`must be ${limit} or more`)
      : [],
  exclusiveMinimum: (limit, value, at) =>
    Number.isFinite(value) && value <= limit
      ? at.problem(`must be more than ${limit}`)
      : [],
  maximum: (limit, value, at) =>
    Number.isFinite(value) && value > limit
      ? at.problem(`must be ${limit} or less`)
      : [],
  minItems: (count, value, at) =>
    Array.isArray(value) && value.length < count
      ? at.problem(`must have at least ${count} item`)
      : [],
  items: (schema, value, at) =>
    Array.isArray(value)
      ? value.flatMap((item, index) => at.below(index).check(schema, item))
      : [],
  required: (keys, value, at) =>
    isObject(value)
      ? keys
          .filter((key) => !has(value, key))
          .flatMap((key) => at.problem(`has no "${key}"`))
      : [],
  dependentRequired: (dependents, value, at) =>
    Object.entries(isObject(value) ? dependents : {}).flatMap(([key, needs]) =>
      has(value, key)
        ? needs
            .filter((need) => !has(value, need))
            .flatMap((need) => at.problem(`has "${key}" and no "${need}"`))
        : [],
    ),
  properties: (properties, value, at) =>
    Object.entries(isObject(value) ? properties : {}).flatMap(
      ([key, schema]) =>
        has(value, key) ? at.below(key).check(schema, value[key]) : [],
    ),
  additionalProperties(allowed, value, at) {
    if (allowed !== false)
      throw new Error("schema.json: additionalProperties can only be false");
    const known = Object.keys(at.schema.properties);
    return Object.keys(isObject(value) ? value : {})
      .filter((key) => !known.includes(key))
      .flatMap((key) =>
        at.problem(
          `has the unknown key ${JSON.stringify(key)} (known: ${known.join(", ")})`,
        ),
      );
  },
  allOf: (schemas, value, at) =>
    schemas.flatMap((schema) => at.check(schema, value)),
  /** Used only to say which one of several keys an entry must have. */
  oneOf(schemas, value, at) {
    const fits = schemas.filter(
      (schema) => at.check(schema, value).length === 0,
    );
    if (fits.length === 1) return [];
    const keys = quoted(schemas.flatMap((schema) => schema.required));
    return at.problem(`must have exactly one of ${keys}`);
  },
  if(schema, value, at) {
    const branch = at.check(schema, value).length === 0 ? "then" : "else";
    return has(at.schema, branch) ? at.check(at.schema[branch], value) : [];
  },
};

function checkAt(root, schema, value, path) {
  if (schema === true) return [];
  const at = {
    schema,
    check: (other, item) => checkAt(root, other, item, path),
    below: (key) => ({
      check: (other, item) => checkAt(root, other, item, [...path, key]),
    }),
    problem: (message) => [{ path, message }],
    resolve: (ref) =>
      ref
        .replace(/^#\//, "")
        .split("/")
        .reduce((node, key) => node[key], root),
  };
  // What else a value of the wrong type lacks says nothing more to a person.
  const wrongType = has(schema, "type")
    ? KEYWORDS.type(schema.type, value, at)
    : [];
  if (wrongType.length > 0) return wrongType;
  return Object.entries(schema).flatMap(([keyword, rule]) => {
    if (PASSIVE.has(keyword)) return [];
    if (!has(KEYWORDS, keyword))
      throw new Error(`schema.json: "${keyword}" is not supported here`);
    return KEYWORDS[keyword](rule, value, at);
  });
}

/** The problems of `value` under `schema`: `[{ path, message }]`, empty when it is valid. */
export function validate(schema, value) {
  return checkAt(schema, schema, value, []);
}

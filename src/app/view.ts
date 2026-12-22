/**
 * A plugin's view as data: its schema, its limits and the check of both (docs/design/contributions.md).
 * The page (`app/src/view/`) and `ofs view check` import this module. A view is drawn only as
 * `checkView` returned it.
 */
import { z } from "zod";
import { isObject, isString } from "../load/json.js";
import { componentsOf, filterProblems, Part, Stat } from "./view-components.js";
import { Count, State, Words } from "./view-parts.js";

export {
  COMPONENT_TYPES,
  componentsOf,
  isEmptyBody,
} from "./view-components.js";

/** The version of the set of components. A view says which one it was written for. */
export const COMPONENT_SET = 0;

/** What a view may hold at most. `bytes` counts the view as JSON without white space, in UTF-8. */
export const VIEW_LIMITS = {
  bytes: 64 * 1024,
  components: 200,
  depth: 8,
  rows: 200,
  points: 366,
  characters: 2000,
} as const;

type LimitName = keyof typeof VIEW_LIMITS;

const LIMIT_WORDS = {
  bytes: "bytes in a view",
  components: "components in a view",
  depth: "levels of components",
  rows: "rows in a table",
  points: "points in a series",
  characters: "characters in a text",
} satisfies Record<LimitName, string>;

const ViewSchema = z
  .strictObject({
    id: z
      .string()
      .regex(
        /^[a-z0-9][a-z0-9.-]*\/[a-z0-9][a-z0-9-]*$/,
        "is not `<plugin>/<name>` in lower case",
      ),
    attach: z.enum(["task", "factory", "page"]),
    title: Words,
    summary: z
      .strictObject({
        status: State,
        statistics: z
          .array(Stat.omit({ type: true, tasks: true }))
          .max(2)
          .exactOptional(),
      })
      .exactOptional(),
    body: z.array(Part),
    /** The version of the set of components the view was written for. */
    components: Count,
  })
  .refine((view) => view.attach !== "page" || view.summary === undefined, {
    path: ["summary"],
    error: "is for a view of a task or a factory, not for a page",
  })
  .superRefine(({ body }, context) => {
    for (const { path, message } of filterProblems(body))
      context.addIssue({ code: "custom", path, message });
  });

/** One reason a view is refused. */
interface ViewProblem {
  /** Where in the view: `body[0].children[2].rows`, or `the view` for all of it. */
  readonly path: string;
  readonly message: string;
  /** For a limit that is passed: which, what it allows and what was found. */
  readonly limit?: {
    readonly name: LimitName;
    readonly most: number;
    readonly found: number;
  };
}

const WHOLE = "the view";

const passed = (name: LimitName, found: number, path: string): ViewProblem => ({
  path,
  message: `over the limit of ${VIEW_LIMITS[name]} ${LIMIT_WORDS[name]}: ${found} found`,
  limit: { name, most: VIEW_LIMITS[name], found },
});

/** What a value of the view is by its place: only components count, and only some places hold them. */
type Role = "view" | "components" | "component" | "tabs" | "tab" | "data";

/** A value of the view still to be looked at. */
interface Ahead {
  readonly value: unknown;
  readonly path: string;
  /** The name of the field it is in. */
  readonly key: string;
  /** How many components it is in, itself among them. */
  readonly depth: number;
  readonly role: Role;
}

/**
 * What a field holds. Components are in the `body` of the view, in the `children` of a component and
 * in those of its `items`; a field of that name anywhere else is data.
 */
function roleOf(name: string, holder: Role): Role {
  if (holder === "view") return name === "body" ? "components" : "data";
  if (holder !== "component" && holder !== "tab") return "data";
  if (name === "children") return "components";
  return holder === "component" && name === "items" ? "tabs" : "data";
}

/** What the items of a list are. */
function itemRoleOf(list: Role): Role {
  if (list === "components") return "component";
  return list === "tabs" ? "tab" : "data";
}

/** What is in a value, first to last. */
function insideOf({ value, path, depth, role }: Ahead): Ahead[] {
  if (Array.isArray(value)) {
    const itemRole = itemRoleOf(role);
    return value.map((item: unknown, place) => ({
      value: item,
      path: `${path}[${place}]`,
      key: "",
      depth: itemRole === "component" ? depth + 1 : depth,
      role: itemRole,
    }));
  }
  if (!isObject(value)) return [];
  return Object.entries(value).map(([name, item]) => ({
    value: item,
    path: path === "" ? name : `${path}.${name}`,
    key: name,
    depth,
    role: roleOf(name, role),
  }));
}

/** The limit one value passes by itself: a text, the rows of a table or the points of a series. */
function passedBy(ahead: Ahead): ViewProblem | undefined {
  const { value, path, key, role } = ahead;
  if (isString(value)) {
    // Characters, not UTF-16 units.
    const found = [...value].length;
    return found > VIEW_LIMITS.characters
      ? passed("characters", found, path)
      : undefined;
  }
  if (role === "component" && isObject(value) && value["type"] === "table") {
    const rows = value["rows"];
    return Array.isArray(rows) && rows.length > VIEW_LIMITS.rows
      ? passed("rows", rows.length, `${path}.rows`)
      : undefined;
  }
  return Array.isArray(value) &&
    (key === "values" || key === "bins") &&
    value.length > VIEW_LIMITS.points
    ? passed("points", value.length, path)
    : undefined;
}

/** Every limit passed inside the view. It keeps its own list, so no depth can exhaust the stack. */
function passedInside(view: unknown): ViewProblem[] {
  const problems: ViewProblem[] = [];
  const ahead: Ahead[] = [
    { value: view, path: "", key: "", depth: 0, role: "view" },
  ];
  let components = 0;
  let deepest = 0;
  let firstOver = "";
  let firstBelow = "";
  for (let now = ahead.pop(); now !== undefined; now = ahead.pop()) {
    if (now.role === "component") {
      components += 1;
      deepest = Math.max(deepest, now.depth);
      if (components === VIEW_LIMITS.components + 1) firstOver = now.path;
      if (now.depth > VIEW_LIMITS.depth) firstBelow ||= now.path;
    }
    const problem = passedBy(now);
    if (problem !== undefined) problems.push(problem);
    for (const next of insideOf(now).toReversed()) ahead.push(next);
  }
  if (firstOver !== "")
    problems.push(passed("components", components, firstOver));
  if (firstBelow !== "") problems.push(passed("depth", deepest, firstBelow));
  return problems;
}

function limitProblems(view: unknown): ViewProblem[] {
  const inside = passedInside(view);
  let bytes: number;
  try {
    bytes = new TextEncoder().encode(JSON.stringify(view)).length;
  } catch {
    // Writing it exhausts the stack. Nothing that deep is in the schema.
    return inside.length > 0
      ? inside
      : [{ path: WHOLE, message: "is nested too deeply to be read" }];
  }
  return bytes > VIEW_LIMITS.bytes
    ? [passed("bytes", bytes, WHOLE), ...inside]
    : inside;
}

/** `["body", 0, "rows"]` as `body[0].rows`. */
function pathText(path: readonly PropertyKey[]): string {
  let text = "";
  for (const step of path) {
    if (Number.isInteger(step)) text += `[${String(step)}]`;
    else text += text === "" ? String(step) : `.${String(step)}`;
  }
  return text === "" ? WHOLE : text;
}

/** An issue of the schema; a field it does not have is named in the path, one problem for each. */
const problemsOf = (issue: z.core.$ZodIssue): ViewProblem[] =>
  issue.code === "unrecognized_keys"
    ? issue.keys.map((key) => ({
        path: pathText([...issue.path, key]),
        message: "is no field of the schema",
      }))
    : [{ path: pathText(issue.path), message: issue.message }];

export type CheckedView =
  | {
      readonly ok: true;
      readonly view: z.infer<typeof ViewSchema>;
      /** The components the set does not have. Each is drawn as a line that says so. */
      readonly missing: readonly {
        readonly path: string;
        readonly name: string;
      }[];
    }
  | { readonly ok: false; readonly problems: readonly ViewProblem[] };

/**
 * Checks a view given as parsed JSON. The limits come first; a view over one is refused whole, and
 * the schema is not read.
 */
export function checkView(given: unknown): CheckedView {
  const over = limitProblems(given);
  if (over.length > 0) return { ok: false, problems: over };
  const read = ViewSchema.safeParse(given);
  if (!read.success)
    return { ok: false, problems: read.error.issues.flatMap(problemsOf) };
  const missing = componentsOf(read.data.body).flatMap(([path, part]) =>
    part.type === "unknown" ? [{ path: pathText(path), name: part.name }] : [],
  );
  return { ok: true, view: read.data, missing };
}

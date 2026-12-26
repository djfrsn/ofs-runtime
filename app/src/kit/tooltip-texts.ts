/**
 * Finds what the tooltips of the page say, in its source: from each place that shows one back to the
 * strings that reach it, through the properties of components, constants, functions, objects and
 * lists. Components and functions are found by their name alone. What arrives with an answer of the
 * server is not in the source: it stands as `…`. Only a test uses this (`tooltip-words.test.ts`).
 */
import { type ESTree, parseSync, Visitor } from "vite";

/** A function, with what it gives back and, for one written in a call, that call. */
interface Func {
  readonly name: string;
  readonly params: readonly ESTree.Node[];
  readonly returns: Place[];
  readonly call: Place | undefined;
}

/** An expression, in its file and in the functions around it, the inmost last. */
interface Place {
  readonly file: string;
  readonly node: ESTree.Node;
  readonly within: readonly Func[];
}

/** What a component is given: by the property, `...` for a spread. */
interface Given {
  readonly prop: string;
  readonly value: Place;
}

/** What an expression may be: a text, an object, a list, or all that is given to a component. */
type Value =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "object"; readonly place: Place }
  | { readonly kind: "list"; readonly items: readonly Place[] }
  | { readonly kind: "props"; readonly of: string };

/** A text that a tooltip may show, and the line of the tooltip. */
export interface TooltipText {
  readonly at: string;
  readonly text: string;
}

const UNKNOWN = "…";

/** How many sentences a text has; what stands after the last full stop is one too. */
export const sentencesIn = (text: string) =>
  text
    .split(/[.!?]+(?=\s|$)|\n\n/)
    .filter((part) => /[\p{L}\p{N}…]/u.test(part)).length;

const nameOf = (node: ESTree.Node | null | undefined): string => {
  if (node?.type === "Identifier" || node?.type === "JSXIdentifier")
    return node.name;
  return node?.type === "Literal" ? String(node.value) : "";
};

const bare = (node: ESTree.Node) =>
  node.type === "AssignmentPattern" ? node.left : node;

/** The keys that lead from a value to the name a pattern gives a part of it; nothing without it. */
function pathTo(pattern: ESTree.Node, name: string): string[] | undefined {
  const inner = bare(pattern);
  if (nameOf(inner) === name) return [];
  if (inner.type !== "ObjectPattern") return undefined;
  for (const one of inner.properties) {
    if (one.type !== "Property") continue;
    const rest = pathTo(one.value, name);
    if (rest !== undefined) return [nameOf(one.key), ...rest];
  }
  return undefined;
}

/** The name of a method and what it is called on. */
const methodOf = ({ callee }: ESTree.CallExpression) =>
  callee.type === "MemberExpression"
    ? { method: nameOf(callee.property), on: callee.object }
    : undefined;

/** The properties with the words of the kit's tooltip, and with those of the browser's own. */
function wordsOf(element: string): readonly string[] {
  if (element === "Tooltip") return ["text", "note"];
  return /^[a-z]/.test(element) ? ["title"] : [];
}

/** What an attribute gives; nothing for one without a value. */
function givenBy(
  one: ESTree.JSXAttributeItem,
  at: (node: ESTree.Node) => Place,
): Given[] {
  if (one.type === "JSXSpreadAttribute")
    return [{ prop: "...", value: at(one.argument) }];
  const { value } = one;
  const node =
    value?.type === "JSXExpressionContainer" ? value.expression : value;
  return node ? [{ prop: nameOf(one.name), value: at(node) }] : [];
}

function listed<T>(map: Map<string, T[]>, key: string): T[] {
  const known = map.get(key) ?? [];
  map.set(key, known);
  return known;
}

/** What the source says, by the names it is found by. */
class Source {
  /** The declarations of each file: a pattern and its value. */
  readonly declared = new Map<
    string,
    { readonly pattern: ESTree.Node; readonly value: Place }[]
  >();
  readonly functions = new Map<string, Func[]>();
  readonly calls = new Map<string, Place[][]>();
  /** What each component is given, in every place it stands. */
  readonly given = new Map<string, Given[]>();
  /** Of each tooltip the parts of its words, one under the other. */
  readonly shown: Place[][] = [];

  read(file: string, source: string): void {
    const within: Func[] = [];
    const names = new Map<ESTree.Node, string>();
    const calls = new Map<ESTree.Node, Place>();
    const at = (node: ESTree.Node): Place => ({
      file,
      node,
      within: [...within],
    });
    const enter = (node: ESTree.Function | ESTree.ArrowFunctionExpression) => {
      const name = names.get(node) ?? nameOf(node.id);
      const func: Func = {
        name,
        params: node.params,
        returns: [],
        call: calls.get(node),
      };
      within.push(func);
      listed(this.functions, name).push(func);
      if (node.body && node.body.type !== "BlockStatement")
        func.returns.push(at(node.body));
    };
    const leave = () => {
      within.pop();
    };
    new Visitor({
      FunctionDeclaration: enter,
      "FunctionDeclaration:exit": leave,
      FunctionExpression: enter,
      "FunctionExpression:exit": leave,
      ArrowFunctionExpression: enter,
      "ArrowFunctionExpression:exit": leave,
      ReturnStatement({ argument }) {
        if (argument) within.at(-1)?.returns.push(at(argument));
      },
      VariableDeclarator: ({ id, init }) => {
        if (!init) return;
        names.set(init, nameOf(id));
        listed(this.declared, file).push({ pattern: id, value: at(init) });
      },
      CallExpression: (node) => {
        for (const one of node.arguments) calls.set(one, at(node));
        const name = nameOf(node.callee);
        if (name !== "") listed(this.calls, name).push(node.arguments.map(at));
      },
      JSXOpeningElement: ({ name, attributes }) => {
        const element = nameOf(name);
        const given = attributes.flatMap((one) => givenBy(one, at));
        listed(this.given, element).push(...given);
        const words = given.filter(({ prop }) =>
          wordsOf(element).includes(prop),
        );
        if (words.length > 0) this.shown.push(words.map(({ value }) => value));
      },
    }).visit(parseSync(file, source).program);
  }
}

/** Methods that give back a list of the same items, and those that give one of them. */
const SAME = new Set(["filter", "slice", "toSorted", "toReversed", "concat"]);
const ONE = new Set(["find", "findLast", "at"]);

const textsOf = (values: readonly Value[]) =>
  values.flatMap((one) => (one.kind === "text" ? [one.text] : []));

/** The parts one after the other, of each the text with the most sentences. */
function joined(parts: readonly (readonly string[])[], by: string): Value[] {
  const longest = parts.map(
    (texts) =>
      texts.toSorted((a, b) => sentencesIn(b) - sentencesIn(a))[0] ?? UNKNOWN,
  );
  return [{ kind: "text", text: longest.join(by) }];
}

class Reader {
  readonly #source: Source;
  readonly #found = new Map<ESTree.Node, Value[]>();
  /** The same for a property of an object or of what a component is given. */
  readonly #parts = new Map<string, Value[]>();

  constructor(source: Source) {
    this.#source = source;
  }

  /** What a tooltip may say; one of several parts says them all. */
  words(parts: readonly Place[]): string[] {
    const [first] = parts;
    return first !== undefined && parts.length === 1
      ? this.#texts(first)
      : textsOf(this.#together(parts, "\n\n"));
  }

  /** What was found before; empty while it is looked for, so that a circle ends. */
  #once<K>(known: Map<K, Value[]>, key: K, find: () => Value[]): Value[] {
    const before = known.get(key);
    if (before !== undefined) return before;
    known.set(key, []);
    const found = [...new Set(find())];
    known.set(key, found);
    return found;
  }

  #of(place: Place): Value[] {
    return this.#once(this.#found, place.node, () => this.#read(place));
  }

  #all(places: readonly Place[]): Value[] {
    return places.flatMap((one) => this.#of(one));
  }

  #together(parts: readonly Place[], by: string): Value[] {
    return joined(
      parts.map((one) => this.#texts(one)),
      by,
    );
  }

  #texts(place: Place): string[] {
    return textsOf(this.#of(place));
  }

  #read(place: Place): Value[] {
    const { node } = place;
    const to = (next: ESTree.Node): Place => ({ ...place, node: next });
    switch (node.type) {
      case "ConditionalExpression":
        return this.#all([to(node.consequent), to(node.alternate)]);
      case "LogicalExpression":
        return this.#all([to(node.left), to(node.right)]);
      case "TSAsExpression":
      case "TSSatisfiesExpression":
      case "ParenthesizedExpression":
      case "ChainExpression":
        return this.#of(to(node.expression));
      case "SpreadElement":
        return this.#items(this.#of(to(node.argument)));
      case "Identifier":
        return this.#named(place, node.name);
      case "MemberExpression": {
        const from = this.#of(to(node.object));
        return node.computed
          ? [...this.#items(from), ...this.#anyOf(from)]
          : this.#part(from, nameOf(node.property));
      }
      case "CallExpression":
        return this.#called(place, node);
      default:
        return this.#written(place);
    }
  }

  /** What is written out in its place: a text, an object or a list. */
  #written(place: Place): Value[] {
    const { node } = place;
    const to = (next: ESTree.Node): Place => ({ ...place, node: next });
    switch (node.type) {
      case "Literal":
        return node.value === nameOf(node)
          ? [{ kind: "text", text: node.value }]
          : [];
      case "TemplateLiteral":
        return joined(
          node.quasis.flatMap(({ value }, index) => {
            const next = node.expressions[index];
            const text = value.cooked ?? "";
            return next === undefined
              ? [[text]]
              : [[text], this.#texts(to(next))];
          }),
          "",
        );
      case "BinaryExpression":
        return node.operator === "+"
          ? this.#together([to(node.left), to(node.right)], "")
          : [];
      case "ObjectExpression":
        return [{ kind: "object", place }];
      case "ArrayExpression": {
        const items = node.elements.filter((one) => one !== null).map(to);
        return [{ kind: "list", items }];
      }
      default:
        return [];
    }
  }

  #items(from: readonly Value[]): Value[] {
    return from.flatMap((one) =>
      one.kind === "list" ? this.#all(one.items) : [],
    );
  }

  /** Every value of an object whose key is not written out: `WORDS[state]`. */
  #anyOf(from: readonly Value[]): Value[] {
    return from.flatMap((one) =>
      one.kind === "object" && one.place.node.type === "ObjectExpression"
        ? one.place.node.properties.flatMap((part) =>
            part.type === "Property"
              ? this.#of({ ...one.place, node: part.value })
              : [],
          )
        : [],
    );
  }

  #part(from: readonly Value[], key: string): Value[] {
    return from.flatMap((one) => {
      if (one.kind === "props")
        return this.#once(this.#parts, `${one.of} ${key}`, () =>
          (this.#source.given.get(one.of) ?? []).flatMap(({ prop, value }) => {
            if (prop === key) return this.#of(value);
            return prop === "..." ? this.#part(this.#of(value), key) : [];
          }),
        );
      if (one.kind !== "object") return [];
      const { file, node } = one.place;
      return this.#once(this.#parts, `${file} ${node.start} ${key}`, () =>
        this.#partOf(one.place, key),
      );
    });
  }

  #partOf(place: Place, key: string): Value[] {
    if (place.node.type !== "ObjectExpression") return [];
    return place.node.properties.flatMap((part) => {
      if (part.type !== "Property")
        return this.#part(this.#of({ ...place, node: part.argument }), key);
      return nameOf(part.key) === key
        ? this.#of({ ...place, node: part.value })
        : [];
    });
  }

  #called(place: Place, node: ESTree.CallExpression): Value[] {
    const on = methodOf(node);
    if (on === undefined)
      return (this.#source.functions.get(nameOf(node.callee)) ?? []).flatMap(
        ({ returns }) => this.#all(returns),
      );
    const from = this.#of({ ...place, node: on.on });
    if (SAME.has(on.method)) return from;
    if (ONE.has(on.method)) return this.#items(from);
    if (on.method === "join") {
      const by = nameOf(node.arguments[0]);
      return from.flatMap((one) =>
        one.kind === "list" ? this.#together(one.items, by) : [],
      );
    }
    if (on.method !== "map" && on.method !== "flatMap") return [];
    const items = [...this.#source.functions.values()]
      .flat()
      .filter(({ call }) => call?.node === node)
      .flatMap(({ returns }) => returns);
    return [{ kind: "list", items }];
  }

  #named(place: Place, name: string): Value[] {
    for (const func of place.within.toReversed())
      for (const [index, param] of func.params.entries()) {
        const path = pathTo(param, name);
        if (path !== undefined)
          return this.#along(this.#argument(func, index), path);
      }
    const near = (this.#source.declared.get(place.file) ?? []).filter(
      ({ pattern }) => pathTo(pattern, name),
    );
    const all =
      near.length > 0
        ? near
        : [...this.#source.declared.values()]
            .flat()
            .filter(
              ({ pattern, value }) =>
                value.within.length === 0 && nameOf(pattern) === name,
            );
    return all.flatMap(({ pattern, value }) =>
      this.#along(this.#of(value), pathTo(pattern, name) ?? []),
    );
  }

  #along(from: Value[], path: readonly string[]): Value[] {
    return path.reduce((found, key) => this.#part(found, key), from);
  }

  /** What a function is given at a place: by its calls, or an item of the list it is run over. */
  #argument({ call, name }: Func, index: number): Value[] {
    if (call?.node.type === "CallExpression") {
      const on = methodOf(call.node);
      return on === undefined || index > 0
        ? []
        : this.#items(this.#of({ ...call, node: on.on }));
    }
    if (/^[A-Z]/.test(name)) return [{ kind: "props", of: name }];
    return (this.#source.calls.get(name) ?? []).flatMap((given) => {
      const one = given[index];
      return one === undefined ? [] : this.#of(one);
    });
  }
}

/** Every text of the page's tooltips, from its files by their paths. */
export function tooltipTexts(
  files: ReadonlyMap<string, string>,
): TooltipText[] {
  const source = new Source();
  for (const [file, text] of files) source.read(file, text);
  const reader = new Reader(source);
  return source.shown.flatMap((parts) => {
    const [first] = parts;
    if (first === undefined) return [];
    const before = files.get(first.file)?.slice(0, first.node.start) ?? "";
    const at = `${first.file}:${before.split("\n").length}`;
    return [...new Set(reader.words(parts))].map((text) => ({ at, text }));
  });
}

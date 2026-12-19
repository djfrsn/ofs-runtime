/**
 * Prompt parameters of shared components (§4.1, §5.2, §5.3).
 *
 * A component prompt declares its parameters with line-start tags (leading whitespace
 * allowed, so a tag can sit under a list item; each opening and closing tag on its own
 * line):
 *
 *   <slot name="x" description=".."/>                      optional text, empty by default
 *   <slot name="x" description="..">                       text with a default
 *   <default>
 *   default text
 *   </default>
 *   </slot>
 *   <choice name="y" default="a" description="..">         selectable behaviour
 *   <when value="a" description="..">
 *   text for a
 *   </when>
 *   </choice>
 *
 * Tags inside fenced code blocks are text. Rendering removes every declaration tag.
 */
import type { Json } from "../model/types.js";
import { isObject, isString } from "../load/json.js";

type PromptNode = { kind: "text"; line: string } | SlotNode | ChoiceNode;

interface SlotNode {
  kind: "slot";
  name: string;
  description?: string;
  /** Indentation of the tag line, applied to supplied text. */
  indent: string;
  /** The `<default>` body; empty for a self-closing slot. */
  default: PromptNode[];
}

interface ChoiceArm {
  value: string;
  description?: string;
  body: PromptNode[];
}

interface ChoiceNode {
  kind: "choice";
  name: string;
  description?: string;
  default: string;
  arms: ChoiceArm[];
}

interface SlotDeclaration {
  kind: "slot";
  name: string;
  description?: string;
}

interface ChoiceDeclaration {
  kind: "choice";
  name: string;
  description?: string;
  /** Choice values in declaration order. */
  values: string[];
  default: string;
}

type ParamDeclaration = SlotDeclaration | ChoiceDeclaration;

export interface ParsedPrompt {
  nodes: PromptNode[];
  /** Every declared parameter by name (a name may be declared more than once with the same kind). */
  params: Map<string, ParamDeclaration>;
}

export class PromptSyntaxError extends Error {}

const TAG = /^(\s*)<(\/?)(slot|choice|when|default)\b([^>]*?)(\/?)>\s*$/;
const ATTR = /([A-Za-z_][\w-]*)\s*=\s*"([^"]*)"/g;
const FENCE = /^\s*(```|~~~)/;

function decodeEntities(value: string): string {
  return value.replace(
    /&(quot|amp|lt|gt|apos|#39);/g,
    (_, e: string) =>
      ({ quot: '"', amp: "&", lt: "<", gt: ">", apos: "'", "#39": "'" })[e] ??
      "",
  );
}

/** A tag's attributes by name; a repeated attribute keeps its last value. */
function attributes(raw: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of raw.matchAll(ATTR)) out.set(m[1]!, decodeEntities(m[2]!));
  return out;
}

interface Tag {
  indent: string;
  closing: boolean;
  name: "slot" | "choice" | "when" | "default";
  attrs: ReadonlyMap<string, string>;
  selfClosing: boolean;
}

function parseTag(line: string): Tag | undefined {
  const m = TAG.exec(line);
  if (!m) return undefined;
  return {
    indent: m[1]!,
    closing: m[2] === "/",
    name: m[3] as Tag["name"],
    attrs: attributes(m[4]!),
    selfClosing: m[5] === "/",
  };
}

/** Reads a prompt line by line; `i` is the index of the next line to read. */
class PromptParser {
  private readonly lines: string[];
  private i = 0;
  /** The marker of the code fence the reader is inside, if any. */
  private fence: string | undefined;
  /** Every declared parameter by name. */
  readonly params = new Map<string, ParamDeclaration>();

  constructor(text: string) {
    this.lines = text.split("\n");
  }

  private declare(decl: ParamDeclaration, line: number): void {
    const seen = this.params.get(decl.name);
    if (seen && seen.kind !== decl.kind)
      throw new PromptSyntaxError(
        `line ${line}: parameter "${decl.name}" is declared both as a slot and as a choice`,
      );
    if (
      seen?.kind === "choice" &&
      decl.kind === "choice" &&
      JSON.stringify(seen.values) !== JSON.stringify(decl.values)
    ) {
      throw new PromptSyntaxError(
        `line ${line}: choice "${decl.name}" is declared twice with different values`,
      );
    }
    if (!seen) this.params.set(decl.name, decl);
  }

  /** Whether `line` is text because it opens, closes or sits inside a code fence. */
  private inFence(line: string): boolean {
    const fenceMatch = FENCE.exec(line);
    if (this.fence !== undefined) {
      if (fenceMatch && fenceMatch[1] === this.fence) this.fence = undefined;
      return true;
    }
    if (fenceMatch) {
      this.fence = fenceMatch[1];
      return true;
    }
    return false;
  }

  /** Parses lines until the closing tag `until` (or the end of text when undefined). */
  block(until: Tag["name"] | undefined, openedAt: number): PromptNode[] {
    const nodes: PromptNode[] = [];
    for (
      let line = this.lines[this.i];
      line !== undefined;
      line = this.lines[this.i]
    ) {
      const lineNo = this.i + 1;
      const tag = this.inFence(line) ? undefined : parseTag(line);
      this.i++;
      if (!tag) {
        nodes.push({ kind: "text", line });
        continue;
      }
      if (tag.closing) {
        if (tag.name === until) return nodes;
        throw new PromptSyntaxError(
          `line ${lineNo}: unexpected </${tag.name}>`,
        );
      }
      if (tag.name === "slot") {
        nodes.push(this.slot(tag, lineNo));
        continue;
      }
      if (tag.name === "choice") {
        nodes.push(this.choice(tag, lineNo));
        continue;
      }
      throw new PromptSyntaxError(
        `line ${lineNo}: <${tag.name}> outside ${tag.name === "when" ? "<choice>" : "<slot>"}`,
      );
    }
    if (until !== undefined)
      throw new PromptSyntaxError(`line ${openedAt}: <${until}> is not closed`);
    return nodes;
  }

  /** A `<slot>` opened by `tag` on line `lineNo`, with its default body. */
  private slot(tag: Tag, lineNo: number): SlotNode {
    const name = tag.attrs.get("name");
    if (!name)
      throw new PromptSyntaxError(`line ${lineNo}: <slot> needs a name`);
    const slot: SlotNode = {
      kind: "slot",
      name,
      indent: tag.indent,
      default: [],
    };
    const description = tag.attrs.get("description");
    if (description !== undefined) slot.description = description;
    const declaration: SlotDeclaration = { kind: "slot", name };
    if (slot.description !== undefined)
      declaration.description = slot.description;
    this.declare(declaration, lineNo);
    if (!tag.selfClosing) slot.default = this.slotBody(lineNo);
    return slot;
  }

  /** The inside of `<slot>`: blank lines and at most one `<default>` block, then `</slot>`. */
  private slotBody(openedAt: number): PromptNode[] {
    let body: PromptNode[] = [];
    for (
      let line = this.lines[this.i];
      line !== undefined;
      line = this.lines[this.i]
    ) {
      const lineNo = this.i + 1;
      this.i++;
      if (line.trim() === "") continue;
      const tag = parseTag(line);
      if (tag?.name === "slot" && tag.closing) return body;
      if (tag?.name === "default" && !tag.closing && !tag.selfClosing) {
        body = this.block("default", lineNo);
        continue;
      }
      throw new PromptSyntaxError(
        `line ${lineNo}: only a <default> block may appear inside <slot>`,
      );
    }
    throw new PromptSyntaxError(`line ${openedAt}: <slot> is not closed`);
  }

  /** A `<choice>` opened by `tag` on line `openedAt`, up to its `</choice>`. */
  private choice(tag: Tag, openedAt: number): ChoiceNode {
    const name = tag.attrs.get("name");
    if (!name)
      throw new PromptSyntaxError(`line ${openedAt}: <choice> needs a name`);
    if (tag.selfClosing)
      throw new PromptSyntaxError(
        `line ${openedAt}: <choice> needs <when> arms`,
      );
    const node: ChoiceNode = {
      kind: "choice",
      name,
      default: tag.attrs.get("default") ?? "",
      arms: [],
    };
    const description = tag.attrs.get("description");
    if (description !== undefined) node.description = description;
    for (
      let line = this.lines[this.i];
      line !== undefined;
      line = this.lines[this.i]
    ) {
      const lineNo = this.i + 1;
      this.i++;
      if (line.trim() === "") continue;
      const inner = parseTag(line);
      if (inner?.name === "choice" && inner.closing) {
        this.closeChoice(node, openedAt);
        return node;
      }
      if (inner?.name === "when" && !inner.closing) {
        node.arms.push(this.whenArm(inner, lineNo));
        continue;
      }
      throw new PromptSyntaxError(
        `line ${lineNo}: only <when> arms may appear inside <choice>`,
      );
    }
    throw new PromptSyntaxError(`line ${openedAt}: <choice> is not closed`);
  }

  /** A `<when>` arm opened by `tag` on line `lineNo`, with its body. */
  private whenArm(tag: Tag, lineNo: number): ChoiceArm {
    const value = tag.attrs.get("value");
    if (value === undefined)
      throw new PromptSyntaxError(`line ${lineNo}: <when> needs a value`);
    const arm: ChoiceArm = {
      value,
      body: tag.selfClosing ? [] : this.block("when", lineNo),
    };
    const description = tag.attrs.get("description");
    if (description !== undefined) arm.description = description;
    return arm;
  }

  /** Checks a complete choice's arms and default, then declares it. */
  private closeChoice(node: ChoiceNode, openedAt: number): void {
    const { name } = node;
    const values = node.arms.map((a) => a.value);
    if (values.length === 0)
      throw new PromptSyntaxError(
        `line ${openedAt}: <choice name="${name}"> has no <when> arms`,
      );
    if (new Set(values).size !== values.length)
      throw new PromptSyntaxError(
        `line ${openedAt}: <choice name="${name}"> repeats a value`,
      );
    if (!values.includes(node.default))
      throw new PromptSyntaxError(
        `line ${openedAt}: the default "${node.default}" of choice "${name}" is not one of its values`,
      );
    const declaration: ChoiceDeclaration = {
      kind: "choice",
      name,
      values,
      default: node.default,
    };
    if (node.description !== undefined)
      declaration.description = node.description;
    this.declare(declaration, openedAt);
  }
}

/** Parses a prompt's parameter declarations. Throws `PromptSyntaxError` for malformed tags. */
export function parsePrompt(text: string): ParsedPrompt {
  const parser = new PromptParser(text);
  const nodes = parser.block(undefined, 0);
  return { nodes, params: parser.params };
}

/** A parameter value as authored: a string, or `{ text }`. */
export type ParamValue = string | { text: string };

export class ParamError extends Error {
  readonly code: "extends/unknown-parameter" | "extends/unsupported-value";
  /** The parameter name the error is about. */
  readonly param: string;

  constructor(
    code: "extends/unknown-parameter" | "extends/unsupported-value",
    message: string,
    param: string,
  ) {
    super(message);
    this.code = code;
    this.param = param;
  }
}

/** Reads an authored parameter value; `undefined` for a value of the wrong shape. */
function toParamValue(value: Json | undefined): ParamValue | undefined {
  if (isString(value)) return value;
  if (
    isObject(value) &&
    isString(value["text"]) &&
    Object.keys(value).length === 1
  )
    return { text: value["text"] };
  return undefined;
}

/** Checks one value against the declarations; throws `ParamError`. */
export function checkParam(
  parsed: ParsedPrompt,
  name: string,
  value: Json | undefined,
): ParamValue {
  const decl = parsed.params.get(name);
  if (!decl) {
    const known = [...parsed.params.keys()].toSorted();
    throw new ParamError(
      "extends/unknown-parameter",
      `unknown parameter ${JSON.stringify(name)}; ${known.length > 0 ? `declared parameters: ${known.join(", ")}` : "the prompt declares no parameters"}`,
      name,
    );
  }
  const v = toParamValue(value);
  if (v === undefined)
    throw new ParamError(
      "extends/unsupported-value",
      `parameter ${JSON.stringify(name)} takes a string or { text: "..." }`,
      name,
    );
  if (decl.kind === "choice") {
    if (!isString(v))
      throw new ParamError(
        "extends/unsupported-value",
        `parameter ${JSON.stringify(name)} is a choice; give one of its values as a string (${decl.values.join(", ")})`,
        name,
      );
    if (!decl.values.includes(v))
      throw new ParamError(
        "extends/unsupported-value",
        `${JSON.stringify(v)} is not a value of choice ${JSON.stringify(name)}; supported: ${decl.values.join(", ")}`,
        name,
      );
  }
  return v;
}

/** The lines of a slot's supplied text, indented like the slot's tag; none for empty text. */
function suppliedLines(text: string, indent: string): string[] {
  if (text === "") return [];
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\n+$/, "")
    .split("\n")
    .map((line) => (line === "" ? "" : indent + line));
}

function renderNodes(
  nodes: PromptNode[],
  values: ReadonlyMap<string, ParamValue>,
  out: string[],
): void {
  for (const node of nodes) {
    if (node.kind === "text") {
      out.push(node.line);
    } else if (node.kind === "slot") {
      const v = values.get(node.name);
      if (v === undefined) {
        renderNodes(node.default, values, out);
      } else {
        out.push(...suppliedLines(isString(v) ? v : v.text, node.indent));
      }
    } else {
      const v = values.get(node.name);
      const selected = isString(v) ? v : node.default;
      const arm = node.arms.find((a) => a.value === selected);
      if (arm) renderNodes(arm.body, values, out);
    }
  }
}

/**
 * Renders a prompt: slots take their value (or their default), choices their selected
 * arm (or the default arm); every declaration tag is removed. Runs of blank lines left
 * by removed tags collapse to one, and the text ends with one newline. Values must have
 * passed `checkParam`.
 */
export function renderPrompt(
  parsed: ParsedPrompt,
  values: ReadonlyMap<string, ParamValue>,
): string {
  const out: string[] = [];
  renderNodes(parsed.nodes, values, out);
  const text = out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
  return text === "" ? "" : `${text}\n`;
}

/** Checks every value of a `params` map and returns them by name; throws `ParamError`. */
export function checkParams(
  parsed: ParsedPrompt,
  params: Record<string, Json>,
): Map<string, ParamValue> {
  const values = new Map<string, ParamValue>();
  for (const [name, value] of Object.entries(params))
    values.set(name, checkParam(parsed, name, value));
  return values;
}

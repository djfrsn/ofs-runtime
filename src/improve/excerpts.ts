/**
 * The words a signal carries: excerpts cut to a length, reasons in a form that groups, and the
 * text of a check's output or a stage's accepted output. Pure functions (see `signals.ts`).
 */
import { scrubPaths } from "../model/commands.js";
import { fieldsOf, textOf } from "../numbers/payload.js";

const EXCERPT_LIMIT = 500;
/** Characters of the sending stage's accepted output given with a loop or a kickback. */
const OUTPUT_LIMIT = 1500;

export function clip(
  text: string | undefined,
  limit = EXCERPT_LIMIT,
): string | undefined {
  if (text === undefined) return undefined;
  const t = text.trim();
  if (t === "") return undefined;
  return t.length > limit ? `${t.slice(0, limit - 1)}…` : t;
}

/** Cuts `text` at `limit` characters with a marker that says how much was left out. */
export function cut(text: string, limit: number): string {
  return text.length > limit
    ? `${text.slice(0, limit)}… [cut: ${text.length - limit} more characters]`
    : text;
}

/**
 * A reason in a form that groups: lower case, the first line only, quoted parts and numbers
 * replaced, at most 80 characters. "check tests failed: `npm test` exited with 1" and the same
 * with exit 2 fall in one group.
 */
export function reasonClass(text: string): string {
  let t = (text.split("\n")[0] ?? "").toLowerCase();
  t = t.replace(/`[^`]*`|"[^"]*"|'[^']*'/g, "…");
  t = scrubPaths(t);
  t = t.replace(/\b[0-9a-f]{7,64}\b/g, "#").replace(/\d+(\.\d+)?/g, "#");
  t = t.replace(/\s+/g, " ").trim();
  if (t.length > 80) {
    const first80 = t.slice(0, 80);
    const space = first80.lastIndexOf(" ");
    t = `${space > 40 ? first80.slice(0, space) : first80}…`;
  }
  return t === "" ? "(no reason)" : t;
}

/** Accepted outputs as text for the proposing agent, cut at `OUTPUT_LIMIT`. */
export function outputsText(outputs: unknown): string | undefined {
  if (outputs === undefined) return undefined;
  const text =
    textOf(outputs) ?? JSON.stringify(outputs, null, 1).replace(/\n\s*/g, " ");
  return cut(text.trim(), OUTPUT_LIMIT);
}

function refText(ref: unknown): string | undefined {
  const text = textOf(fieldsOf(ref)["text"]);
  if (text !== undefined) return text;
  const excerpt = fieldsOf(ref)["excerpt"];
  const head = textOf(fieldsOf(excerpt)["head"]) ?? "";
  const tail = textOf(fieldsOf(excerpt)["tail"]) ?? "";
  const joined = tail === "" ? head : `${head}\n…\n${tail}`;
  return joined === "" ? undefined : joined;
}

/** The last part of a check's output (where the failure usually is). */
export function outputTail(ref: unknown): string | undefined {
  const text = refText(ref);
  if (text === undefined) return undefined;
  const t = text.trim();
  return t.length > 400 ? `…${t.slice(-399)}` : t;
}

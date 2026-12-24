/**
 * The words of code in their colours, for a part that draws code: which language a file is in, by
 * its name, and the highlighter once it is loaded. The colours are `syntax.css`.
 */
import { startTransition, useEffect, useState } from "react";

/** `added` and `removed` are lines of a diff that is itself the text (a `.diff` in a sample). */
export type SyntaxToken =
  | "key"
  | "string"
  | "comment"
  | "constant"
  | "strong"
  | "added"
  | "removed";

/** A stretch of a line of one colour. */
export interface SyntaxPiece {
  /** Where in the line it begins. */
  readonly from: number;
  readonly text: string;
  readonly token?: SyntaxToken | undefined;
}

export type Language =
  | "yaml"
  | "json"
  | "diff"
  | "shellscript"
  | "markdown"
  | "typescript";

/** JavaScript is read as TypeScript, which holds it. JSX is not in that grammar, so it is not here. */
const BY_ENDING = new Map<string, Language>([
  ["yaml", "yaml"],
  ["yml", "yaml"],
  ["json", "json"],
  ["sh", "shellscript"],
  ["bash", "shellscript"],
  ["zsh", "shellscript"],
  ["md", "markdown"],
  ["ts", "typescript"],
  ["mts", "typescript"],
  ["cts", "typescript"],
  ["js", "typescript"],
  ["mjs", "typescript"],
  ["cjs", "typescript"],
]);

/** The language of a file by the end of its name; undefined for one the highlighter does not have. */
export const languageOf = (name: string): Language | undefined =>
  BY_ENDING.get(/\.(\w+)$/.exec(name)?.[1]?.toLowerCase() ?? "");

type Highlight = (
  lines: readonly string[],
  language: Language,
) => readonly (readonly SyntaxPiece[])[];

/**
 * The highlighter, loaded when it is first `wanted`, and undefined until then: the text is drawn
 * plain first and takes its colours when this gives it. That drawing is a transition, so a long
 * change does not hold the page. Where it cannot be loaded, the text stays as it is.
 */
export function useHighlight(wanted: boolean): Highlight | undefined {
  const [loaded, setLoaded] = useState<{ readonly highlight: Highlight }>();
  useEffect(() => {
    if (!wanted) return undefined;
    let here = true;
    import("./highlighter.ts").then(
      ({ highlight }) => {
        if (here) startTransition(() => setLoaded({ highlight }));
      },
      () => undefined,
    );
    return () => {
      here = false;
    };
  }, [wanted]);
  return loaded?.highlight;
}

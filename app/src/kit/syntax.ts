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
  | "typescript"
  | "tsx";

/** JavaScript is read as TypeScript, which holds it, and so is JSX as TSX. */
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
  ["tsx", "tsx"],
  ["jsx", "tsx"],
]);

const LANGUAGES = [...new Set(BY_ENDING.values())];

/** The language of a file by the end of its name; undefined for one the highlighter does not have. */
export const languageOf = (name: string): Language | undefined =>
  BY_ENDING.get(/\.(\w+)$/.exec(name)?.[1]?.toLowerCase() ?? "");

type Highlight = (
  lines: readonly string[],
  language: Language,
) => readonly (readonly SyntaxPiece[])[] | undefined;

/**
 * The highlighter, loaded when there is a language to read, and undefined until then: the text is
 * drawn plain first and takes its colours when this gives it. That drawing is a transition, so a
 * long change does not hold the page. Where it cannot be loaded, the text stays as it is.
 */
export function useHighlight(
  languages: readonly Language[],
): Highlight | undefined {
  const [loaded, setLoaded] = useState<{ readonly highlight: Highlight }>();
  const wanted = [...new Set(languages)].toSorted().join(" ");
  useEffect(() => {
    if (wanted === "") return undefined;
    let here = true;
    const begin = async () => {
      const { highlight, load } = await import("./highlighter.ts");
      await load(LANGUAGES.filter((name) => wanted.split(" ").includes(name)));
      if (!here) return;
      // A function of its own each time: what it can read has changed, so the text is read again.
      const read: Highlight = (lines, language) => highlight(lines, language);
      startTransition(() => setLoaded({ highlight: read }));
    };
    begin().catch(() => undefined);
    return () => {
      here = false;
    };
  }, [wanted]);
  return wanted === "" ? undefined : loaded?.highlight;
}

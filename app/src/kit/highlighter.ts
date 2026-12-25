/**
 * The one highlighter of the control room: Shiki, with the languages a factory and its scripts are
 * written in, and the common ones of the projects it works on. Two of Shiki's defaults cannot run under the page's policy, so neither is used: the
 * regular expressions run in its JavaScript engine and not in WebAssembly, and what it finds is
 * given as pieces of text for React to draw (their colours: `syntax.css`) and not as markup.
 *
 * It is large. A part of the kit loads it with `useHighlight` (`syntax.ts`), after its text is drawn.
 */
import {
  createCssVariablesTheme,
  createHighlighterCoreSync,
  type LanguageRegistration,
} from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import diff from "shiki/langs/diff.mjs";
import json from "shiki/langs/json.mjs";
import markdown from "shiki/langs/markdown.mjs";
import shell from "shiki/langs/shellscript.mjs";
import typescript from "shiki/langs/typescript.mjs";
import yaml from "shiki/langs/yaml.mjs";
import type { Language, SyntaxPiece, SyntaxToken } from "./syntax.ts";

const highlighter = createHighlighterCoreSync({
  engine: createJavaScriptRegexEngine(),
  themes: [createCssVariablesTheme()],
  langs: [yaml, json, diff, shell, markdown, typescript],
});

type Grammar = { readonly default: LanguageRegistration[] };

/** The languages that are not in this file: the grammar of each is a file of its own. */
const APART = {
  c: () => import("shiki/langs/c.mjs"),
  cpp: () => import("shiki/langs/cpp.mjs"),
  csharp: () => import("shiki/langs/csharp.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  dart: () => import("shiki/langs/dart.mjs"),
  docker: () => import("shiki/langs/docker.mjs"),
  elixir: () => import("shiki/langs/elixir.mjs"),
  go: () => import("shiki/langs/go.mjs"),
  graphql: () => import("shiki/langs/graphql.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  java: () => import("shiki/langs/java.mjs"),
  kotlin: () => import("shiki/langs/kotlin.mjs"),
  lua: () => import("shiki/langs/lua.mjs"),
  make: () => import("shiki/langs/make.mjs"),
  php: () => import("shiki/langs/php.mjs"),
  powershell: () => import("shiki/langs/powershell.mjs"),
  proto: () => import("shiki/langs/proto.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  razor: () => import("shiki/langs/razor.mjs"),
  ruby: () => import("shiki/langs/ruby.mjs"),
  rust: () => import("shiki/langs/rust.mjs"),
  scala: () => import("shiki/langs/scala.mjs"),
  scss: () => import("shiki/langs/scss.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  svelte: () => import("shiki/langs/svelte.mjs"),
  swift: () => import("shiki/langs/swift.mjs"),
  terraform: () => import("shiki/langs/terraform.mjs"),
  toml: () => import("shiki/langs/toml.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  vue: () => import("shiki/langs/vue.mjs"),
  xml: () => import("shiki/langs/xml.mjs"),
} satisfies Partial<Record<Language, () => Promise<Grammar>>>;

const isApart = (name: Language): name is keyof typeof APART => name in APART;

/**
 * Makes sure the grammars of `languages` are here. One that is apart comes only where a file of
 * it is shown. Without it, for lack of a connection, the others still have their colours.
 */
export async function load(languages: readonly Language[]): Promise<void> {
  const here = highlighter.getLoadedLanguages();
  await Promise.all(
    languages
      .filter(isApart)
      .filter((name) => !here.includes(name))
      .map(async (name) => {
        try {
          const { default: grammar } = await APART[name]();
          highlighter.loadLanguageSync(grammar);
        } catch {
          // Its files stay plain: `highlight` says so.
        }
      }),
  );
}

/**
 * A line this long or longer is drawn plain, and the lines after it go on as if it were not there.
 * It is no line a person wrote (a minified file, data on one line): the time a grammar takes over
 * one grows faster than its length, and its thousands of pieces would tell a reader nothing.
 */
export const LONGEST_LINE = 1000;

/** What the names of Shiki's CSS variable theme are here. What is not named is plain text. */
const TOKENS = new Map<string, SyntaxToken>([
  ["keyword", "key"],
  ["function", "key"],
  ["link", "key"],
  ["changed", "key"],
  ["string", "string"],
  ["string-expression", "string"],
  ["comment", "comment"],
  ["constant", "constant"],
  ["inserted", "added"],
  ["deleted", "removed"],
]);

/** Bold, in the bits Shiki gives a token's style in. */
const BOLD = 2;

function tokenOf(color = "", style = 0): SyntaxToken | undefined {
  const [, name = ""] = /^var\(--shiki-token-([\w-]+)\)$/.exec(color) ?? [];
  // Only Markdown has bold words with no colour of their own: a heading, and what is `**strong**`.
  return TOKENS.get(name) ?? (style === BOLD ? "strong" : undefined);
}

/**
 * Each of `lines`, read as one text in `language`, as its pieces. The pieces of a line are the line
 * as it was given, to the letter: what the grammar left out (a carriage return) is added back.
 * Undefined for a language whose grammar is not here.
 */
export function highlight(
  lines: readonly string[],
  language: Language,
): SyntaxPiece[][] | undefined {
  if (!highlighter.getLoadedLanguages().includes(language)) return undefined;
  const read = highlighter.codeToTokensBase(lines.join("\n"), {
    lang: language,
    theme: "css-variables",
    tokenizeMaxLineLength: LONGEST_LINE,
    // No clock. Shiki stops within a line after half a second, and the first line of a language
    // also pays for its grammar: on a busy machine a comment never closed, and coloured the rest.
    tokenizeTimeLimit: 0,
  });
  return lines.map((line, at) => {
    const pieces: SyntaxPiece[] = [];
    let from = 0;
    const push = (text: string, token?: SyntaxToken) => {
      const last = pieces.at(-1);
      if (last !== undefined && last.token === token)
        pieces[pieces.length - 1] = { ...last, text: last.text + text };
      else if (text !== "") pieces.push({ from, text, token });
      from += text.length;
    };
    for (const { content, color, fontStyle } of read[at] ?? [])
      push(content, tokenOf(color, fontStyle));
    push(line.slice(from));
    return pieces;
  });
}

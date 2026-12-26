/**
 * What in a script or in the arguments of a program may delete or write something: patterns over
 * its text, for the rule against destructive commands (`permissions-targets.ts`). Nothing is read as
 * the language it is written in.
 */

const WORDS =
  "\\b(?:rm|rmdir|unlink|mv|dd|shred|truncate|chmod|chown)\\b|\\bgit\\b.*\\bclean\\b|\\bmkfs|-delete\\b";
export const DESTRUCTIVE = new RegExp(WORDS);
export const OR_REDIRECT = new RegExp(`${WORDS}|>`);
/** Languages whose scripts were never held by this rule: a `>` in one is an operator of theirs. */
export const LANGUAGE = /^(?:node|deno|bun|tsx|python[\d.]*)$/;
/** In a script of `sed` or `awk`: a file it writes, or a command it runs. */
export const SED_WRITES = new RegExp(
  `${WORDS}|[wW]\\s+(?:[/~$]|\\S*\\.\\.)|(?:^|[/;{}])[gpI\\d]*w[/~]|[\\d$;{}/]\\s*e\\s`,
);
/** `w file` of `sed`: a file without a folder lies where `sed` runs. */
export const SED_FILE = /[^\w-][gpIiMm\d]*[wW]\s/;
export const AWK_RUNS = new RegExp(
  `${WORDS}|\\bsystem\\b|\\bgetline\\b|\\binplace\\b`,
);
/** `print … > file` and `print … | command` of `awk`, up to the end of the statement. */
const AWK_PRINTS = /\bprintf?\b[^;}\n]*[>|]/;
/** The same when it is not known where a string ends, and a redirect to a path outside. */
const AWK_MAY_PRINT = /\bprintf?\b[\s\S]*[>|]/;
const AWK_PRINTS_OUTSIDE = /\bprintf?\b[\s\S]*>\s*\\?"(?:[/~]|\.\.)/;
/** A string of `awk`, or an expression where no division can stand. */
const AWK_TEXT =
  /"(?:\\.|[^"\\\n])*"|(?<=(?:^|[(,~=!&|{};\n]|\bprint)\s*)\/(?:\\.|\[[^\]\n]*\]|[^/\\\n[])+\//g;

/** Whether an argument of `awk` may be a script that writes: what its strings hold ends no statement. */
export function awkWrites(argument: string): boolean {
  if (AWK_PRINTS_OUTSIDE.test(argument)) return true;
  // In a shell's double quotes the quotes of the script have a backslash, the first one too.
  const script = /^[^"]*\\"/.test(argument)
    ? argument.replaceAll('\\"', '"')
    : argument;
  const code = script
    .replace(/(,|&&|\|\||\\)[ \t]*\n/g, "$1 ")
    .replace(AWK_TEXT, " ");
  return (code.includes('"') ? AWK_MAY_PRINT : AWK_PRINTS).test(code);
}

/**
 * A redirect in a string of a script: a `>` with a path outside, a variable or the rest of a string
 * after it. The `>` of a comparison and of a tag seldom has one, and is then none.
 */
const SCRIPT_WRITES =
  />[>|&!]?[ \t]*["'`]?(?:[/~]|\\?\$|\.\.|[\w./-]+\/\.\.\/)|[ \t\d]>{1,2}[ \t]*["'`]?[ \t]*[{%+,]/;
/** A script that says in which folder a process runs: any `>` may then write there. */
const SCRIPT_MOVES = /\b(?:cd|chdir|pushd|cwd)\b(?!\()|\bchdir\(/;

/** The arrow of a function, `(a, b) =>` or `map(a =>`: in a shell either is an error, no redirect. */
const ARROW =
  /(?:(?<![$<>=])\([\w$,\s:{}[\].?|]*\)|(?<=\w)\(\s*[\w$]+)\s*[=-]>/g;
/**
 * Any other `=>`, with the `>` of a type before it (`Promise<void> =>`), but in a string that starts
 * with a word, as `"echo a => b"` does. The bounds keep a very long line quick to read.
 */
const BARE_ARROW =
  /(?<=[\w$\])}>]\s{0,9})(?<!["'`][ \t]{0,9}[\w./$][^"'`\n]{0,400})>?\s{0,9}=>/g;

const withoutArrows = (script: string) =>
  script.replace(ARROW, "").replace(BARE_ARROW, "");

/** Whether a script has a `>` that may be a redirect: one before a parenthesis or a `;` is none. */
export const mayRedirect = (script: string) =>
  />(?!\s*[();])/.test(withoutArrows(script));

/** Whether a script that starts processes may delete something, or write outside. */
export const mayDestroy = (script: string) =>
  DESTRUCTIVE.test(script) ||
  SCRIPT_WRITES.test(withoutArrows(script)) ||
  (SCRIPT_MOVES.test(script) && mayRedirect(script));

/** In a script of `perl` or `ruby`: a file it opens, or a command it runs. */
export const PERL_WRITES = new RegExp(
  `${WORDS}|(?:\\b(?:open|system|exec|qx|write)\\b|\`)[\\s\\S]*>`,
);

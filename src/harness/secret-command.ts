/**
 * Whether a command line prints a secret file (docs/harness.md, "What came back"), judged by its
 * words: a word of the form of one counts, unless its place says that it is something else, such as
 * the word a search looks for or a filter of `jq`. A script that prints one is not noticed.
 */
import { basename } from "node:path";
import { commandWords } from "./permissions-state.js";
import { isSecretFile } from "./secret-text.js";

/** An option that gives a program its environment, and prints none of it by itself. */
const ENV_FILE = /--env-file(?:-if-exists)?(?:=|\s+)\S+/g;
/** What prints the values such an option gave, somewhere in the line. */
const PRINTS_ENV: readonly RegExp[] = [
  /\bcompose\b[^;&|\n]*\s(?:config|convert)(?![\w./-])/,
  /(?:^|[\s;&|('"])(?:printenv\b|(?:env|set|export -p)\s*(?:$|[;&|)'"\n>]))/,
  /\b(?:echo|printf)\b[^;&|\n]*\$/,
  /\b(?:process\.env|os\.environ|import\.meta\.env)\b/,
  /\bdocker\b[^;&|\n]*\sinspect\b/,
];

const READERS = new Set(
  "cat bat batcat less more head tail tac nl sed awk gawk cut sort uniq strings xxd od hexdump base64 column paste diff type gc Get-Content".split(
    " ",
  ),
);
const SEARCHES = new Set("grep egrep fgrep zgrep ugrep rg ag ack".split(" "));
/** Options of a search that take the next word, which is no pattern then. */
const SEARCH_VALUE =
  /^(?:-[A-Za-z]*[ABCmgtTdDj]|--(?:include|exclude|exclude-dir|glob|iglob|type|type-not|max-count|max-depth|context|after-context|before-context))$/;
const PATTERN_OPTION = /^(?:-[A-Za-z]*e|--regexp)$/;
/** The pattern is in the option itself, or in a file: no other word is one. */
const PATTERN_GIVEN = /^(?:--regexp=|--file(?:=|$)|-[^-ABCmgtTdDjef]*(?:e.|f))/;
/** They read a file by a filter that is written like a path: `.tls.key`. */
const FILTERS = new Set("jq yq gojq jaq fx dasel".split(" "));
const FILTER_OPTION = /^(?:-q|--jq|--query|--template)$/;
/** They name a file, change it or speak of it, and print nothing that is in it. */
const NAMES_ONLY = new Set(
  "ls echo printf find stat test [ rm mv cp chmod touch mkdir git cd".split(
    " ",
  ),
);
const SHELLS = new Set("sh bash zsh dash ksh fish eval ssh".split(" "));

/** A word as the shell reads it: quoted parts are one with what they touch. A quote without an end is a character. */
const TOKENS =
  /#[^\n]*|[;&|()`\n<>]|(?:'[^']*'|"(?:\\[\s\S]|[^"\\])*"|\\[\s\S]|[^\s;&|()<>`'"\\]|['"\\])+/g;

/** One command of a line, its words with their quotes; `<` and `>` are words of it. */
type Command = string[];

function commandsOf(line: string): Command[] {
  const commands: Command[] = [[]];
  for (const [token] of line.matchAll(TOKENS)) {
    if (token.startsWith("#")) continue;
    if (/^[;&|()`\n]$/.test(token)) commands.push([]);
    else commands.at(-1)?.push(token);
  }
  return commands.filter((words) => words.length > 0);
}

const unquoted = (token: string): string =>
  token.replace(/^(['"])([\s\S]*)\1$/, "$2");

/** Where the words are that a search looks for; none for a command that is no search. */
function patternsAt(words: Command): number[] {
  const search = words.findIndex((word) => SEARCHES.has(basename(word)));
  if (search < 0) return [];
  const after = words.map((_, at) => at).slice(search + 1);
  const named = after.filter((at) => PATTERN_OPTION.test(words[at - 1] ?? ""));
  if (named.length > 0 || words.some((word) => PATTERN_GIVEN.test(word)))
    return named;
  return after
    .filter(
      (at) =>
        !words[at]?.startsWith("-") && !SEARCH_VALUE.test(words[at - 1] ?? ""),
    )
    .slice(0, 1);
}

/** Whether the command went into a folder where a program keeps its own files, as `~/.aws`; undefined when it went nowhere. */
function wentHidden([program = "", ...rest]: Command): boolean | undefined {
  if (!/^(?:cd|pushd|Set-Location)$/.test(program)) return undefined;
  const folder = unquoted(rest.find((word) => !word.startsWith("-")) ?? "");
  return /(?:^|[/\\])\.[^./\\][^/\\]*[/\\]?$/.test(folder);
}

/** A command as its words are judged. */
interface Place {
  words: Command;
  programs: string[];
  /** It runs in a folder where a program keeps its own files. */
  hidden: boolean;
}

const has = (programs: string[], of: ReadonlySet<string>): boolean =>
  programs.some((program) => of.has(program));

/** Whether a bare `credentials` is the file and not a word like any other. */
const readsBare = ({ words, programs, hidden }: Place, at: number): boolean =>
  has(programs, READERS) ||
  has(programs, SEARCHES) ||
  words[at - 1] === "<" ||
  (hidden && !NAMES_ONLY.has(programs[0] ?? ""));

/** Whether a word like `.tls.key` is a path inside of data and not a file. */
const isFilter = (
  { words, programs }: Place,
  at: number,
  word: string,
): boolean =>
  has(programs, FILTERS) ||
  FILTER_OPTION.test(words[at - 1] ?? "") ||
  // Inside of a longer text it is code or prose.
  unquoted(words[at] ?? "") !== word;

function isFileHere(place: Place, at: number, word: string): boolean {
  if (word.endsWith("/")) return false;
  if (word === "credentials") return readsBare(place, at);
  if (/^\.(?:[^/]+\.)?key$/.test(word)) return !isFilter(place, at, word);
  return isSecretFile(word);
}

/** The command lines inside of a word: what a shell is given to run, and `$( … )` in a text. */
function linesWithin({ words, programs }: Place, at: number): string[] {
  const token = words[at] ?? "";
  if (!/^['"]/.test(token)) return [];
  if (has(programs, SHELLS)) return [unquoted(token)];
  return token.startsWith("'")
    ? []
    : [...token.matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)].map(
        ([, inside, ticked]) => inside ?? ticked ?? "",
      );
}

function printsSecret(line: string): boolean {
  let hidden = false;
  return commandsOf(line).some((words) => {
    hidden = wentHidden(words) ?? hidden;
    const place: Place = {
      words,
      programs: words.map((word) => basename(unquoted(word))),
      hidden,
    };
    const patterns = patternsAt(words);
    return words.some(
      (token, at) =>
        !patterns.includes(at) &&
        (commandWords(token).some((word) =>
          isFileHere(place, at, word.replace(/\*+$/, "")),
        ) ||
          linesWithin(place, at).some(printsSecret)),
    );
  });
}

/** Whether a command line names a secret file in one of its words, by a pattern too (`.env*`). */
export function namesSecretFile(given: string): boolean {
  // A line that goes on in the next one is one line.
  const command = given.replace(/\\\r?\n/g, " ");
  const without = command.replace(ENV_FILE, "");
  const prints =
    without !== command && PRINTS_ENV.some((form) => form.test(command));
  return printsSecret(prints ? command : without);
}

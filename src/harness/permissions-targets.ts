/**
 * What a command line writes, moves or deletes, and whether that is outside the workspace: the rule
 * against destructive commands judges each simple command by its own files (docs/harness.md, "What a
 * command changes").
 *
 * It is not a shell. A line it does not understand is decided as a whole, by the pattern of the rule
 * and any path in it, and so is a command that names a destructive word or a redirect in its
 * arguments and is not known to take them as text. What a script does is not read.
 */
import path from "node:path";
import type { SimpleCommand, Word } from "./permissions-line.js";
import { commandPaths, locate } from "./permissions-paths.js";
import {
  isLiteral,
  type Misplaced,
  MOVES,
  Places,
  unfold,
} from "./permissions-place.js";
import {
  AWK_RUNS,
  awkWrites,
  DESTRUCTIVE,
  LANGUAGE,
  mayDestroy,
  mayRedirect,
  OR_REDIRECT,
  PERL_WRITES,
  SED_FILE,
  SED_WRITES,
} from "./permissions-scripts.js";
import {
  baseName,
  programOf,
  readLine,
  RUNS_PROGRAM,
  SEARCHERS,
} from "./permissions-text.js";
import type { PermissionQuery } from "./permissions.js";

const bare = (value: string): Word => ({ value, quoted: [] });

// ---------------------------------------------------------------------------
// The files a command is given
// ---------------------------------------------------------------------------

/** The value written in one word with its option: `--to=x`, `-C/x`, `-tx`. */
function glued(option: string): Word[] {
  const value =
    /^--?[\w-]+=([\s\S]+)$/.exec(option)?.[1] ??
    /^-\w*?([/~$.][\s\S]*)$/.exec(option)?.[1] ??
    /^-t([\s\S]+)$/.exec(option)?.[1];
  return value === undefined ? [] : [bare(value)];
}

/** Every argument that may name a file: any but the options, and what is glued to one of them. */
function operands(args: Word[]): Word[] {
  const end = args.findIndex((w) => w.value === "--");
  return args.flatMap((word, at) =>
    (end !== -1 && at > end) || !word.value.startsWith("-")
      ? [word]
      : glued(word.value),
  );
}

/** The files of `mv` and `cp`: what they take, and what they write to. */
function movedFiles(args: Word[]): { from: Word[]; to: Word[] } {
  const files = operands(args);
  // With an option that may take a value, the last word need not be the destination.
  const plain = args.every((w) =>
    /^(?!-)|^-[aprRfvnipLPHcux]*$|^--$/.test(w.value),
  );
  return plain
    ? { from: files.slice(0, -1), to: files.slice(-1) }
    : { from: [], to: files };
}

/** The files `sed -i` or `perl -i` changes: its arguments but the script. */
function editedFiles(args: Word[]): Word[] {
  const files: Word[] = [];
  let scripts = false;
  let skip = false;
  for (const word of args) {
    const option: boolean = !skip && word.value.startsWith("-");
    if (!skip && !option && word.value !== "") files.push(word);
    skip = option && /^-(?:\w*[ef]|-expression|-file)$/.test(word.value);
    scripts ||= skip || (option && /^--(?:expression|file)=/.test(word.value));
  }
  return scripts ? files : files.slice(1);
}

/** An option of `find` in front of its folders; the value of one (`-f x`) is taken as a folder. */
const BEFORE_FOLDERS = /^-(?:[HLPEXdsxfD]+|O\d?|-)$/;

/** The folders `find` starts in. */
function startFolders(args: Word[]): Word[] {
  const from = args.findIndex((w) => !BEFORE_FOLDERS.test(w.value));
  const rest = from === -1 ? [] : args.slice(from);
  const end = rest.findIndex((w) => /^[-(!]/.test(w.value));
  const folders = end === -1 ? rest : rest.slice(0, end);
  return folders.length === 0 ? [bare(".")] : folders;
}

/** The subcommand of `git`, after the options in front of it. */
function gitCommand(args: Word[]): string | undefined {
  let at = 0;
  while (args[at]?.value.startsWith("-"))
    at += /^(?:-[Cc]|--(?:git-dir|work-tree|namespace))$/.test(
      args[at]?.value ?? "",
    )
      ? 2
      : 1;
  return args[at]?.value;
}

const REMOVERS = new Set(["rm", "rmdir", "unlink"]);
const CHANGERS = new Set(["shred", "truncate", "chmod", "chown"]);
/** Programs that write where an argument says. Alone they are no matter of this rule. */
const WRITERS = new Set([
  "tee",
  "rsync",
  "install",
  "touch",
  "mkdir",
  "tar",
  "unzip",
]);
/** An option whose value is a place to write, in any program. */
const OUTPUT =
  /^(?:-[a-z]*o|-P|--(?:out(?:put)?-?(?:file|dir|directory|document)?|dir|directory|directory-prefix|prefix))(?:=|$)|^-[a-z]*o[/~$.]/i;

/** The files a command deletes, moves or changes; undefined for one that is not known to. */
function changedFiles(
  program: string,
  args: Word[],
): { removed: Word[]; changed: Word[] } | undefined {
  if (REMOVERS.has(program)) return { removed: operands(args), changed: [] };
  if (program === "mv") {
    const { from, to } = movedFiles(args);
    return { removed: from, changed: to };
  }
  if (CHANGERS.has(program) || program.startsWith("mkfs"))
    return { removed: [], changed: operands(args) };
  if (program === "dd") {
    const files = args.filter((w) => w.value.startsWith("of="));
    return { removed: [], changed: files.map((w) => bare(w.value.slice(3))) };
  }
  if (program === "find" && args.some((w) => w.value === "-delete"))
    return { removed: [], changed: startFolders(args) };
  if (program === "git" && gitCommand(args) === "clean") {
    // `-c core.worktree=/x` gives the folder as a word of its own.
    const given = operands(args).map((w) =>
      bare(w.value.replace(/^[\w.]+=/, "")),
    );
    return { removed: [], changed: [...given, bare(".")] };
  }
  return undefined;
}

/** Subcommands of `git` that change no file of a worktree. */
const GIT_READS = new Set(
  "archive blame branch cat-file check-ignore describe diff fetch for-each-ref grep log ls-files ls-tree merge-base merge-tree reflog remote rev-list rev-parse shortlog show show-ref status".split(
    " ",
  ),
);

/** The places a `git` that changes something works in: a message is not one. */
function gitPlaces(args: Word[]): Word[] {
  const command = gitCommand(args);
  if (command === undefined || GIT_READS.has(command)) return [];
  const at = args.findIndex((w) => w.value === command);
  const given = READING_SUBCOMMANDS.has(command) ? [] : args.slice(at + 1);
  return [...operands(args.slice(0, at)), ...operands(given), bare(".")];
}

/** The files a command writes that this rule judges only beside something destructive. */
function writtenFiles(program: string, args: Word[]): Word[] {
  if (program === "cp")
    // A link it copies as a link leads the copy outside as well.
    return args.some((w) => /^-\w*[adPR]|^--(?:archive|no-de)/.test(w.value))
      ? operands(args)
      : movedFiles(args).to;
  if (
    /^(?:sed|perl|ruby)$/.test(program) &&
    args.some((w) => /^-\w*i|^--in-place/.test(w.value))
  )
    return editedFiles(args);
  if (WRITERS.has(program)) return operands(args);
  // An `-o` of these is no file.
  if (READERS.has(program) || SEARCHERS.has(program)) return [];
  const outputs = args.flatMap(({ value }, at) => {
    if (!OUTPUT.test(value)) return [];
    const own = glued(value);
    return own.length > 0 ? own : args.slice(at + 1, at + 2);
  });
  return program === "git" ? [...outputs, ...gitPlaces(args)] : outputs;
}

// ---------------------------------------------------------------------------
// Commands in the arguments of another
// ---------------------------------------------------------------------------

/** Programs whose arguments are text, or files they read. */
const READERS = new Set(
  "echo printf cat ls head tail wc cut tr test [ true false jq diff cmp stat file basename dirname pwd sleep date ps".split(
    " ",
  ),
);
/** The same of `git` and `gh`, by their subcommands; an option of theirs may run a program. */
const READING_SUBCOMMANDS = new Set(
  "add commit diff grep log show status tag api issue pr release run workflow".split(
    " ",
  ),
);
const RUNS_ONE = /^(?:-c$|-O|-x$|--(?:exec|config-env|open-files|ext-diff))/;

/** What the scripts of a line hold: all it prints, and the arguments of its programs. */
function scriptsOf(commands: SimpleCommand[], printed: string): string {
  const given = commands.flatMap((c) => {
    const [program, args] = programOf(c);
    return changedFiles(baseName(program), args) === undefined
      ? args.map((w) => w.value)
      : [];
  });
  return [printed, ...given].join("\n");
}

/** What in the arguments of a program may be a command; undefined when nothing is. */
function commandIn(program: string, args: Word[]): RegExp | undefined {
  if (READERS.has(program)) return undefined;
  if (SEARCHERS.has(program) && !args.some((w) => RUNS_PROGRAM.test(w.value)))
    return undefined;
  if (
    (program === "git" || program === "gh") &&
    READING_SUBCOMMANDS.has(gitCommand(args) ?? "") &&
    !args.some((w) => RUNS_ONE.test(w.value))
  )
    return undefined;
  if (LANGUAGE.test(program)) return DESTRUCTIVE;
  if (program === "sed") return SED_WRITES;
  if (program === "perl" || program === "ruby") return PERL_WRITES;
  return /^[gmn]?awk$/.test(program) ? AWK_RUNS : OR_REDIRECT;
}

// ---------------------------------------------------------------------------
// The line
// ---------------------------------------------------------------------------

/** A variable that says where a shell or git works: a line that sets one is not read. */
const MOVES_ALL =
  /^(?:HOME|CDPATH|PWD|OLDPWD|PATH|GIT_(?:DIR|WORK_TREE|INDEX_FILE|CONFIG\w*))\+?=/;

/** With one of these a command follows the links it meets, or reads its folders from a file. */
const FOLLOWS = /^-(?:files0-from|follow$|[A-Za-z]{0,6}L)/;
const WALKS = /^(?:find|chmod|chown)$/;

/** A form in which more may be changed than the words of the command say. */
function isDoubt(command: SimpleCommand): boolean {
  const [program] = programOf(command);
  const walks = command.words.findIndex((w) => WALKS.test(baseName(w.value)));
  return (
    baseName(program) === "link" ||
    // zsh makes the path of a program of `=rm`.
    program.startsWith("=") ||
    command.words.some(
      (word, at) =>
        MOVES_ALL.test(word.value) ||
        // What a link leads to after the line made it is not on disk yet.
        baseName(word.value) === "ln" ||
        // zsh takes `{rm x}` as a group.
        (/^\{(?!\}?$)[^,]*$/.test(word.value) && !isLiteral(word)) ||
        (walks !== -1 && at > walks && FOLLOWS.test(word.value)),
    )
  );
}

/** A word that is a variable as a whole, or a substitution, also with a piece of a name at it. */
const UNKNOWN_WORD =
  /^(?:\$\w+|\$\{[^}]*\}|[\w./]*\$*(?:\$\(|`)[\s\S]*[)`]\w*)$/;

/**
 * What stands beside a word that may name a command, in the arguments of a program that is not
 * known: `caffeinate $(which rm) -rf /x`. It is one before an option or a path outside, and in
 * `find` after `-exec`. Any other is taken as a value.
 */
function besideUnknown(program: string, args: Word[]): Word[] {
  const at = args.findIndex(({ value }, i) => {
    if (!UNKNOWN_WORD.test(value)) return false;
    // `$(which rm)` says itself what it names.
    if (/[(`]/.test(value) && DESTRUCTIVE.test(value)) return true;
    if (program === "find")
      return /^-(?:exec|ok)(?:dir)?$/.test(args[i - 1]?.value ?? "");
    return /^(?:-|\/|~|\.\.(?:\/|$))/.test(args[i + 1]?.value ?? "");
  });
  if (at === -1) return [];
  return program === "find" ? args : args.slice(at + 1);
}

/** The first path a command line names outside the workspace. */
const firstOutside = (query: PermissionQuery): string | undefined => {
  const { command: _line, ...rest } = query;
  return query.paths.find((p) => locate({ ...rest, paths: [p] }) === "outside");
};

class LineTargets {
  readonly found: Misplaced[] = [];
  private readonly query: PermissionQuery;
  private readonly homes: string[];
  /** The substitutions of the line, which are read as lines of their own. */
  private substitutions: string[] = [];
  /** A script of the line may redirect into the folder it is started in. */
  private redirects = false;

  constructor(query: PermissionQuery, homes: string[]) {
    this.query = query;
    this.homes = homes;
  }

  /** Reads a line, and what its substitutions run. False when a part of it is not understood. */
  read(line: string, from?: Places["anywhere"]): boolean {
    const whole = readLine(line);
    if (whole === undefined || whole.runsText) return false;
    const { parsed } = whole;
    if (parsed.bodies.some((b) => b.live)) return false;
    if (whole.startsProcess) {
      const script = scriptsOf(parsed.commands, whole.printed);
      if (mayDestroy(script)) return false;
      this.redirects ||= mayRedirect(script);
    }
    const commands = parsed.commands.map((c) => ({
      ...c,
      words: c.words.flatMap((w) =>
        w.quoted.length > 0 ? [w] : (unfold(w.value) ?? [w.value]).map(bare),
      ),
    }));
    if (commands.some(isDoubt)) return false;
    const places = new Places(this.query, commands, from);
    this.substitutions = parsed.substitutions;
    for (const command of commands) this.command(command, places);
    return parsed.substitutions.every((text) =>
      this.read(inside(text), places.anywhere),
    );
  }

  private add(found: Misplaced | undefined, sure = found?.sure): void {
    if (found !== undefined) this.found.push({ ...found, sure: sure === true });
  }

  private command(command: SimpleCommand, places: Places): void {
    places.reach(command);
    for (const file of command.writes) this.add(places.judge(file));
    const [word, args] = programOf(command);
    const program = baseName(word);
    const own = word === "" ? 0 : args.length + 1;
    const before = command.words.slice(0, command.words.length - own);
    if (program === "cd") {
      const mayFail =
        // At the end of a pipeline (`x | cd y`) only zsh moves the shell itself.
        command.before.includes("|") || before.some((w) => w.value === "!");
      places.move(args, mayFail);
      return;
    }
    if (this.redirects) this.add(places.folder());
    this.hidden(before, OR_REDIRECT, places);
    const changed = changedFiles(program, args);
    for (const file of changed?.removed ?? [])
      this.add(places.judge(file, true));
    for (const file of changed?.changed ?? []) this.add(places.judge(file));
    for (const file of writtenFiles(program, args))
      this.add(places.judge(file), false);
    this.inArguments(word, args, places);
  }

  /** A command, or a word that may name one, in the arguments of another program. */
  private inArguments(word: string, args: Word[], places: Places): void {
    const program = baseName(word);
    const pattern = commandIn(program, args);
    if (pattern === undefined) return;
    this.hidden(args, pattern, places);
    if (
      pattern === SED_WRITES &&
      args.some((w) => SED_FILE.test(` ${w.value}`))
    )
      this.add(places.folder());
    if (pattern === OR_REDIRECT)
      this.beside(besideUnknown(program, args), places);
    // `builtin cd x`, `pushd x`: the shell is somewhere else after it.
    const moves = [word, ...args.map((w) => w.value)];
    if (moves.some((w) => MOVES.test(w))) places.lose();
  }

  /** Words that may hold a command: when they do, any path in them counts, and the folder. */
  private hidden(words: Word[], pattern: RegExp, places: Places): void {
    // `-O"rm x"`: the quote that parted the option from its value is gone.
    let command = words
      .map(({ value, quoted }) =>
        quoted.length > 0 ? value.replace(/^(-[A-Za-z])(?=\w)/, "$1 ") : value,
      )
      .join(" ");
    for (const text of this.substitutions)
      command = command.replaceAll(text, "");
    const awk = pattern === AWK_RUNS && words.some((w) => awkWrites(w.value));
    if (awk || pattern.test(command)) this.beside([bare(command)], places);
  }

  /** Words beside what may be a command: any path in them counts, and the folder it runs in. */
  private beside(words: Word[], places: Places): void {
    if (words.length === 0) return;
    const command = words.map((w) => w.value).join(" ");
    this.add(places.folder());
    const query = { ...this.query, command, paths: commandPaths(command) };
    const target =
      locate(query, this.homes) === "outside"
        ? (firstOutside(query) ?? command)
        : places.leadsOut(command);
    if (target !== undefined)
      this.add({
        target,
        why: "it stands beside a command in the arguments of another",
        sure: false,
      });
  }
}

/** What a substitution runs: the text without `$( )`, `<( )` or backticks. */
const inside = (text: string): string =>
  text.startsWith("`")
    ? text.slice(1, -1).replace(/\\([`$\\])/g, "$1")
    : text.slice(2, -1);

/**
 * What a command of the line may not change, or undefined when there is nothing. `asWhole` is the
 * decision by the whole line, which holds where this reading is in doubt.
 */
export function refusedTarget(
  query: PermissionQuery,
  homes: string[],
  asWhole: boolean,
): Misplaced | undefined {
  const { command } = query;
  if (command === undefined) return undefined;
  const named = new Set(commandPaths(command));
  const stated = query.paths.filter((p) => !named.has(p));
  const line = new LineTargets(query, homes);
  const understood =
    // A tool that states a place outside may run the command there.
    firstOutside({ ...query, paths: stated }) === undefined &&
    // An unquoted path of Windows is not what a POSIX shell reads.
    !(path.sep === "\\" && command.includes("\\")) &&
    line.read(command);
  const sure = line.found.find((f) => f.sure);
  if (sure !== undefined || !asWhole) return sure;
  if (understood) return line.found[0];
  return {
    target: firstOutside(query) ?? command,
    why: "the line is not understood in every part, and names it",
    sure: false,
  };
}

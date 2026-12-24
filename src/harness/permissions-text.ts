/**
 * Which part of a command line is text and not a command (decision D-refusal-reasons-2): the body
 * of a here-document whose reader is not a shell, and a quoted argument of a program that only
 * searches or prints. `withoutText` takes it out, so that the rules of the policy read no
 * redirect, path or subcommand out of it.
 *
 * It is not a shell. Whenever it is in doubt it gives the line back as it was, and the policy then
 * reads all of it: a form it does not know, a shell or a program that runs its arguments anywhere
 * in the line, a file that is written and run in the same line, a script that starts processes.
 */
import {
  parseLine,
  type ParsedLine,
  type Quoted,
  type SimpleCommand,
  type Span,
  type Word,
} from "./permissions-line.js";

// ---------------------------------------------------------------------------
// Which arguments are text
// ---------------------------------------------------------------------------

const PRINTERS = new Set(["echo", "printf"]);
const SEARCHERS = new Set(["grep", "egrep", "fgrep", "rg"]);
/** Words that may stand in front of a command. */
const BEFORE_COMMAND =
  /^(?:if|then|elif|else|while|until|do|!|\{|time|[A-Za-z_]\w*\+?=[\s\S]*)$/;

const baseName = (word: string) => word.slice(word.lastIndexOf("/") + 1);

/** The program of a simple command and its arguments. */
function programOf(command: SimpleCommand): [string, Word[]] {
  const at = command.words.findIndex((w) => !BEFORE_COMMAND.test(w.value));
  if (at === -1) return ["", []];
  return [command.words[at]?.value ?? "", command.words.slice(at + 1)];
}

/** The arguments of a search (`grep`, `rg`, `git grep`); undefined for any other command. */
function searchArguments(program: string, args: Word[]): Word[] | undefined {
  const name = baseName(program);
  if (SEARCHERS.has(name)) return args;
  if (name !== "git") return undefined;
  let at = 0;
  for (let option = args[at]?.value; option?.startsWith("-"); ) {
    if (option !== "-C" && option !== "-P" && option !== "--no-pager")
      return undefined;
    at += option === "-C" ? 2 : 1;
    option = args[at]?.value;
  }
  return args[at]?.value === "grep" ? args.slice(at + 1) : undefined;
}

/** Options of a search that run a program. */
const RUNS_PROGRAM =
  /^--(?:pre|hostname-bin|open-files-in-pager)(?:=|$)|^-\w*O/;
/** The next word is a pattern: `-e`, `-rne`, `--regexp`. */
const PATTERN_NEXT = /^(?:-[abchHiIlLnoqrRsvwxyzEFGPUu]*e|--regexp)$/;
/** The word holds its pattern itself: `-ePATTERN`, `--regexp=PATTERN`. */
const PATTERN_HERE = /^(?:-e|--regexp=)./;
/** With one of these no plain argument is a pattern: each names a file. */
const NO_PATTERN = /^(?:-\w*f|--(?:file|files|type-list)(?:=|$))/;
/** The next word is the value of this option, in every search program. */
const VALUE_NEXT = /^-[ABCm]$/;
/** The same in `rg` only. */
const RG_VALUE_NEXT = /^(?:-[gtT]|--(?:glob|iglob|type))$/;

/** What an option makes of the word after it: a pattern, another value, or nothing. */
function takes(option: string, rg: boolean): "pattern" | "value" | undefined {
  if (PATTERN_NEXT.test(option)) return "pattern";
  const value = VALUE_NEXT.test(option) || (rg && RG_VALUE_NEXT.test(option));
  return value ? "value" : undefined;
}

/** The words of a search that hold its pattern: the first argument, unless an option gives it. */
function patternsOf(args: Word[], rg: boolean): Set<Word> {
  const ended = args.findIndex((w) => w.value === "--");
  const options = ended === -1 ? args : args.slice(0, ended);
  const patterns = new Set<Word>();
  const others: Word[] = [];
  // The option before the word; empty when that was itself the value of one.
  let option = "";
  for (const word of options) {
    const taken = takes(option, rg);
    option = taken === undefined ? word.value : "";
    if (taken === "pattern" || PATTERN_HERE.test(option)) patterns.add(word);
    else if (taken === undefined && !/^--?[A-Za-z]/.test(option))
      others.push(word);
  }
  const givenByOption = options.some(
    ({ value }) => PATTERN_NEXT.test(value) || NO_PATTERN.test(value),
  );
  if (givenByOption || patterns.size > 0) return patterns;
  if (ended !== -1) others.push(...args.slice(ended + 1));
  return new Set(others.slice(0, 1));
}

/** The parts in quotes that hold nothing a shell runs or expands. */
const plain = (words: Word[]) =>
  words.flatMap((w) => w.quoted.filter((q) => !q.live));

/** The quoted arguments of a command that are text. */
function textArguments(command: SimpleCommand): Quoted[] {
  const [program, args] = programOf(command);
  if (PRINTERS.has(baseName(program))) return plain(args);
  const searched = searchArguments(program, args);
  if (searched === undefined) return [];
  if (searched.some((w) => RUNS_PROGRAM.test(w.value))) return [];
  const patterns = patternsOf(searched, baseName(program) === "rg");
  // Any other argument may name a file to search: one that could be outside stays.
  return plain(
    searched.filter((w) => patterns.has(w) || !/[/~$]|\.\./.test(w.value)),
  );
}

// ---------------------------------------------------------------------------
// When the line is read whole all the same
// ---------------------------------------------------------------------------

/** A shell, or a program that runs what it reads or is given, anywhere in the line. */
const RUNS_TEXT =
  /(?<![\w.-])(?:(?:ba|z|da|k|mk|a|c|tc|fi|pw)?sh|busybox|eval|xargs|parallel|ssh|--unsafe-paths)(?![\w.-])|\$\{?SHELL\b/;

/** Programs, by name, that run a file, a string or their input as commands, or write where it says. */
const RUNS_COMMANDS = new Set(
  ". source alias trap make gmake just at batch crontab watch script case function coproc su sudo ed ex vi vim gdb expect tclsh patch cpio pax rsync".split(
    " ",
  ),
);

/** Programs that run the program their first plain argument names. */
const WRAPPERS = new Set(
  "command builtin exec env nohup timeout gtimeout nice setsid stdbuf".split(
    " ",
  ),
);
/** An argument of a wrapper that is not the program: an option, an assignment, a number. */
const NOT_PROGRAM = /^(?:-|\w+=|\d)/;

/** Programs that start nothing they read or print: a script in the line is then only written. */
const INERT = new Set(
  "cat tee echo printf grep egrep fgrep rg git cd pwd mkdir ls wc head tail sort uniq cut tr true test [ }".split(
    " ",
  ),
);

/** A script in another language that starts processes, or a manifest whose scripts are commands. */
const STARTS_PROCESSES =
  /"scripts"\s*:|\bos\.(?:system|popen|exec|spawn|posix_spawn)|\bsubprocess\b|\bpty\b|\bchild_process\b|\bexec(?:File)?Sync\b|\bexecFile\b|\bspawn(?:Sync)?\b|\bpopen\b|\bexeca\b|\bshell_exec\b|\bpassthru\b|\bproc_open\b|\bDeno\.Command\b|\bBun\.\$|\bdo shell script\b|\bsystem\s*[("'`]|(?<![.\w])exec\s*[("'`]|\bqx\b|%x|^\s*(?:\.(?:shell|system)\b|\\!)/m;
/** Languages in which backticks start a process. */
const BACKTICKS_RUN = /\b(?:perl|ruby|php)\b/;

/** Whether a program of the line runs commands, or a file the same line names elsewhere. */
function runsCommands(commands: SimpleCommand[]): boolean {
  const programs: string[] = [];
  const named: string[] = [];
  for (const command of commands) {
    const [program, args] = programOf(command);
    const values = args.map((w) => w.value);
    programs.push(program);
    let wrapped = WRAPPERS.has(baseName(program));
    for (const value of values) {
      if (wrapped && !NOT_PROGRAM.test(value)) {
        programs.push(value);
        wrapped = WRAPPERS.has(baseName(value));
      } else named.push(baseName(value));
    }
    named.push(...command.targets.map((w) => baseName(w.value)));
  }
  return programs.some(
    (program) =>
      program.includes("$") ||
      RUNS_TEXT.test(program) ||
      RUNS_COMMANDS.has(baseName(program)) ||
      (program.includes("/") && named.includes(baseName(program))),
  );
}

/** What a redirect names that is no file of the line: a stream, `-`, `/dev/null`. */
const NO_FILE = /^(?:\d*-?|\/dev\/\w+)$/;

/** The files the line writes: those of its redirects and of `tee`. */
function writtenBy(commands: SimpleCommand[]): string[] {
  const words = commands.flatMap((command) => {
    const [program, args] = programOf(command);
    return [...command.targets, ...(baseName(program) === "tee" ? args : [])];
  });
  return words.map((w) => w.value).filter((file) => !NO_FILE.test(file));
}

/** Whether a substitution names a file the line writes: what was printed may come back as words. */
function readsBack({ commands, substitutions }: ParsedLine): boolean {
  if (substitutions.length === 0) return false;
  return writtenBy(commands).some(
    (file) =>
      file.includes("$") ||
      substitutions.some((text) => text.includes(baseName(file))),
  );
}

/** Programs that read the script named after them in their own language, not as commands. */
const INTERPRETERS = /^(?:node|deno|bun|tsx|python[\d.]*|perl|ruby|php)$/;

/**
 * Whether a program the reader does not know as a wrapper may start a file the line writes: it is
 * given the file as one names a program, `./x`, or with a `/` after `--` or a known wrapper.
 */
function startsWritten(commands: SimpleCommand[]): boolean {
  const written = new Set(writtenBy(commands).map(baseName));
  return commands.some((command) => {
    const [program, args] = programOf(command);
    if (INERT.has(baseName(program))) return false;
    const values = [program, ...args.map((w) => w.value)];
    return values.some((value, at) => {
      const before = values[at - 1];
      if (before === undefined || !value.includes("/")) return false;
      if (INTERPRETERS.test(baseName(before))) return false;
      const asProgram =
        /^\.{0,2}\//.test(value) ||
        before === "--" ||
        WRAPPERS.has(baseName(program));
      return asProgram && written.has(baseName(value));
    });
  });
}

/** Whether a script in the line may start a process: then its strings are read as commands. */
function mayStart(commands: SimpleCommand[], rest: string, printed: string) {
  if (commands.every((c) => INERT.has(baseName(programOf(c)[0] || "}"))))
    return false;
  return (
    STARTS_PROCESSES.test(rest) ||
    STARTS_PROCESSES.test(printed) ||
    (BACKTICKS_RUN.test(rest) && printed.includes("`"))
  );
}

/** `line` without the spans. */
function cut(line: string, spans: Span[]): string {
  let rest = "";
  let at = 0;
  for (const span of spans.toSorted((a, b) => a.from - b.from)) {
    rest += line.slice(at, span.from);
    at = span.to;
  }
  return rest + line.slice(at);
}

/**
 * The command line without the text in it, or the line itself when it holds none or when it is in
 * doubt what a shell would make of it.
 */
export function withoutText(line: string): string {
  // Text stands in quotes or in a here-document: a line with neither is not read at all.
  if (!/['"]|<</.test(line)) return line;
  const parsed = parseLine(line);
  if (parsed === undefined) return line;
  const { commands } = parsed;
  const spans = [
    ...parsed.bodies.filter((body) => !body.live),
    ...commands.flatMap(textArguments),
  ];
  const rest = cut(line, spans);
  const isPrinter = (c: SimpleCommand) =>
    PRINTERS.has(baseName(programOf(c)[0]));
  const printed = [
    ...parsed.bodies,
    ...commands.filter(isPrinter).flatMap(textArguments),
  ]
    .map((span) => line.slice(span.from, span.to))
    .join("\n");
  const asWhole =
    RUNS_TEXT.test(rest) ||
    runsCommands(commands) ||
    startsWritten(commands) ||
    readsBack(parsed) ||
    mayStart(commands, rest, printed);
  return asWhole ? line : rest;
}

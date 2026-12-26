/**
 * Reading a command line and a tool call the way a **group** of them reads: the class of a shell
 * command, the name of a tool, and whether a tool call was aimed inside or outside a task's
 * workspace. Pure string functions — no store, no file system, no clock — so every reader that
 * groups refused requests uses one implementation: the improvement report (`src/improve/signals.ts`)
 * and the control room's Metrics page (`src/numbers/report.ts`) both import them from here.
 *
 * A class never holds an absolute path of this machine: `scrubPaths` replaces one with `<path>`,
 * and `commandClass` keeps only the program's base name.
 */

/** Between the reason of a refusal and what it refused. */
export const TARGET_HINT = "; refused for ";

/** Between the reason of a refusal and the task's folder. */
export const SCRATCH_HINT = "; the task's scratch folder is ";

/** The reason of a refusal without what it names of one task: the same in two tasks is one reason. */
export const reasonAlone = (reason: string): string | undefined =>
  reason.split(TARGET_HINT)[0]?.split(SCRATCH_HINT)[0];

const PATH_TOKEN = /(^|[\s(=:,'"`[])((?:~|[A-Za-z]:)?[/\\][^\s'"`(),;\]]*)/g;

/**
 * Absolute paths (`/…`, `~/…`, `C:\…`) replaced with `<path>`: a group's key and label never hold
 * a path of this machine.
 */
export function scrubPaths(text: string): string {
  return text.replace(PATH_TOKEN, (_m, pre: string, path: string) =>
    path.length > 1 ? `${pre}<path>` : `${pre}${path}`,
  );
}

/** Programs whose second word is a subcommand (`git push`, `npm run`, `npx eslint`). */
const SUBCOMMAND_PROGRAMS = new Set([
  "git",
  "npm",
  "npx",
  "pnpm",
  "yarn",
  "bun",
  "deno",
  "uv",
  "poetry",
  "pip",
  "pip3",
  "cargo",
  "go",
  "gh",
  "docker",
  "kubectl",
  "helm",
  "terraform",
  "brew",
  "apt",
  "apt-get",
  "dotnet",
  "make",
]);
/** Words that run the next word as the command. */
const WRAPPERS = new Set([
  "env",
  "sudo",
  "command",
  "exec",
  "nohup",
  "time",
  "nice",
  "builtin",
]);
/** Shell words that start a compound command: the class is `shell <word>`. */
const SHELL_KEYWORDS = new Set([
  "for",
  "while",
  "until",
  "if",
  "case",
  "select",
  "function",
  "{",
  "[[",
  "!",
]);

/** Characters that end a simple command. */
const COMMAND_ENDS = new Set(["|", "&", ";", "\n", ")"]);

/** A quoted string read from a shell line, and where it ends. */
interface QuotedText {
  text: string;
  /** The index of the closing quote, or the length of the line when there is none. */
  end: number;
}

/**
 * The text of the double-quoted string that opens at `open` (backslash escapes removed), and the
 * index of its closing quote (the end of the line when it has none).
 */
function doubleQuoted(line: string, open: number): QuotedText {
  let text = "";
  let i = open + 1;
  while (i < line.length && line[i] !== '"') {
    if (line[i] === "\\" && i + 1 < line.length) i += 1;
    text += line[i];
    i += 1;
  }
  return { text, end: i };
}

/** The words of the first simple command of a shell line (quotes removed; up to `|`, `&`, `;`, a newline or `(`). */
function firstCommandWords(line: string): string[] {
  const words: string[] = [];
  let word = "";
  let has = false;
  const push = () => {
    if (has) words.push(word);
    word = "";
    has = false;
  };
  for (let i = 0; i < line.length; i += 1) {
    const c = line.charAt(i);
    if (c === "'") {
      const close = line.indexOf("'", i + 1);
      const end = close === -1 ? line.length : close;
      word += line.slice(i + 1, end);
      has = true;
      i = end;
    } else if (c === '"') {
      const quoted = doubleQuoted(line, i);
      word += quoted.text;
      i = quoted.end;
      has = true;
    } else if (c === "\\" && i + 1 < line.length) {
      word += line[i + 1];
      has = true;
      i += 1;
    } else if (/\s/.test(c) && c !== "\n") {
      push();
    } else if (COMMAND_ENDS.has(c)) {
      break;
    } else if (c === "(") {
      if (words.length === 0 && !has) return ["("];
      break;
    } else {
      word += c;
      has = true;
    }
  }
  push();
  return words;
}

/** `env -u NAME` and `sudo -u user`: options of a wrapper that take a value. */
const OPTIONS_WITH_VALUE = new Set(["-u", "-g", "-C"]);

/** The index of the first word at or after `start` that is not a wrapper's option or its value. */
function afterOptions(words: readonly string[], start: number): number {
  let i = start;
  for (let opt = words[i]; opt?.startsWith("-"); opt = words[i]) {
    i += OPTIONS_WITH_VALUE.has(opt) ? 2 : 1;
  }
  return i;
}

/** A shell variable assignment such as `VAR=1`. */
function isAssignment(word: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*=/.test(word);
}

/**
 * A command in a form that groups. The rule: take the first simple command of the line (up to
 * the first `|`, `&&`, `||`, `;` or newline; quotes removed); skip `NAME=value` assignments and
 * the wrappers `env`, `sudo`, `command`, `exec`, `nohup`, `time`, `nice` (with their options and,
 * for `env`, its assignments); a shell keyword (`for`, `while`, `if`, `case`, ...) or a subshell
 * gives `shell <keyword>`; otherwise the program's base name, and for a program with subcommands
 * (`git`, `npm`, `npx`, ...) the next word when it is a plain word.
 * `for n in 1 2; do rm $n; done` -> `shell for`; `cat a | grep b` -> `cat`;
 * `env VAR=1 npm test` -> `npm test`; `"/opt/my tools/run.sh" -x` -> `run.sh`.
 */
export function commandClass(command: string): string {
  const words = firstCommandWords(command.trim());
  let i = 0;
  let wrapper: string | undefined;
  for (;;) {
    for (const word of words.slice(i)) {
      if (!isAssignment(word)) break;
      i += 1;
    }
    const w = words[i];
    if (w === undefined || !WRAPPERS.has(w)) break;
    wrapper = w;
    i = afterOptions(words, i + 1);
  }
  const first = words[i];
  // A wrapper alone runs itself: `env` prints the environment.
  if (first === undefined) return wrapper ?? "(empty command)";
  if (first === "(") return "shell subshell";
  if (SHELL_KEYWORDS.has(first)) return `shell ${first}`;
  const program = first.split(/[/\\]/).pop() || first;
  const next = words[i + 1];
  return SUBCOMMAND_PROGRAMS.has(program) &&
    next !== undefined &&
    /^[a-z][a-z0-9:_-]*$/.test(next)
    ? `${program} ${next}`
    : program;
}

/** The tool a call used: the first word of its title when that is a name, else the ACP kind. */
function toolName(title: string | undefined, kind: string | undefined): string {
  const first = title?.trim().split(/\s+/)[0];
  if (first !== undefined && /^[A-Za-z][A-Za-z0-9_]*$/.test(first))
    return first;
  return kind !== undefined && kind !== "" ? kind : "unknown";
}

/** Absolute paths in a tool call's title. */
function pathsIn(title: string): string[] {
  const out: string[] = [];
  for (const [, , token = ""] of title.matchAll(PATH_TOKEN)) {
    const p = token.replace(/[.:]+$/, "");
    if (p.length > 1 && !p.startsWith("//"))
      out.push(p.startsWith("~") ? `/~${p.slice(1)}` : p);
  }
  return out;
}

/**
 * Where a tool call was aimed: `inside` the task's workspace, `outside` it (any absolute path that
 * is not under it), or `no path` (the title names none).
 */
export function toolLocation(
  title: string,
  taskId: string,
  roots: readonly string[] | undefined,
): "inside" | "outside" | "no path" {
  const paths = pathsIn(title);
  if (paths.length === 0) return "no path";
  const under = (p: string) => {
    if (roots !== undefined && roots.length > 0)
      return roots.some(
        (r) => p === r || p.startsWith(r.endsWith("/") ? r : `${r}/`),
      );
    return (
      p.includes(`/workspaces/${taskId}/`) ||
      p.endsWith(`/workspaces/${taskId}`)
    );
  };
  return paths.every(under) ? "inside" : "outside";
}

/**
 * The group a refused request falls in: the class of its command, or — when the request named no
 * command — the tool and whether its target was inside or outside the task's workspace. One rule
 * for the improvement report and for the Metrics page, so a person reads the same groups in both.
 */
export function deniedRequestClass(request: {
  command?: string;
  tool?: string;
  toolKind?: string;
  taskId: string;
  workspaceRoots?: readonly string[];
}): string {
  if (request.command !== undefined && request.command !== "")
    return commandClass(request.command);
  const title = request.tool ?? "";
  const where = toolLocation(title, request.taskId, request.workspaceRoots);
  return `tool ${toolName(title, request.toolKind)}, ${where === "no path" ? "no path" : `${where} the workspace`}`;
}

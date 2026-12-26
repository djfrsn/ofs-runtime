/**
 * The deny rules of the default policy that keep an agent away from the runtime's own state
 * (decisions 240 to 242): the human-only commands, the state folder `$OFS_HOME`
 * and the variables that decide who is asking. Also here: how the policy reads a command line into
 * words (`commandWords`), kept in this module so that no command loads one more.
 *
 * This is pattern matching over a command line and over the paths a request names. A script
 * file, a variable, an alias or a spelling not listed here gets past it; the tests in
 * `test/harness/permissions-state.test.ts` name the known ones. It stops a well-behaved agent and
 * accidents, not a determined one (README "Known limits").
 */
import type { PermissionRule } from "./permissions.js";

/** The program: `ofs` or `ofs-runtime` as a word of its own (not `.ofs/` or `ofs-runtime/`), or the CLI's entry file. */
const PROGRAM =
  "(?:(?<![\\w.-])['\"]?(?:ofs|ofs-runtime(?:@[^\\s'\"]+)?)['\"]?|\\bcli/main\\.[jt]s['\"]?)";
/** Between the program and its subcommand: blanks, an optional `--`, an optional quote. */
const GAP = "\\s+(?:--\\s+)?['\"]?";
/** The end of the subcommand word, after an optional closing quote. */
const END = "['\"]?(?![\\w-])";

/**
 * `ofs cancel`, `ofs pause`, `ofs stop <task>`, `ofs retry`, `ofs reopen`, `ofs accept`, `ofs say`: they change a
 * task's state or speak to its agents. A person runs them, or a delegate given them, and never an
 * agent of a task. `accept` moves a task to the factory's present files (D-own-files-1). `ofs resume`
 * is not here: it also continues a task that is not paused, and refuses an agent itself for one that is.
 */
const CANCEL_RETRY = `${PROGRAM}${GAP}(?:cancel|pause|retry|reopen|accept|say)${END}`;
/** `ofs stop` with a task, or with a flag only a task takes; `ofs stop` alone is the runner's. A redirect (`2>&1`) is no task. */
const STOP_TASK = `${PROGRAM}${GAP}stop['"]?[ \\t]+(?:--json[ \\t]+)?['"]?(?:(?!\\d*[<>])[\\w$]|--(?:note|as|cut-command)${END})`;
/**
 * `ofs improve`, `ofs improve dismiss` and `ofs improve compare` start or dismiss a proposal or
 * run its benchmark. `ofs improve --report`, `ofs improve list`, `ofs improve show` and
 * `ofs improve diff` only read (docs/cli.md) and stay allowed; `dismiss` and `compare` are denied whatever follows them.
 */
const IMPROVE = `${PROGRAM}${GAP}improve${END}(?:\\s+['"]?(?:dismiss|compare)${END}|(?!\\s+['"]?(?:list|show|diff)${END})(?![^;&|\\n]*\\s['"]?--report${END}))`;

/**
 * `ofs complaints dismiss`, `take-out` and `fix`: a person decides about a group of complaints
 * and starts its fix. The list and one group (`ofs complaints`, `ofs complaints <group>`) only read.
 */
const COMPLAINTS = `${PROGRAM}${GAP}complaints${END}[^;&|\\n]*\\s['"]?(?:dismiss|take-out|fix)${END}`;

/** Text that names a variable deciding where the state is or who is asking. */
const STATE_VARIABLES = [
  // Reading where this home is. Setting `OFS_HOME=` stays allowed: a scratch home is how an agent
  // tries a command without touching real state, and one that points at the real home is caught
  // by the path rule or by `$HOME/.ofs` below (decision 242).
  "\\$\\{?OFS_HOME\\b",
  // The override of the human-only commands' terminal check (`src/cli/human-terminal.ts`).
  "\\bOFS_HUMAN_NON_INTERACTIVE\\b",
  // Clearing or replacing the marker of an agent session (`src/runtime/human.ts`).
  "\\bOFS_AGENT_SESSION=",
  "-u\\s*['\"]?OFS_AGENT_SESSION\\b",
  "--unset[=\\s]+['\"]?OFS_AGENT_SESSION\\b",
  "\\bunset\\b[^;&|\\n]*\\bOFS_AGENT_SESSION\\b",
];

/**
 * Spellings of the default home that hold no absolute path, so the path rule below cannot see
 * them: `$HOME/.ofs`, and the layout of the home written relative to it.
 */
const HOME_SPELLINGS = [
  "\\$\\{?HOME\\}?['\"]?/\\.ofs(?![\\w-])",
  // Only at the start of a word: an absolute path is left to the path rule, which keeps the
  // workspace (inside the home) allowed.
  "(?:^|[\\s'\"=:])(?:\\./)?\\.ofs/(?:config\\.yaml|runtime\\.db|factories(?![\\w-]))",
  "(?:^|[\\s'\"=:])(?:\\./)?factories/[^/\\s'\"]+/state\\.db",
];

/**
 * The rules, appended to the default policy. `home` is this runtime's `$OFS_HOME`; `defaultHome`
 * is `~/.ofs`, kept out too when `OFS_HOME` points elsewhere.
 */
export function runtimeStateRules(
  home: string,
  defaultHome: string,
): PermissionRule[] {
  return [
    {
      action: "deny",
      commands: [CANCEL_RETRY, STOP_TASK, IMPROVE, COMPLAINTS],
      tools: [
        "ofs[\\w-]*(?:cancel|pause|retry|reopen|accept)",
        "ofs[\\w-]*[_-]say$",
      ],
      reason:
        "an agent of a task must not cancel, pause, stop, retry, reopen, write to or accept a factory change for a task, start or dismiss a proposal, or dismiss or regroup complaints or start their fix",
    },
    {
      action: "deny",
      commands: STATE_VARIABLES,
      wholeLine: true,
      reason:
        "an agent must not set, read or clear the variables that decide the runtime's state and who is asking",
    },
    {
      action: "deny",
      commands: HOME_SPELLINGS,
      wholeLine: true,
      reason: "the runtime's state folder is not the agent's",
    },
    {
      // Any request (a file tool or a command) that names a path inside the home, except the
      // task's own workspace, which lives inside it.
      action: "deny",
      under: [...new Set([home, defaultHome])],
      wholeLine: true,
      reason: "the runtime's state folder is not the agent's",
    },
  ];
}

// ---------------------------------------------------------------------------
// The words of a command line
// ---------------------------------------------------------------------------
// The policy counts a word with a `$` as outside the workspace, except one that cannot name a path
// outside (decision 1057). Exactly these expansions are safe: `$?`, `$!`, `$$`, `$#`,
// `$-`, and `$(( … ))` over digits, blanks, operators, parentheses and these parameters; and only
// in a word whose other text is on the list of `SAFE_WORD`, which holds no `/` and no expansion.

/** The special parameters that never hold a path. */
const SAFE_PARAMETER = /\$[?!$#-]/g;

/**
 * A word of safe parameters and plain text, and nothing else: letters, digits, `_ . , + @ % -`,
 * quotes, `\n`, `\r` and `\t`, with an optional `name=` in front. A `:` may stand before the
 * first parameter or end the word, but not follow a parameter otherwise: zsh reads `$?:a:h:h` as
 * the folder above the current one. The text is a list of what is allowed, because the shells give
 * more characters a meaning than one remembers (in zsh `=ls` is the path of `ls`). Quotes are
 * matched where they stand, so `'$'$HOME` is not read as `$$` and then `HOME`.
 */
const SAFE_WORD =
  /^['"]?(?:[\w-]+=)?(?:[\w.,:+@%'"-]|\\[nrt])*(?:\$[?!$#-](?:[\w.,+@%'"-]|\\[nrt])*)+(?::['"]*)?$/;

/** What may stand inside `$(( … ))`: digits, blanks, operators, parentheses, those parameters. */
const ARITHMETIC = /(?:\$[?!$#-]|[\d\s+\-*/%<>=!&|^~?:,()])*/y;

/** A command whose plain arithmetic is written as `$?` (a number too, and one word). */
interface FoldedCommand {
  text: string;
  /** Where in `text` an arithmetic expansion stood. */
  folds: number[];
}

/** Where the arithmetic whose inside starts at `from` ends; undefined when it is not plain arithmetic. */
function arithmeticEnd(command: string, from: number): number | undefined {
  ARITHMETIC.lastIndex = from;
  const inside = ARITHMETIC.exec(command)?.[0] ?? "";
  let depth = 2;
  for (let i = 0; i < inside.length; i += 1) {
    if (inside[i] === "(") depth += 1;
    if (inside[i] === ")") depth -= 1;
    // The two closing parentheses stand together; `$((1) | (2))` is a command, not arithmetic.
    if (depth === 1) return inside[i + 1] === ")" ? from + i + 2 : undefined;
  }
  return undefined;
}

function foldArithmetic(command: string): FoldedCommand {
  const opening = "$((";
  const folds: number[] = [];
  let text = "";
  let at = 0;
  for (let open = command.indexOf(opening); open !== -1; ) {
    const inside = open + opening.length;
    const end = arithmeticEnd(command, inside);
    text += command.slice(at, open);
    if (end !== undefined) folds.push(text.length);
    text += end === undefined ? opening : "$?";
    at = end ?? inside;
    open = command.indexOf(opening, at);
  }
  return { text: text + command.slice(at), folds };
}

/**
 * Whether a word that holds a `$` cannot name a path outside the current folder: it is a
 * `SAFE_WORD`, and neither of these, where the shell reads more than the word shows:
 * - it holds `..` once the parameters are taken out: `$!` is empty without a background job, so
 *   `..$!` and `.$!.` name the parent folder;
 * - it is joined to a substitution, or by a backslash to the text before it (`before` and `after`
 *   are the text around the word);
 * - its last `:` is followed by `&`: `"$?:&"` repeats the last substitution in zsh.
 */
function isSafeExpansion(word: string, before: string, after: string): boolean {
  if (/(?:[`)]|\\\s)$/.test(before) || /^(?:`|[<>]?\()/.test(after))
    return false;
  if (word.endsWith(":") && after.startsWith("&")) return false;
  const rest = word.replace(SAFE_PARAMETER, "").replace(/['"]/g, "");
  return SAFE_WORD.test(word) && !rest.includes("..");
}

/**
 * The words of `command` that may name a path, quotes removed; of `name=value` the value. Words
 * whose expansion is safe are left out.
 */
export function commandWords(command: string): string[] {
  const { text, folds } = foldArithmetic(command);
  const found: string[] = [];
  for (const { 0: raw, index } of text.matchAll(/[^\s;&|()<>`]+/g)) {
    const end = index + raw.length;
    const before = text.slice(Math.max(0, index - 2), index);
    const after = text.slice(end, end + 2);
    if (raw.includes("$") && isSafeExpansion(raw, before, after)) continue;
    const word = raw.replace(/['"]/g, "");
    // Arithmetic in a word that is not safe keeps the word whole, so its `$` is seen before a `=` too.
    const whole =
      word.startsWith("/") || folds.some((at) => at >= index && at < end);
    found.push(whole ? word : word.slice(word.indexOf("=") + 1));
  }
  return found;
}

/**
 * The deny rules of the default policy that keep an agent away from the runtime's own state
 * (decisions 240 to 242): the human-only commands, the state folder `$OFS_HOME`
 * and the variables that decide who is asking.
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
 * `ofs cancel`, `ofs retry`, `ofs accept`, `ofs say`: they change a task's state or speak to its
 * agents as a person, and only a person runs them. `accept` lets a task run under factory files
 * that changed (decision 257).
 */
const CANCEL_RETRY = `${PROGRAM}${GAP}(?:cancel|retry|accept|say)${END}`;
/**
 * `ofs improve`, `ofs improve dismiss` and `ofs improve compare` start or dismiss a proposal or
 * run its benchmark. `ofs improve --report`, `ofs improve list` and `ofs improve diff` only read
 * (docs/cli.md) and stay allowed; `dismiss` and `compare` are denied whatever follows them.
 */
const IMPROVE = `${PROGRAM}${GAP}improve${END}(?:\\s+['"]?(?:dismiss|compare)${END}|(?!\\s+['"]?(?:list|diff)${END})(?![^;&|\\n]*\\s['"]?--report${END}))`;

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
      commands: [CANCEL_RETRY, IMPROVE],
      tools: ["ofs[\\w-]*(?:cancel|retry|accept)", "ofs[\\w-]*[_-]say$"],
      reason:
        "only a person cancels, retries, writes to or accepts a factory change for a task, or starts or dismisses a proposal",
    },
    {
      action: "deny",
      commands: STATE_VARIABLES,
      reason:
        "an agent must not set, read or clear the variables that decide the runtime's state and who is asking",
    },
    {
      action: "deny",
      commands: HOME_SPELLINGS,
      reason: "the runtime's state folder is not the agent's",
    },
    {
      // Any request (a file tool or a command) that names a path inside the home, except the
      // task's own workspace, which lives inside it.
      action: "deny",
      under: [...new Set([home, defaultHome])],
      reason: "the runtime's state folder is not the agent's",
    },
  ];
}

/**
 * The environment of an agent child process.
 *
 * The child gets the parent's environment minus billing keys (so a subscription credential
 * or the machine login is used instead of API credit) and minus the markers that make a
 * child Claude Code believe it runs nested inside another Claude Code session. Provider
 * routing (`ANTHROPIC_BASE_URL`, `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX`,
 * `AWS_*`, `CLAUDE_CONFIG_DIR`, ...) is kept, except for a route and the credential that
 * authenticates against it, which travel together (`CREDENTIAL_PAIRS`). The runtime never reads
 * or logs values.
 */
import { ENV_FILE_NAMES } from "../exec/home.js";

/** API keys that bill API credit. The default strip list when an adapter does not name its own. */
export const DEFAULT_BILLING_KEYS: readonly string[] = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "OPENAI_API_KEY",
];

/**
 * Variables a Claude Code session sets for its own children. Inherited by an agent the
 * runtime starts (for example when the runtime runs under an agent's MCP server), they tie
 * the child to the parent session: entrypoint and SDK identity, the parent's session ids,
 * and the parent app's messaging socket. They are always removed.
 */
export const NESTED_SESSION_MARKERS: readonly string[] = [
  "CLAUDECODE",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_AGENT_SDK_VERSION",
  "CLAUDE_CODE_SESSION_ID",
  "CLAUDE_CODE_HOST_SESSION_ID",
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_SESSION_ATTENDED",
  "CLAUDE_CODE_MESSAGING_SOCKET",
  "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_PID",
];

/** A route to a provider and the credential that authenticates against it: one credential in two variables. */
interface CredentialPair {
  route: string;
  credential: string;
}

/**
 * Pairs that are one credential together. A gateway's `ANTHROPIC_BASE_URL` only works with the
 * token that authenticates against it, so `stripEnv` governs the two as one (decision 228):
 * when it names **either** half and the parent has that half, both halves go. A pair the parent
 * does not hold is never touched, so a base URL without a token stays what it is: provider
 * routing. After the adapter's own `env` has been applied, a pair this build took apart is
 * checked once more on the environment the child really gets: a route that `env` brought back
 * without its credential is dropped (nothing could answer it), while a credential without a
 * route is kept, because it reaches the provider's default endpoint.
 */
const CREDENTIAL_PAIRS = [
  { route: "ANTHROPIC_BASE_URL", credential: "ANTHROPIC_AUTH_TOKEN" },
] satisfies readonly CredentialPair[];

/** Set in every agent child so runtime commands can tell they are being run by an agent. */
export const AGENT_SESSION_MARKER = "OFS_AGENT_SESSION";

export interface AgentEnvOptions {
  /** Names to remove (the adapter's `stripEnv`). */
  strip: readonly string[];
  /** Variables the adapter config adds. Applied after stripping. */
  extra?: Record<string, string>;
}

/** Builds the environment for an agent child from the parent's environment. */
export function buildAgentEnv(
  parent: NodeJS.ProcessEnv | Record<string, string | undefined>,
  options: AgentEnvOptions,
): Record<string, string> {
  const remove = new Set<string>([
    ...options.strip,
    ...NESTED_SESSION_MARKERS,
    // An agent holds no units of the work pool, whatever started the runtime (1196).
    "OFS_UNITS",
  ]);
  // The pairs this build takes apart: the strip list names a half the parent holds, whichever
  // of the two it names, so the other half goes with it.
  const broken = CREDENTIAL_PAIRS.filter((pair) =>
    [pair.route, pair.credential].some(
      (name) => remove.has(name) && parent[name] !== undefined,
    ),
  );
  for (const pair of broken) {
    remove.add(pair.route);
    remove.add(pair.credential);
  }
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(parent)) {
    if (value === undefined || remove.has(name)) continue;
    env[name] = value;
  }
  for (const [name, value] of Object.entries(options.extra ?? {}))
    env[name] = value;
  // After the adapter's `env`: a route it brought back without its credential would send every
  // turn somewhere nothing can answer.
  for (const pair of broken)
    if (env[pair.credential] === undefined) delete env[pair.route];
  env[AGENT_SESSION_MARKER] = "1";
  return env;
}

// ---------------------------------------------------------------------------
// Which agent this machine is set up for
// ---------------------------------------------------------------------------

/** The built-in harnesses, in the order they are tried when nothing names one. */
const HARNESS_ORDER: readonly string[] = [
  "claude-code",
  "codex",
  "opencode",
  "antigravity",
];

/** Names the harness in the environment (or the home's env file); `defaultHarness` in the machine config wins over it. */
const DEFAULT_HARNESS_VARIABLE = "OFS_DEFAULT_HARNESS";

/**
 * The variables that say an agent is set up, per built-in harness: the ones its program reads a
 * credential or a provider from, and for OpenCode, which needs none with a local model, a
 * variable of the runtime's own. Only whether one is set is ever looked at, never its value.
 * Antigravity has no row: it uses its own sign-in, and a Gemini key alone does not set it up
 * (docs/harness.md, "Antigravity"), so a person names it (`OFS_HARNESSES`).
 */
const SET_UP_BY = new Map<string, readonly string[]>([
  [
    "claude-code",
    [
      "CLAUDE_CODE_OAUTH_TOKEN",
      "ANTHROPIC_API_KEY",
      "ANTHROPIC_AUTH_TOKEN",
      "CLAUDE_CODE_USE_BEDROCK",
      "CLAUDE_CODE_USE_VERTEX",
    ],
  ],
  ["codex", ["CODEX_API_KEY", "OPENAI_API_KEY"]],
  ["opencode", ["OFS_USE_OPENCODE"]],
]);

/** The model of each kind of role on one harness; empty is the agent's own default. */
export interface RoleModels {
  /** The role that makes the change (`implementer`, and its older name `worker`). */
  implementer: string;
  reviewer: string;
  /** Every other role: a foreman, a reporter, a judge. */
  other: string;
}

/**
 * The model a role is given on a harness when the machine names none (773): the
 * agent's flagship where the change is made, a cost-efficient model everywhere else.
 *
 * As of 2026-12-22. These are assumptions about the models that exist now: a release updates
 * this table as models appear and are retired, and a machine's `roles` wins over it at any time.
 * - Claude Code: its own short names, which it moves to the current model of each tier.
 * - Codex: ids of the built-in price table (`prices.ts`), since Codex reports no cost. The
 *   reviewer is `gpt-6.3-astra` and not the cost-efficient model: it is the only Codex model
 *   this repository has a review result for (docs/history/dogfood-2026-12.md, "Reviewers
 *   compared").
 *   `gpt-6.1-terra` has been used here for test work and routing, never measured as a reviewer.
 * - Antigravity: ids it offered on 2026-12-25 with a price in that table, since it reports no
 *   cost. None was measured here in any role.
 * - OpenCode has no row: it is used for a model a person serves, named by `OFS_OPENCODE_MODEL`.
 */
const DEFAULT_MODELS = new Map<string, RoleModels>([
  ["claude-code", { implementer: "opus", reviewer: "sonnet", other: "sonnet" }],
  [
    "codex",
    {
      implementer: "gpt-6.3-astra",
      reviewer: "gpt-6.3-astra",
      other: "gpt-6.1-terra",
    },
  ],
  [
    "antigravity",
    {
      implementer: "gemini-4-carbon",
      reviewer: "gemini-4-neon",
      other: "gemini-4-hydrogen",
    },
  ],
]);

/** The table above, for the test that holds each id against the price table. */
export function defaultModels(): ReadonlyMap<string, RoleModels> {
  return DEFAULT_MODELS;
}

/** A harness with no row above and no use without a model: chosen only with its model variable, and the last one asked to review another agent's change. */
const NEEDS_MODEL: readonly string[] = ["opencode"];

/** `OFS_CLAUDE_CODE_MODEL`, `OFS_CODEX_MODEL`, `OFS_OPENCODE_MODEL`, `OFS_ANTIGRAVITY_MODEL`: the default model of a harness on this machine. */
export function modelVariable(type: string): string {
  return `OFS_${type.toUpperCase().replaceAll(/[^A-Z0-9]/g, "_")}_MODEL`;
}

function isSet(env: NodeJS.ProcessEnv, name: string): boolean {
  const value = (env[name] ?? "").trim();
  return value !== "" && value !== "0" && value.toLowerCase() !== "false";
}

/** The harness workers that name none run on, and how it was chosen. */
export interface HarnessChoice {
  type: string;
  /**
   * `configured`: `defaultHarness` of the machine config. `env`: `OFS_DEFAULT_HARNESS`.
   * `detected`: the first harness in `HARNESS_ORDER` that a variable says is set up.
   * `default`: nothing says anything, so the first of the order, as before there was a choice.
   */
  source: "configured" | "env" | "detected" | "default";
  /** The name of the variable that decided it (`env`, `detected`). Never a value. */
  by?: string;
  /** The chosen harness, then every other one that is set up: a variable says so, its program is here and it has a model. */
  setUp: string[];
  /** A harness other than the chosen one that a variable names and that cannot be used, with why: it reviews nothing. */
  passedOver: string[];
  /** The default models per harness of `setUp`. */
  models: Record<string, RoleModels>;
  /** Why the chosen harness cannot be used as it is set up; `ofs doctor` fails on it. */
  problem?: string;
}

/** What the choice asks of a harness's adapter on this machine. */
export interface HarnessProgram {
  /** Whether this machine has an adapter of that name. */
  known: boolean;
  /** What is removed before the agent starts (`stripFor`): such a variable does not set the agent up. */
  strip: readonly string[];
  /** Why its program cannot be started here; nothing when it can. Asked only when something names the harness. */
  missing: () => string | undefined;
}

/**
 * The agents a person has, by name and separated by commas (`OFS_HARNESSES=claude-code,codex`):
 * the way to name an agent that is signed in by its own login, which no variable shows
 * (775). Each counts as set up when its program is here, in the listed order.
 */
export const HARNESS_LIST_VARIABLE = "OFS_HARNESSES";

/** The credential a provider's key gives way to when both are set, per key. */
const PREFERRED_OVER = new Map<string, readonly string[]>([
  ["ANTHROPIC_API_KEY", ["CLAUDE_CODE_OAUTH_TOKEN"]],
  ["ANTHROPIC_AUTH_TOKEN", ["CLAUDE_CODE_OAUTH_TOKEN"]],
  ["OPENAI_API_KEY", ["CODEX_API_KEY"]],
]);

/**
 * What is removed from one adapter's environment (776). Keys are stripped so that
 * a subscription sign-in is used and not metered API credit. One case is left out: a key the
 * person wrote in the home's env file, with no other credential of that agent in the
 * environment, is the credential they chose, so it is kept. A key that is only in the shell is
 * stripped as before (an agent's own login is a file the runtime cannot see, and a key left in
 * a shell must not start billing), and a `stripEnv` the machine config sets is applied as written.
 */
export function stripFor(
  adapter: { stripEnv: readonly string[]; stripEnvSet?: true },
  env: NodeJS.ProcessEnv,
): string[] {
  if (adapter.stripEnvSet) return [...adapter.stripEnv];
  const written = (env[ENV_FILE_NAMES] ?? "").split(",");
  return adapter.stripEnv.filter((name) => {
    const chosen =
      written.includes(name) &&
      isSet(env, name) &&
      !(PREFERRED_OVER.get(name) ?? []).some((other) => isSet(env, other));
    return !chosen;
  });
}

/** The credential a built-in agent will use here, by the names of variables: never a value. */
export interface CredentialFacts {
  /** The variable that is passed to the agent; without one, the agent's own sign-in is used. */
  used?: string;
  /** `used` is a key that is billed by use, not a subscription. */
  metered: boolean;
  /** Variables that are set and removed before the agent starts. */
  notPassed: string[];
}

/** The credential of a built-in agent, as facts; nothing for any other adapter. */
export function credentialFacts(
  type: string,
  adapter: Parameters<typeof stripFor>[0],
  env: NodeJS.ProcessEnv,
): CredentialFacts | undefined {
  if (!SET_UP_BY.has(type) || NEEDS_MODEL.includes(type)) return undefined;
  const strip = stripFor(adapter, env);
  const names = (SET_UP_BY.get(type) ?? []).filter(
    (name) => !name.startsWith("OFS_") && isSet(env, name),
  );
  const used = names.find((name) => !strip.includes(name));
  const facts: CredentialFacts = {
    metered:
      used !== undefined &&
      (PREFERRED_OVER.has(used) || used.endsWith("_API_KEY")),
    notPassed: names.filter((name) => strip.includes(name)),
  };
  if (used !== undefined) facts.used = used;
  return facts;
}

/**
 * The credential a built-in agent will use, for `ofs doctor`: the variable's name, never a
 * value, said plainly when it is a key that is billed by use. Empty for any other adapter.
 */
export function credentialText(
  type: string,
  adapter: Parameters<typeof stripFor>[0],
  env: NodeJS.ProcessEnv,
): string {
  const facts = credentialFacts(type, adapter, env);
  if (facts === undefined) return "";
  const { used, metered, notPassed } = facts;
  const how =
    used === undefined
      ? "the agent's own sign-in (no variable is passed)"
      : metered
        ? `${used}, an API key: metered billing, not a subscription`
        : used;
  const not =
    notPassed.length > 0
      ? `; ${notPassed.join(", ")} set and not passed to the agent`
      : "";
  return `; credential: ${how}${not}`;
}

/** The models of a harness's roles: the one its variable names for all of them, else the table's. */
function modelsOf(type: string, env: NodeJS.ProcessEnv): RoleModels {
  const one = (env[modelVariable(type)] ?? "").trim();
  if (one !== "") return { implementer: one, reviewer: one, other: one };
  return (
    DEFAULT_MODELS.get(type) ?? { implementer: "", reviewer: "", other: "" }
  );
}

/** Why a harness that needs its model named has none. */
function noModel(type: string, env: NodeJS.ProcessEnv): string | undefined {
  if (!NEEDS_MODEL.includes(type) || isSet(env, modelVariable(type)))
    return undefined;
  return `${modelVariable(type)} names no model, and ${type} has no default one`;
}

/** The agents `OFS_HARNESSES` names: the ones that can be used, the ones that cannot and why, and a name that is no adapter. */
function listedHarnesses(
  env: NodeJS.ProcessEnv,
  programOf: (type: string) => HarnessProgram,
) {
  const by = HARNESS_LIST_VARIABLE;
  const names = (env[by] ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter((name, at, all) => name !== "" && all.indexOf(name) === at);
  const usable: Array<{ type: string; by: string }> = [];
  const passedOver: string[] = [];
  const unknown = names.filter((type) => !programOf(type).known);
  for (const type of names.filter((name) => !unknown.includes(name))) {
    const why = programOf(type).missing() ?? noModel(type, env);
    if (why === undefined) usable.push({ type, by });
    else passedOver.push(`${type}: ${by} names it, but ${why}`);
  }
  const problem =
    unknown.length > 0
      ? `${by} names ${unknown.join(", ")}, which is no adapter of this machine`
      : undefined;
  return { names, usable, passedOver, problem };
}

/**
 * Chooses the harness (decision 772). The first harness a variable names is the
 * choice whatever else is true of it, so a key never sends the work to an agent nobody named:
 * if its program is missing, `ofs doctor` fails on that. Every further harness counts as set up
 * only with its program here, since it would be given the review.
 */
export function chooseHarness(
  configured: string | undefined,
  env: NodeJS.ProcessEnv,
  programOf: (type: string) => HarnessProgram,
): HarnessChoice {
  const list = listedHarnesses(env, programOf);
  const byVariable = HARNESS_ORDER.flatMap((type) => {
    const { strip } = programOf(type);
    const by = (SET_UP_BY.get(type) ?? []).find(
      (name) => !strip.includes(name) && isSet(env, name),
    );
    return by === undefined ? [] : [{ type, by }];
  });
  // The list first, in its own order; then what a variable names and the list does not.
  const detected = [
    ...list.usable,
    ...byVariable.filter((d) => !list.names.includes(d.type)),
  ];
  const named = (env[DEFAULT_HARNESS_VARIABLE] ?? "").trim();
  const first = detected[0];
  const chosen: Pick<HarnessChoice, "type" | "source" | "by"> =
    configured !== undefined
      ? { type: configured, source: "configured" }
      : named !== ""
        ? { type: named, source: "env", by: DEFAULT_HARNESS_VARIABLE }
        : first !== undefined
          ? { type: first.type, source: "detected", by: first.by }
          : { type: HARNESS_ORDER[0] ?? "claude-code", source: "default" };
  const setUp = [chosen.type];
  const passedOver = [...list.passedOver];
  for (const { type, by } of detected) {
    if (type === chosen.type) continue;
    const why = programOf(type).missing() ?? noModel(type, env);
    if (why === undefined) setUp.push(type);
    else passedOver.push(`${type}: ${by} is set, but ${why}`);
  }
  const models: Record<string, RoleModels> = {};
  for (const type of setUp) models[type] = modelsOf(type, env);
  const choice: HarnessChoice = { ...chosen, setUp, passedOver, models };
  // A config that names the harness is a person's own: their factory or roles name the model.
  const problem =
    list.problem ??
    (chosen.source === "configured" ? undefined : noModel(chosen.type, env));
  if (problem !== undefined) choice.problem = problem;
  return choice;
}

/** The mapping a role gets by default: its harness and model (773). */
export function defaultRole(
  choice: Pick<HarnessChoice, "type" | "setUp" | "models">,
  role: string,
  author: string,
) {
  // A review goes to another agent than the change's, and to one that needs its model named
  // (a model a person serves) only when it is the only other one.
  const others = choice.setUp.filter((type) => type !== author);
  const reviewer =
    others.find((type) => !NEEDS_MODEL.includes(type)) ?? others[0];
  const adapter = (role === "reviewer" ? reviewer : undefined) ?? choice.type;
  const kind =
    role === "reviewer"
      ? "reviewer"
      : role === "implementer" || role === "worker"
        ? "implementer"
        : "other";
  return { adapter, model: choice.models[adapter]?.[kind] ?? "" };
}

/** Every variable `chooseHarness` looks at, by name: a test process starts without them. */
export function harnessVariables(): string[] {
  return [
    DEFAULT_HARNESS_VARIABLE,
    HARNESS_LIST_VARIABLE,
    ENV_FILE_NAMES,
    ...[...SET_UP_BY.values()].flat(),
    ...HARNESS_ORDER.map(modelVariable),
  ];
}

/** Why the chosen harness cannot run anything here: no adapter has its name, or it lacks its model. */
export function harnessProblem(
  choice: Pick<HarnessChoice, "type" | "problem">,
  known: readonly string[],
): string | undefined {
  if (known.includes(choice.type)) return choice.problem;
  return `not an adapter of this machine, which has ${known.join(", ")}`;
}

/** The choice in words, for `ofs doctor`: the harness and why, by the variable's name, never a value. */
export function harnessText(
  choice: Pick<
    HarnessChoice,
    "type" | "source" | "by" | "passedOver" | "problem"
  >,
  known: readonly string[] = [choice.type],
): string {
  const why =
    choice.source === "configured"
      ? "defaultHarness in the machine config"
      : choice.source === "env"
        ? `${choice.by ?? DEFAULT_HARNESS_VARIABLE} names it`
        : choice.source === "detected"
          ? `detected: ${choice.by ?? "a variable"} is set`
          : "the default: no variable says which agent is set up";
  const not = choice.passedOver.map((line) => `; not used, ${line}`).join("");
  const wrong = harnessProblem(choice, known);
  return `${choice.type} (${why})${wrong === undefined ? "" : `: ${wrong}`}${not}`;
}

/** What the config file keeps of the harness: a person's own choice, never one the runtime made. */
export function harnessToWrite(
  written: string | undefined,
  choice: Pick<HarnessChoice, "type" | "source"> | undefined,
): string | undefined {
  const own = choice?.source === "configured" ? undefined : choice?.type;
  return written === own ? undefined : written;
}

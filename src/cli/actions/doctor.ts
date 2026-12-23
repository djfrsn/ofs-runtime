/** The work of `ofs doctor`; `src/cli/commands/doctor.ts` declares the command. */
import { existsSync } from "node:fs";
import { buildCommandEnv, commandEnvNames } from "../../exec/command-env.js";
import {
  checkGhSignIn,
  checkGhStack,
  declaresDelivery,
  deliveryHost,
  usesStacks,
} from "../../deliver/doctor.js";
import { DELIVER_PERMISSIONS } from "../../deliver/identity.js";
import {
  claudeAdapterEntry,
  locateAdapter,
  resolveAdapters,
  type AdapterConfig,
} from "../../harness/adapters.js";
import { checkIdentities } from "../../identity/doctor.js";
import { machineIdentities } from "../../identity/machine.js";
import type { IdentityScope } from "../../identity/tokens.js";
import { identitiesUsed } from "../../identity/uses.js";
import { describeError } from "../../harness/errors.js";
import { listAdapterModels } from "../../harness/models.js";
import { roleAdapters } from "../../review/roles.js";
import { configPath } from "../../registry/config.js";
import { findCheckout } from "../../registry/registry.js";
import { git, workTreeRoot } from "../../registry/git.js";
import { repoLabel } from "../../registry/remote.js";
import {
  FactoryNotRunnableError,
  type Runtime,
} from "../../runtime/runtime.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { formatDiagnostic } from "../format.js";
import { json, withRuntime } from "../shared.js";

/** The flags of `ofs doctor`, as commander hands them over. */
export interface DoctorFlags {
  json?: boolean;
  sessions: boolean;
  offline?: boolean;
}

interface DoctorCheck {
  status: "ok" | "warn" | "fail";
  check: string;
  detail: string;
}

/** Where this machine's state lives and how that was chosen. */
interface HomeFacts {
  path: string;
  from: "OFS_HOME" | "default";
}

/** One adapter's sign-in check: a session opened with no prompt, or the agent's own error. */
interface SessionCheck {
  adapter: string;
  /** The agent opened a session here. */
  ok: boolean;
  /** Models it offers for a new session. Absent when no session opened. */
  models?: number;
  /** The agent's own error, shortened. Absent when a session opened. */
  error?: string;
  /** A registered factory's workers would use this adapter; otherwise a failure is a warning. */
  used: boolean;
}

/** Records the result of one check. */
type AddCheck = (
  status: DoctorCheck["status"],
  check: string,
  detail: string,
) => void;

type MachineConfig = ReturnType<Runtime["config"]>;
type FactoryEntry = MachineConfig["factories"][number];
type PreparedFactory = Awaited<ReturnType<Runtime["prepare"]>>;

const MIN_NODE_MAJOR = 24;

/** Characters of an agent's own error text a check line keeps. */
const MAX_AGENT_ERROR = 240;

/** The folder this machine's state is in, and whether `OFS_HOME` chose it. The first line printed. */
function checkHome(runtime: Runtime, add: AddCheck): HomeFacts {
  const set = (runtime.env["OFS_HOME"] ?? "").trim() !== "";
  add(
    "ok",
    "home",
    `${runtime.home} (${set ? "from OFS_HOME" : "the default; set OFS_HOME to put it elsewhere"})`,
  );
  return { path: runtime.home, from: set ? "OFS_HOME" : "default" };
}

function checkNode(add: AddCheck): void {
  const major = Number(process.versions.node.split(".")[0]);
  add(
    major >= MIN_NODE_MAJOR ? "ok" : "fail",
    "node",
    `v${process.versions.node}${major >= MIN_NODE_MAJOR ? "" : ` (needs ${MIN_NODE_MAJOR} or later)`}`,
  );
}

async function checkGit(runtime: Runtime, add: AddCheck): Promise<void> {
  try {
    const version = await git(runtime.cwd, ["--version"]);
    add(
      version.code === 0 ? "ok" : "fail",
      "git",
      version.stdout.trim() || "git did not answer",
    );
  } catch (error) {
    add("fail", "git", error instanceof Error ? error.message : String(error));
  }
}

/** Each repository the factory drives has a checkout that is still a git work tree. */
async function checkRepositories(
  config: MachineConfig,
  name: string,
  prepared: PreparedFactory,
  add: AddCheck,
): Promise<void> {
  for (const repo of prepared.effective.repositories.filter(
    (r) => !r.deferred,
  )) {
    const checkout = findCheckout(config, repo);
    const label = `${name} repository ${repoLabel(repo)}`;
    if (checkout === undefined)
      add(
        "fail",
        label,
        `no checkout; map it with: ofs checkout ${repoLabel(repo)} <dir>`,
      );
    else if ((await workTreeRoot(checkout)) === undefined)
      add("fail", label, `${checkout} is not a git work tree any more`);
    else add("ok", label, checkout);
  }
}

/** What `--offline` says instead of a check it did not run. */
const NOT_OFFLINE = "not checked (--offline): it asks the host";

/**
 * A factory that declares a delivery (`x-ofs.deliver`) needs `gh`, signed in for the host of the
 * remote a delivery would push to. That remote is chosen by the same rule the delivery uses
 * (`origin`, else the checkout's only remote), so the host checked here is the host used there;
 * a checkout whose remote is not a forge URL (or none mapped) is checked without a host. A
 * factory whose log holds a task started on top of another one needs the `gh stack` extension
 * too. No credential is read or printed (docs/delivery.md).
 *
 * `--offline` starts no `gh` at all: `gh auth status` asks the host whether the sign-in is good,
 * and `gh` checks for a new release of itself on any run that is not told otherwise
 * (decision 328).
 */
async function checkDelivery(
  runtime: Runtime,
  config: MachineConfig,
  at: { name: string; prepared: PreparedFactory; offline: boolean },
  add: AddCheck,
): Promise<void> {
  const { name, prepared, offline } = at;
  if (!declaresDelivery(prepared.effective)) return;
  const env = buildCommandEnv({
    parent: runtime.env,
    pass: config.commands.env.pass,
  });
  let host: string | undefined;
  for (const repo of prepared.effective.repositories.filter(
    (r) => !r.deferred,
  )) {
    const checkout = findCheckout(config, repo);
    if (checkout === undefined) continue;
    host = (await deliveryHost(checkout)) ?? host;
  }
  if (offline) add("ok", `${name} delivery`, `${NOT_OFFLINE}: gh auth status`);
  else {
    const result = await checkGhSignIn(env, host, runtime.cwd);
    add(result.status, `${name} delivery`, result.detail);
  }
  await checkFactoryIdentities(
    runtime,
    config,
    { name, prepared, host, offline },
    add,
  );
  // The extension is needed only where stacks are: a factory that has never started a task on
  // top of another one needs nothing of it, and nothing of it is run (docs/delivery.md).
  if (!usesStacks(prepared.store)) return;
  if (offline) {
    add("ok", `${name} stacks`, `${NOT_OFFLINE}: gh extension list`);
    return;
  }
  const stack = await checkGhStack(env, runtime.cwd);
  add(stack.status, `${name} stacks`, stack.detail);
}

/**
 * The identities a factory's delivering stages name (`x-ofs.deliver.as`): whether this machine
 * declares each one and whether its source answers. The name, the kind of source and `ok` or the
 * reason — never a token and never anything of a key file (docs/delivery.md).
 */
async function checkFactoryIdentities(
  runtime: Runtime,
  config: MachineConfig,
  at: {
    name: string;
    prepared: PreparedFactory;
    host: string | undefined;
    offline: boolean;
  },
  add: AddCheck,
): Promise<void> {
  const used = identitiesUsed(at.prepared.effective);
  if (used.length === 0) return;
  const repository = at.prepared.effective.repositories.find(
    (r) => !r.deferred,
  )?.name;
  let scope: IdentityScope | undefined;
  if (repository !== undefined) {
    scope = { repository, permissions: DELIVER_PERMISSIONS };
    if (at.host !== undefined) scope.host = at.host;
  }
  const checks = await checkIdentities({
    identities: machineIdentities(config, runtime.env, runtime.forge),
    used,
    scope,
    offline: at.offline,
  });
  for (const check of checks)
    add(check.status, `${at.name} identity ${check.name}`, check.detail);
}

/** One registered factory: its folder, whether it is valid, and its repositories. Notes the harness types its workers use. */
async function checkFactory(
  runtime: Runtime,
  config: MachineConfig,
  entry: FactoryEntry,
  state: { used: Set<string>; offline: boolean },
  add: AddCheck,
): Promise<void> {
  const name = `factory ${entry.name} (${entry.id})`;
  // A factory read from a branch needs no folder in the checkout (417).
  if (entry.source === undefined && !existsSync(entry.path)) {
    add("fail", name, `the factory folder is gone: ${entry.path}`);
    return;
  }
  try {
    // `--offline` reaches no remote: a branch source is read as it was last fetched (417).
    const prepared = await runtime.prepare(
      entry,
      state.offline
        ? await runtime.source(entry, undefined, {
            withState: false,
            fetch: false,
          })
        : undefined,
    );
    for (const w of Object.values(prepared.effective.workers))
      state.used.add(w.harness.type);
    // Warnings are printed in full: one of them says which workers run on the factory's
    // own adapter and model instead of a role mapping (`roles/partial`, docs/review.md).
    const count = prepared.warnings.length;
    add(
      "ok",
      name,
      [
        `valid${count ? ` (${count} warning${count === 1 ? "" : "s"})` : ""}`,
        ...prepared.warnings.map((d) => `  ${formatDiagnostic(d)}`),
      ].join("\n"),
    );
    await checkRepositories(config, name, prepared, add);
    await checkDelivery(
      runtime,
      config,
      { name, prepared, offline: state.offline },
      add,
    );
    await runtime.release(entry);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    // Every diagnostic, warnings included: a factory that cannot run here still has to
    // say which workers run on its own adapter and model (`roles/partial`).
    const diagnostics =
      error instanceof FactoryNotRunnableError ? error.diagnostics : [];
    add(
      "fail",
      name,
      [detail, ...diagnostics.map((d) => `  ${formatDiagnostic(d)}`)].join(
        "\n",
      ),
    );
  }
}

/** Each adapter of the machine config is found; a missing one fails only when a factory uses it. */
function checkAdapters(
  runtime: Runtime,
  config: MachineConfig,
  used: ReadonlySet<string>,
  add: AddCheck,
): void {
  const { adapters } = resolveAdapters(config.adapters);
  for (const [type, adapter] of Object.entries(adapters).toSorted(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const { found, what } = locateAdapter(adapter, runtime.env);
    if (found) add("ok", `adapter ${type}`, what);
    else
      add(
        used.has(type) ? "fail" : "warn",
        `adapter ${type}`,
        `${what}${used.has(type) ? "" : " (no registered factory uses it)"}`,
      );
  }
}

/** The agent's own error text on one line, cut to what a person can act on. */
function shortenAgentError(error: unknown): string {
  const line = describeError(error).replace(/\s+/g, " ").trim();
  if (line.length <= MAX_AGENT_ERROR) return line;
  const cut = line.slice(0, MAX_AGENT_ERROR);
  const space = cut.lastIndexOf(" ");
  return `${(space > 0 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * One adapter's sign-in: `listAdapterModels` starts the agent as a run does and opens a session
 * with no prompt, so nothing is spent. The agent's own error is reported as it comes.
 */
async function checkOneSession(
  runtime: Runtime,
  type: string,
  adapter: AdapterConfig,
  at: { used: boolean; hint: string },
  add: AddCheck,
): Promise<SessionCheck> {
  const { used } = at;
  const label = `sign-in ${type}`;
  try {
    const found = await listAdapterModels(type, adapter, { env: runtime.env });
    const count = found.models.length;
    add(
      "ok",
      label,
      `signed in and usable (${count} model${count === 1 ? "" : "s"} offered)`,
    );
    return { adapter: type, ok: true, models: count, used };
  } catch (error) {
    const text = shortenAgentError(error);
    add(
      used ? "fail" : "warn",
      label,
      `${text}${used ? at.hint : " (no registered factory uses it)"}`,
    );
    return { adapter: type, ok: false, error: text, used };
  }
}

/**
 * What a person whose only agent is another one reads when the default harness is not signed in:
 * one signed-in agent is enough (decision D-one-harness-1), and workers that name no harness run
 * on `defaultHarness`. Names the agents installed here as programs; empty when there is none.
 */
function otherAgentHint(
  failed: string,
  adapters: Readonly<Record<string, AdapterConfig>>,
  env: NodeJS.ProcessEnv,
): string {
  const installed = Object.entries(adapters)
    .filter(
      ([type, adapter]) =>
        type !== failed &&
        // Claude Code's adapter is part of this package: being there says nothing of a sign-in.
        adapter.args[0] !== claudeAdapterEntry() &&
        locateAdapter(adapter, env).found,
    )
    .map(([type]) => type)
    .toSorted((a, b) => a.localeCompare(b));
  const first = installed[0];
  if (first === undefined) return "";
  return `\n  one signed-in agent is enough, and ${installed.join(" and ")} ${installed.length === 1 ? "is" : "are"} installed here: to run the workers that name no harness on ${installed.length === 1 ? "it" : first}, set \`defaultHarness: ${first}\` in ${configPath(env)} and give the factory a model it offers (ofs models ${first})`;
}

/**
 * Every adapter a registered factory's workers or this machine's role mapping would use opens a
 * session with no prompt. One adapter's failure does not stop the others; an adapter whose
 * program was not found is left out, because the check above it already said so.
 */
async function checkSessions(
  runtime: Runtime,
  config: MachineConfig,
  used: ReadonlySet<string>,
  add: AddCheck,
): Promise<SessionCheck[]> {
  const { adapters } = resolveAdapters(config.adapters);
  const wanted = new Set([...used, ...roleAdapters(config.roles ?? {})]);
  const results: SessionCheck[] = [];
  for (const type of [...wanted].toSorted((a, b) => a.localeCompare(b))) {
    const adapter = adapters[type];
    if (!adapter || !locateAdapter(adapter, runtime.env).found) continue;
    results.push(
      await checkOneSession(
        runtime,
        type,
        adapter,
        {
          used: used.has(type),
          hint:
            type === config.defaultHarness
              ? otherAgentHint(type, adapters, runtime.env)
              : "",
        },
        add,
      ),
    );
  }
  return results;
}

function printChecks(
  io: CliIO,
  checks: readonly DoctorCheck[],
  failed: boolean,
): void {
  for (const c of checks)
    io.stdout(`${c.status.padEnd(4)}  ${c.check}: ${c.detail}\n`);
  io.stdout(failed ? "some checks failed\n" : "all checks passed\n");
}

/**
 * The names a command the runtime runs for a factory (a check, a gate's `openIf`, a proof) would be given
 * on this machine. Names only, never a value: a tool that needs a variable it does not find is
 * then one list away from the reason. Pass more with `commands.env.pass` (docs/config.md).
 */
function printCommandEnv(io: CliIO, names: readonly string[]): void {
  io.stdout("\ncommand environment\n");
  io.stdout(
    "      the names a check, an openIf command or a proof command gets here (values are never shown or logged):\n",
  );
  io.stdout(`      ${names.join(", ")}\n`);
  io.stdout(
    "      OFS_TASK_ID, OFS_STAGE and the task's OFS_TASK_BASE are added per command; everything else is left out.\n",
  );
  io.stdout(
    "      a proof command also gets its own OFS_* variables (docs/proof.md) and never the agents' model credentials.\n",
  );
}

/** The work of `ofs doctor`: checks this machine without sending a prompt to any model. */
export function doctorAction(
  context: CliContext,
  opts: DoctorFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    const checks: DoctorCheck[] = [];
    const add: AddCheck = (status, check, detail) =>
      void checks.push({ status, check, detail });

    const home = checkHome(runtime, add);
    checkNode(add);
    await checkGit(runtime, add);
    const config = runtime.config();
    add(
      "ok",
      "config",
      `factories: ${config.factories.length}, checkouts: ${Object.keys(config.checkouts).length}, parallel runs: ${config.limits.parallelRuns}`,
    );
    const { keepDays, keepPolls } = config.triggers;
    add(
      "ok",
      "poll log",
      `a poll's record is kept ${keepDays} day${keepDays === 1 ? "" : "s"}, and the last ${keepPolls} poll${keepPolls === 1 ? "" : "s"} of each automation whatever their age (triggers.keepDays, triggers.keepPolls)`,
    );
    const used = new Set<string>();
    const offline = opts.offline === true;
    for (const entry of config.factories)
      await checkFactory(
        runtime,
        config,
        entry,
        // `--offline` makes no request at all, so the App check of an identity leaves out
        // the one request to the forge it would otherwise make (docs/cli.md).
        { used, offline },
        add,
      );
    checkAdapters(runtime, config, used, add);
    const openSessions = opts.sessions && !offline;
    const sessions = openSessions
      ? await checkSessions(runtime, config, used, add)
      : [];
    if (!openSessions)
      add(
        "ok",
        "sign-in",
        `not checked (${offline ? "--offline" : "--no-sessions"})`,
      );
    const commandEnv = commandEnvNames({
      parent: runtime.env,
      pass: config.commands.env.pass,
    });

    const failed = checks.some((c) => c.status === "fail");
    if (opts.json)
      json(context.io, {
        ok: !failed,
        home,
        sessions,
        checks,
        commandEnv,
      });
    else {
      printChecks(context.io, checks, failed);
      printCommandEnv(context.io, commandEnv);
    }
    return failed ? EXIT.failed : EXIT.ok;
  });
}

/**
 * The checks of `ofs doctor`, for whoever asks: the command (`src/cli/actions/doctor.ts`) and the
 * control room's read of them (`src/ui/server/doctor-read.ts`). What differs between the two is
 * how a factory is read, and that is the `DoctorHost`'s: the command prepares it as a run does;
 * the control room, which may reach nothing that runs a task, only reads it.
 */
import { existsSync } from "node:fs";
import { withDiagnostics } from "../cli/format.js";
import {
  checkGhDelivery,
  checkGhStack,
  declaredDeliveries,
  deliveryRemote,
  usesStacks,
} from "../deliver/doctor.js";
import { DELIVER_PERMISSIONS } from "../deliver/identity.js";
import { buildCommandEnv } from "../exec/command-env.js";
import { POLL_KEEP } from "../exec/poll-types.js";
import {
  locateAdapter,
  otherAgentHint,
  resolveAdapters,
  type AdapterConfig,
} from "../harness/adapters.js";
import { credentialText, harnessProblem, harnessText } from "../harness/env.js";
import { describeError } from "../harness/errors.js";
import { oldVariables } from "../harness/old-variables.js";
import { DEFAULT_IDENTITY } from "../identity/config.js";
import { machineIdentities } from "../identity/machine.js";
import type { IdentityScope } from "../identity/tokens.js";
import { identitiesUsed } from "../identity/uses.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import { git, workTreeRoot } from "../registry/git.js";
import { findCheckout } from "../registry/registry.js";
import { repoLabel, type RemoteRepo } from "../registry/remote.js";
import { roleAdapters } from "../review/roles.js";
import { offerQuality } from "./quality-scorer.js";
import type {
  DoctorCheck,
  DoctorHost,
  DoctorScope,
  HomeFacts,
  MachineHost,
  SessionCheck,
  UsableFactory,
} from "./types.js";

/** Records the result of one check. */
export type AddCheck = (
  status: DoctorCheck["status"],
  check: string,
  detail: string,
  withoutFolder?: string,
) => void;

const MIN_NODE_MAJOR = 24;

/** Characters of an agent's own error text a check line keeps. */
const MAX_AGENT_ERROR = 240;

function adder(checks: DoctorCheck[]): AddCheck {
  return (status, check, detail, withoutFolder) => {
    const one: DoctorCheck = { status, check, detail };
    if (withoutFolder !== undefined) one.withoutFolder = withoutFolder;
    checks.push(one);
  };
}

/** The folder this machine's state is in, and whether `OFS_HOME` chose it. The first line printed. */
function checkHome(host: MachineHost, add: AddCheck): HomeFacts {
  const set = (host.env["OFS_HOME"] ?? "").trim() !== "";
  add(
    "ok",
    "home",
    `${host.home} (${set ? "from OFS_HOME" : "the default; set OFS_HOME to put it elsewhere"})`,
  );
  return { path: host.home, from: set ? "OFS_HOME" : "default" };
}

function checkNode(add: AddCheck): void {
  const major = Number(process.versions.node.split(".")[0]);
  add(
    major >= MIN_NODE_MAJOR ? "ok" : "fail",
    "node",
    `v${process.versions.node}${major >= MIN_NODE_MAJOR ? "" : ` (needs ${MIN_NODE_MAJOR} or later)`}`,
  );
}

async function checkGit(host: MachineHost, add: AddCheck): Promise<void> {
  try {
    const version = await git(host.cwd, ["--version"]);
    add(
      version.code === 0 ? "ok" : "fail",
      "git",
      version.stdout.trim() || "git did not answer",
    );
  } catch (error) {
    add("fail", "git", error instanceof Error ? error.message : String(error));
  }
}

/** Each repository the factory drives has a checkout that is still a git work tree. Notes those. */
async function checkRepositories(
  config: MachineConfig,
  name: string,
  prepared: UsableFactory,
  checkouts: Set<string>,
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
    else {
      checkouts.add(checkout);
      add("ok", label, checkout, "its checkout is a git work tree");
    }
  }
}

/** What `--offline` says instead of a check it did not run. */
const NOT_OFFLINE = "not checked (--offline): it asks the host";

/**
 * A factory that declares a delivery (`x-ofs.deliver`) needs `gh`, signed in for the host of the
 * remote a delivery would push to. That remote is chosen by the same rule the delivery uses
 * (`origin`, else the checkout's only remote), so the host checked here is the host used there;
 * a checkout whose remote is not a forge URL (or none mapped) is checked without a host. On that
 * remote's repository `gh` is then tried on a pull request, which changes nothing. A factory whose
 * log holds a task started on top of another one needs the `gh stack` extension too. No credential
 * is read or printed (docs/delivery.md).
 *
 * `--offline` starts no `gh` at all: `gh auth status` asks the host whether the sign-in is good,
 * and `gh` checks for a new release of itself on any run that is not told otherwise
 * (decision 328).
 */
async function checkDelivery(
  host: DoctorHost,
  config: MachineConfig,
  at: { name: string; prepared: UsableFactory; offline: boolean },
  add: AddCheck,
): Promise<void> {
  const { name, prepared, offline } = at;
  const deliveries = declaredDeliveries(prepared.effective);
  if (deliveries.length === 0) return;
  const env = buildCommandEnv({
    parent: host.env,
    pass: config.commands.env.pass,
  });
  let remote: RemoteRepo | undefined;
  for (const repo of prepared.effective.repositories.filter(
    (r) => !r.deferred,
  )) {
    const checkout = findCheckout(config, repo);
    if (checkout === undefined) continue;
    remote = (await deliveryRemote(checkout)) ?? remote;
  }
  const forgeHost = remote?.host;
  if (offline)
    add(
      "ok",
      `${name} delivery`,
      `${NOT_OFFLINE}: gh auth status, gh pr list, gh pr view`,
    );
  else {
    const ownSignIn = deliveries.some(
      ({ as }) => as === undefined || as === DEFAULT_IDENTITY,
    );
    const result = await checkGhDelivery(env, host.cwd, { remote, ownSignIn });
    add(result.status, `${name} delivery`, result.detail, result.withoutFolder);
  }
  await checkFactoryIdentities(
    host,
    config,
    { name, prepared, forgeHost, offline },
    add,
  );
  // The extension is needed only where stacks are: a factory that has never started a task on
  // top of another one needs nothing of it, and nothing of it is run (docs/delivery.md).
  if (prepared.store === undefined || !usesStacks(prepared.store)) return;
  if (offline) {
    add("ok", `${name} stacks`, `${NOT_OFFLINE}: gh extension list`);
    return;
  }
  const stack = await checkGhStack(env, host.cwd);
  add(stack.status, `${name} stacks`, stack.detail);
}

/**
 * The identities a factory's delivering stages name (`x-ofs.deliver.as`): whether this machine
 * declares each one and whether its source answers. The name, the kind of source and `ok` or the
 * reason — never a token and never anything of a key file (docs/delivery.md).
 */
async function checkFactoryIdentities(
  host: DoctorHost,
  config: MachineConfig,
  at: {
    name: string;
    prepared: UsableFactory;
    forgeHost: string | undefined;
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
    if (at.forgeHost !== undefined) scope.host = at.forgeHost;
  }
  // Loaded here: most factories name no identity (373).
  const { checkIdentities } = await import("../identity/doctor.js");
  const checks = await checkIdentities({
    identities: machineIdentities(config, host.env, host.forge),
    used,
    scope,
    offline: at.offline,
  });
  for (const check of checks)
    add(check.status, `${at.name} identity ${check.name}`, check.detail);
}

/** One registered factory: its folder, whether it is valid, and its repositories. Notes the harness types its workers use. */
async function checkFactory(
  host: DoctorHost,
  config: MachineConfig,
  entry: RegisteredFactory,
  state: { used: Set<string>; checkouts: Set<string>; offline: boolean },
  add: AddCheck,
): Promise<void> {
  const name = `factory ${entry.name} (${entry.id})`;
  // A factory read from a branch needs no folder in the checkout (417).
  if (entry.source === undefined && !existsSync(entry.path)) {
    add("fail", name, `the factory folder is gone: ${entry.path}`);
    return;
  }
  // Said also of a factory that cannot run here, which its old files may be the reason of.
  const { behindText, sourceBehind } = await import(
    "../registry/source-behind.js"
  );
  const behind = await sourceBehind(entry);
  if (behind !== undefined) add("warn", `${name} files`, behindText(behind));
  try {
    const prepared = await host.factory(entry);
    if ("problem" in prepared) {
      // Every diagnostic, warnings included: a factory that cannot run here still has to
      // say which workers run on its own adapter and model (`roles/partial`).
      add(
        prepared.unchecked ? "warn" : "fail",
        name,
        withDiagnostics(prepared.problem, prepared.diagnostics),
      );
      return;
    }
    for (const w of Object.values(prepared.effective.workers))
      state.used.add(w.harness.type);
    // Warnings are printed in full: one of them says which workers run on the factory's
    // own adapter and model instead of a role mapping (`roles/partial`, docs/review.md).
    const count = prepared.warnings.length;
    add(
      "ok",
      name,
      withDiagnostics(
        `valid${count ? ` (${count} warning${count === 1 ? "" : "s"})` : ""}`,
        prepared.warnings,
      ),
    );
    await checkRepositories(config, name, prepared, state.checkouts, add);
    const at = { name, prepared, offline: state.offline };
    await checkDelivery(host, config, at, add);
    const { checkBrowsers } = await import("./browser.js");
    await checkBrowsers(host, config, at, add);
    offerQuality(entry.path, name, prepared.effective, add);
    await host.release?.(entry);
  } catch (error) {
    add("fail", name, error instanceof Error ? error.message : String(error));
  }
}

/** Each adapter of the machine config is found; a missing one fails only when a factory uses it. */
function checkAdapters(
  host: DoctorHost,
  config: MachineConfig,
  used: ReadonlySet<string>,
  add: AddCheck,
): void {
  const { adapters } = resolveAdapters(config.adapters);
  for (const [type, adapter] of Object.entries(adapters).toSorted(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const { found, what } = locateAdapter(adapter, host.env);
    const paid = credentialText(type, adapter, host.env);
    if (found) add("ok", `adapter ${type}`, `${what}${paid}`);
    else
      add(
        used.has(type) ? "fail" : "warn",
        `adapter ${type}`,
        `${what}${used.has(type) ? "" : " (no registered factory uses it)"}`,
      );
  }
}

/** The agent's own error text on one line, cut to what a person can act on. */
function shortenAgentError(host: DoctorHost, error: unknown): string {
  const text = describeError(error);
  const line = (host.clean?.(text) ?? text).replace(/\s+/g, " ").trim();
  if (line.length <= MAX_AGENT_ERROR) return line;
  const cut = line.slice(0, MAX_AGENT_ERROR);
  const space = cut.lastIndexOf(" ");
  return `${(space > 0 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * One adapter's sign-in: `listAdapterModels` starts the agent as a run does and opens a session
 * with no prompt, so nothing is spent. The agent's own error is reported as it comes. A session
 * that opens does not show that the sign-in still works: an agent may open one, and list its
 * models, with a sign-in that has expired. So one that can say when its sign-in ends is asked, and
 * of every other the line says that it is not known (D-first-trouble-2).
 */
async function checkOneSession(
  host: DoctorHost,
  type: string,
  adapter: AdapterConfig,
  at: { used: boolean; hint: string },
  add: AddCheck,
): Promise<SessionCheck> {
  const { used } = at;
  const label = `sign-in ${type}`;
  // Loaded here: a doctor that opens no session needs none of it (373).
  const { listAdapterModels } = await import("../harness/models.js");
  const { askSignIn } = await import("./sign-in.js");
  // Asked first: with an expired sign-in the session may not open, and its error need not say why.
  const fact = await askSignIn(adapter, host.env);
  const again = adapter.ways?.signIn?.again;
  if (fact.state === "expired") {
    const text = `the sign-in has expired: by the agent's own word it lasted until ${fact.until} at the latest`;
    add(
      used ? "fail" : "warn",
      label,
      `${text}; run: ${again}${used ? at.hint : " (no registered factory uses it)"}`,
    );
    return { adapter: type, ok: false, error: text, used };
  }
  try {
    const found = await listAdapterModels(type, adapter, { env: host.env });
    const count = found.models.length;
    const opens = `(${count} model${count === 1 ? "" : "s"} offered)`;
    if (fact.state === "none")
      add(
        "warn",
        label,
        `a session opens ${opens}, and the agent says that nobody is signed in, so a turn fails unless your own provider needs no sign-in; run: ${again}`,
      );
    else
      add(
        "ok",
        label,
        `the sign-in is there, as far as opening a session shows ${opens}, and was not tried with a model: ${fact.state === "lasts" ? `the agent expects it to last until ${fact.until} at the latest, and whether it still works is not known` : "whether it has expired is not known, and an expired one can look the same"}`,
      );
    return { adapter: type, ok: true, models: count, used };
  } catch (error) {
    const text = shortenAgentError(host, error);
    add(
      used ? "fail" : "warn",
      label,
      `${text}${used ? at.hint : " (no registered factory uses it)"}`,
    );
    return { adapter: type, ok: false, error: text, used };
  }
}

/**
 * Every adapter a registered factory's workers or this machine's role mapping would use opens a
 * session with no prompt. One adapter's failure does not stop the others; an adapter whose
 * program was not found is left out, because the check above it already said so.
 */
async function checkSessions(
  host: DoctorHost,
  config: MachineConfig,
  used: ReadonlySet<string>,
  add: AddCheck,
): Promise<SessionCheck[]> {
  const { adapters } = resolveAdapters(config.adapters);
  const wanted = new Set([...used, ...roleAdapters(config.roles ?? {})]);
  const results: SessionCheck[] = [];
  for (const type of [...wanted].toSorted((a, b) => a.localeCompare(b))) {
    const adapter = adapters[type];
    if (!adapter || !locateAdapter(adapter, host.env).found) continue;
    results.push(
      await checkOneSession(
        host,
        type,
        adapter,
        {
          used: used.has(type),
          hint: otherAgentHint(type, adapters, host, config.harness),
        },
        add,
      ),
    );
  }
  return results;
}

/** The checks that need no machine config: the home, Node, git and, on Windows, the agents' watch. */
export async function checkMachine(
  host: MachineHost,
): Promise<{ home: HomeFacts; checks: DoctorCheck[] }> {
  const checks: DoctorCheck[] = [];
  const add = adder(checks);
  const home = checkHome(host, add);
  checkNode(add);
  await checkGit(host, add);
  if (process.platform === "win32") {
    const { checkAgentWatch } = await import("./agent-watch.js");
    checks.push(await checkAgentWatch(host.env));
  }
  return { home, checks };
}

/** Every other check, in the order `ofs doctor` prints them. Sends no prompt to any model. */
export async function checkConfigured(
  host: DoctorHost,
  config: MachineConfig,
  scope: DoctorScope,
): Promise<{ sessions: SessionCheck[]; checks: DoctorCheck[] }> {
  const checks: DoctorCheck[] = [];
  const add = adder(checks);
  const known = Object.keys(resolveAdapters(config.adapters).adapters);
  add(
    harnessProblem(config.harness, known) === undefined ? "ok" : "fail",
    "config",
    `factories: ${config.factories.length}, checkouts: ${Object.keys(config.checkouts).length}, parallel runs: ${config.limits.parallelRuns}, harness: ${harnessText(config.harness, known)}`,
  );
  for (const { name, instead } of oldVariables(host.env, config.harness, known))
    add("warn", `variable ${name}`, `works for one version; ${instead}`);
  for (const { name, instead } of config.oldNames ?? [])
    add("warn", `config ${name}`, `works for one version; ${instead}`);
  if (existsSync(`${host.home}/control-room.json`))
    (await import("../cli/actions/doctor-control-room.js")).addTo(
      checks,
      host.env,
    );
  add(
    "ok",
    "poll log",
    `a poll's record is kept ${POLL_KEEP.days} days, and the last ${POLL_KEEP.polls} polls of each automation whatever their age`,
  );
  const used = new Set<string>();
  const checkouts = new Set<string>();
  const { offline } = scope;
  for (const entry of config.factories)
    await checkFactory(
      host,
      config,
      entry,
      // `--offline` makes no request at all, so the App check of an identity leaves out
      // the one request to the forge it would otherwise make (docs/cli.md).
      { used, checkouts, offline },
      add,
    );
  // Whether the default branch's checks are green is the forge's to say (624).
  if (offline)
    add("ok", "default branch checks", `${NOT_OFFLINE}: gh api graphql`);
  else {
    const branches = await import("../cli/actions/doctor-default-branch.js");
    await branches.addTo(checks, checkouts, {
      env: host.env,
      cwd: host.cwd,
      pass: config.commands.env.pass,
    });
  }
  checkAdapters(host, config, used, add);
  const openSessions = scope.sessions && !offline;
  const sessions = openSessions
    ? await checkSessions(host, config, used, add)
    : [];
  if (!openSessions)
    add(
      "ok",
      "sign-in",
      `not checked (${offline ? "--offline" : "--no-sessions"})`,
    );
  return { sessions, checks };
}

/**
 * The factory registry: which factories this machine runs, where their roots are, and where the
 * repositories they drive are checked out. Stored in the machine config.
 */
import { existsSync, statSync } from "node:fs";
import { sep } from "node:path";
import { factoryId } from "../exec/home.js";
import type { Diagnostic, RepoRef } from "../model/types.js";
import {
  componentSourceOptions,
  readConfig,
  updateConfig,
  type MachineConfig,
  type RegisteredFactory,
} from "./config.js";
import { realPath, remotes, workTreeRoot } from "./git.js";
import type { BranchCommit } from "./factory-source.js";
import type { SourceChoice } from "./register-source.js";
import {
  checkoutFor,
  describeRemote,
  formatCheckoutKey,
  keyMatches,
  parseCheckoutKey,
  remoteMatches,
  repoLabel,
  type CheckoutKey,
} from "./remote.js";

/** A usage or configuration problem in choosing or registering a factory. */
export class RegistryError extends Error {
  readonly diagnostics: Diagnostic[];
  /**
   * The factories the current directory identifies, when it identifies **several** rather than
   * none. A caller that would otherwise go on without a factory — the ticket key lookup of the
   * CLI (`src/cli/task-ref.ts`, decision 403) — must refuse instead, and says which ones
   * these are: a name of one of several factories may not be guessed.
   */
  readonly ambiguous?: readonly RegisteredFactory[];

  constructor(
    message: string,
    diagnostics: Diagnostic[] = [],
    options: { ambiguous?: readonly RegisteredFactory[] } = {},
  ) {
    super(message);
    this.diagnostics = diagnostics;
    if (options.ambiguous !== undefined) this.ambiguous = options.ambiguous;
  }
}

export type { RegisteredFactory };

function describeFactory(f: RegisteredFactory): string {
  return `${f.name} (${f.id}) at ${f.path}`;
}

function candidatesText(factories: readonly RegisteredFactory[]): string {
  if (factories.length === 0)
    return "No factory is registered. Register one with: ofs register <path>";
  return `Registered factories:\n${factories.map((f) => `  ${describeFactory(f)}`).join("\n")}`;
}

/**
 * The validator, loaded when a factory is validated and not when this module is: selecting a
 * registered factory (`selectFactory`, which every command does) does not validate anything, and
 * the validator is the largest import graph in the repository — the schemas, Ajv and the
 * component resolver (decision 373). Reading the files is `loader.ts`, which is the YAML
 * parser and nothing more.
 */
const validator = () => import("../load/index.js");

/**
 * The repositories a factory declares, read from its source: loaded when a command chooses a
 * factory by them or maps a checkout, as the loader they read with is (373).
 */
const declared = () => import("./factory-repositories.js");

// ---------------------------------------------------------------------------
// Checkouts
// ---------------------------------------------------------------------------

export interface CheckoutResult {
  key: string;
  path: string;
  warnings: string[];
}

/** Throws when registered factories declare the repository of a key without forge on several forges. */
async function refuseSeveralForges(
  key: CheckoutKey,
  config: MachineConfig,
): Promise<void> {
  const forges = new Set<string>();
  const { factoryRepositories } = await declared();
  for (const f of config.factories) {
    for (const repo of await factoryRepositories(f)) {
      if (keyMatches(key, repo) && repo.codeForge !== undefined)
        forges.add(repo.codeForge.toLowerCase());
    }
  }
  if (forges.size > 1) {
    throw new RegistryError(
      `${formatCheckoutKey(key)} is declared on several forges (${[...forges].toSorted().join(", ")}); name one: ${[
        ...forges,
      ]
        .toSorted()
        .map((f) => `${f}:${key.owner}/${key.name}`)
        .join(" or ")}`,
    );
  }
}

/** The warning for a checkout none of whose remotes is the key's repository; undefined when one is. */
function checkoutRemoteWarning(
  key: CheckoutKey,
  found: Awaited<ReturnType<typeof remotes>>,
): string | undefined {
  const probe: RepoRef = { owner: key.owner, name: key.name };
  if (key.forge !== undefined) probe.codeForge = key.forge;
  if (found.length === 0)
    return "the checkout has no remote of a known form; it cannot be matched by its remote";
  if (!found.some((r) => remoteMatches(probe, r.repo)))
    return `no remote of the checkout is ${formatCheckoutKey(key)} (remotes: ${found.map((r) => `${r.remote} = ${describeRemote(r.repo)}`).join(", ")})`;
  return undefined;
}

/** The mapping a key has now, found as `mapCheckout` finds it (keys compare without case). */
function currentCheckout(
  config: MachineConfig,
  keyText: string,
): string | undefined {
  const found = Object.entries(config.checkouts).find(
    ([existing]) => existing.toLowerCase() === keyText.toLowerCase(),
  );
  return found?.[1];
}

/**
 * The warning for a mapping that is being replaced: it names the registered factories that
 * declare the repository, the folder it pointed at and the folder it points at now. Undefined
 * when there was no mapping, when the folder is the same one again, or when no other registered
 * factory declares that repository (`exceptFactoryPath` is the factory the command itself acts
 * on, so `ofs register --checkout` does not warn about the factory being registered).
 */
async function replacedMappingWarning(
  key: CheckoutKey,
  next: string,
  config: MachineConfig,
  exceptFactoryPath: string | undefined,
): Promise<string | undefined> {
  const old = currentCheckout(config, formatCheckoutKey(key));
  if (old === undefined || old === next) return undefined;
  const users: string[] = [];
  const { factoryRepositories } = await declared();
  for (const f of config.factories) {
    if (f.path === exceptFactoryPath) continue;
    const repos = await factoryRepositories(f);
    if (repos.some((r) => keyMatches(key, r)))
      users.push(`${f.name} (${f.id})`);
  }
  if (users.length === 0) return undefined;
  return `${formatCheckoutKey(key)} was mapped to ${old}, which the registered ${
    users.length === 1 ? "factory" : "factories"
  } ${users.toSorted().join(", ")} ${users.length === 1 ? "declares" : "declare"}; it now points at ${next}`;
}

/** What `mapCheckout` needs besides the key and the directory. */
export interface MapCheckoutOptions {
  env?: NodeJS.ProcessEnv;
  /** The factory the command acts on: it is left out of the replaced-mapping warning. */
  exceptFactoryPath?: string;
}

/**
 * Maps a repository to a local checkout. The directory must be a git work tree (its top level is
 * recorded). Warns when no remote of the checkout is that repository, warns when it replaces the
 * mapping of a repository another registered factory declares (and replaces it anyway), and
 * refuses a key without forge that registered factories declare on several forges.
 */
export async function mapCheckout(
  rawKey: string,
  dir: string,
  options: MapCheckoutOptions = {},
): Promise<CheckoutResult> {
  const env = options.env ?? process.env;
  const key = parseCheckoutKey(rawKey);
  if (!key)
    throw new RegistryError(
      `${JSON.stringify(rawKey)} is not a repository: write owner/name, or forge:owner/name`,
    );
  if (!existsSync(dir) || !statSync(dir).isDirectory())
    throw new RegistryError(`${dir} is not a directory`);
  const top = await workTreeRoot(dir);
  if (top === undefined)
    throw new RegistryError(`${dir} is not a git work tree`);
  const warnings: string[] = [];
  if (top !== realPath(dir))
    warnings.push(`using the work tree's top level ${top}`);

  const config = readConfig(env);
  if (key.forge === undefined) await refuseSeveralForges(key, config);

  const remoteWarning = checkoutRemoteWarning(key, await remotes(top));
  if (remoteWarning !== undefined) warnings.push(remoteWarning);

  const replaced = await replacedMappingWarning(
    key,
    top,
    config,
    options.exceptFactoryPath,
  );
  if (replaced !== undefined) warnings.push(replaced);

  const keyText = formatCheckoutKey(key);
  updateConfig(env, (c) => {
    for (const existing of Object.keys(c.checkouts)) {
      if (existing.toLowerCase() === keyText.toLowerCase())
        delete c.checkouts[existing];
    }
    c.checkouts[keyText] = top;
  });
  return { key: keyText, path: top, warnings };
}

/** The checkout of a repository, from the config. */
export function findCheckout(
  config: MachineConfig,
  repo: RepoRef,
): string | undefined {
  return checkoutFor(config.checkouts, repo);
}

// ---------------------------------------------------------------------------
// Register / unregister
// ---------------------------------------------------------------------------

export interface RegisterResult {
  factory: RegisteredFactory;
  /** False when the factory was registered already (its entry is refreshed). */
  created: boolean;
  diagnostics: Diagnostic[];
  warnings: string[];
  checkouts: CheckoutResult[];
  /** Each non-deferred repository and its mapped checkout, if any. */
  repositories: Array<{ repo: string; checkout?: string }>;
}

/**
 * Validates the factory at `path`, from the source it will be read from (414), and records
 * it. `checkouts` maps `owner/name` keys to directories; `source` sets or resets the source.
 */
export async function registerFactory(
  path: string,
  options: {
    checkouts?: Record<string, string>;
    env?: NodeJS.ProcessEnv;
    source?: SourceChoice;
    /** Called with the factory's name before its source changes (414, 426); throws to refuse. */
    confirmSourceChange?: (factory: string) => void | Promise<void>;
  } = {},
): Promise<RegisterResult> {
  const env = options.env ?? process.env;
  // Loaded here: selecting a factory reads no git source (373).
  const sources = await import("./register-source.js");
  const config = readConfig(env);
  // A factory read from a branch needs no folder in the checkout (417).
  const at = sources.registeredFolder(path, config.factories, options.source);
  if ("refused" in at) throw new RegistryError(at.refused);
  const { root, existing, source } = at;
  if (sources.changesSource(existing, options.source))
    await options.confirmSourceChange?.(existing?.name ?? root);
  const chosen = await sources.registerSource(root, existing, source, env);
  if ("refused" in chosen) throw new RegistryError(chosen.refused);
  const { validateFactory } = await validator();
  const { effective, diagnostics } = await validateFactory(chosen.read.root, {
    defaultHarnessType: config.defaultHarness,
    ...componentSourceOptions(config, env),
  });
  if (!effective)
    throw new RegistryError(
      `the factory at ${root} is not valid; fix it and register again (see: ofs validate ${root})`,
      diagnostics,
    );
  const renamed = sources.renameProblem(
    existing,
    options.source,
    effective.name,
  );
  if (renamed !== undefined) throw new RegistryError(renamed);
  // Every role a worker declares (`x-role`) must be mapped on this machine (docs/review.md).
  // Loaded here, with the validator: choosing a factory checks no roles (373).
  const { roleDiagnostics } = await import("../review/machine.js");
  const roleErrors = roleDiagnostics(effective, config).filter(
    (d) => d.severity === "error",
  );
  if (roleErrors.length > 0) {
    throw new RegistryError(
      `the factory at ${root} declares roles this machine does not map; add them under \`roles\` in the machine config and register again`,
      roleErrors,
    );
  }

  const entry: RegisteredFactory = {
    id: factoryId({ name: effective.name, root }),
    name: effective.name,
    path: root,
  };
  if (chosen.source !== undefined) entry.source = chosen.source;
  const { confirmStartedSource } = await import("./started-source.js");
  await confirmStartedSource(existing, entry, env, options.confirmSourceChange);
  const warnings: string[] = [];
  let created = true;
  updateConfig(env, (c) => {
    const same = c.factories.find((f) => f.path === root);
    // The entry checked and validated against must still be the one replaced (414).
    const changed = sources.replacedProblem(same, existing);
    if (changed !== undefined) throw new RegistryError(changed);
    if (same) {
      delete same.source;
      created = false;
      if (same.id !== entry.id) {
        warnings.push(
          `the factory was renamed from ${same.name} to ${entry.name}: its id is now ${entry.id}; the state of ${same.id} is kept but no longer used`,
        );
      }
      Object.assign(same, entry);
    } else {
      c.factories.push(entry);
    }
    const homonyms = c.factories.filter(
      (f) => f.name === entry.name && f.path !== root,
    );
    if (homonyms.length > 0)
      warnings.push(
        `another registered factory is also named ${entry.name}; select these by id or path`,
      );
  });

  const checkouts: CheckoutResult[] = [];
  for (const [key, dir] of Object.entries(options.checkouts ?? {})) {
    checkouts.push(
      await mapCheckout(key, dir, { env, exceptFactoryPath: root }),
    );
  }

  const after = readConfig(env);
  const repositories = effective.repositories
    .filter((r) => !r.deferred)
    .map((r) => {
      const checkout = findCheckout(after, r);
      return checkout !== undefined
        ? { repo: repoLabel(r), checkout }
        : { repo: repoLabel(r) };
    });
  return {
    factory: entry,
    created,
    diagnostics,
    warnings,
    checkouts,
    repositories,
  };
}

/**
 * Removes a factory from the registry. Its state under `$OFS_HOME/factories/<id>` is kept.
 * `confirmRemoval` is called first when that state holds tasks, since registering the factory
 * again would find them under the same id (426); it throws to refuse.
 */
export async function unregisterFactory(
  selector: string,
  env: NodeJS.ProcessEnv = process.env,
  confirmRemoval?: (factory: RegisteredFactory) => void | Promise<void>,
): Promise<RegisteredFactory> {
  const target = findFactory(readConfig(env).factories, selector);
  const { holdsTasks } = await import("./started-source.js");
  if (holdsTasks({ name: target.name, root: target.path }, env))
    await confirmRemoval?.(target);
  updateConfig(env, (c) => {
    c.factories = c.factories.filter((f) => f.id !== target.id);
  });
  return target;
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

/** A factory by id, then by name, then by path. Throws a `RegistryError` listing the candidates. */
export function findFactory(
  factories: readonly RegisteredFactory[],
  selector: string,
): RegisteredFactory {
  const byId = factories.find((f) => f.id === selector);
  if (byId) return byId;
  const byName = factories.filter((f) => f.name === selector);
  const [onlyByName] = byName;
  if (byName.length === 1 && onlyByName !== undefined) return onlyByName;
  if (byName.length > 1) {
    throw new RegistryError(
      `several registered factories are named ${selector}; use the id or the path.\n${candidatesText(byName)}`,
    );
  }
  const path = realPath(selector);
  const byPath = factories.find((f) => f.path === path);
  if (byPath) return byPath;
  throw new RegistryError(
    `no registered factory matches ${JSON.stringify(selector)}.\n${candidatesText(factories)}`,
  );
}

function inside(dir: string, root: string): boolean {
  return dir === root || dir.startsWith(root.endsWith(sep) ? root : root + sep);
}

export interface SelectOptions {
  /** `--factory`: a name, id or path. */
  factory?: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /**
   * A task is created on the choice: a factory read from a remote-tracking branch is fetched
   * before its `repositories` are read, and the commit they were read at is put here by factory
   * id, so the task is created on the commit whose declaration chose it. Absent, the branch is
   * read as last fetched (417).
   */
  fetched?: Map<string, BranchCommit>;
}

/**
 * The factory a command acts on: `--factory` when given; else the registered factory whose root
 * holds the current directory; else the factory whose `repositories` hold the repository checked
 * out in the current directory (by its git remotes, or by a mapped checkout path), read from the
 * factory's source.
 */
export async function selectFactory(
  options: SelectOptions = {},
): Promise<RegisteredFactory> {
  const env = options.env ?? process.env;
  const factories = readConfig(env).factories;
  if (options.factory !== undefined)
    return findFactory(factories, options.factory);
  const cwd = realPath(options.cwd ?? process.cwd());

  const roots = factories
    .filter((f) => inside(cwd, f.path))
    .toSorted((a, b) => b.path.length - a.path.length);
  const [innermost] = roots;
  if (innermost !== undefined) return innermost;

  const top = await workTreeRoot(cwd);
  if (top === undefined) {
    throw new RegistryError(
      `the current directory is neither inside a registered factory nor in a git checkout; pass --factory <name | id | path>.\n${candidatesText(factories)}`,
    );
  }
  const config = readConfig(env);
  const mappedKeys: CheckoutKey[] = Object.entries(config.checkouts)
    .filter(([, dir]) => realPath(dir) === top)
    .map(([key]) => parseCheckoutKey(key))
    .filter((k): k is CheckoutKey => k !== undefined);

  const problems: string[] = [];
  const { factoryRepositories } = await declared();
  const candidates: { f: RegisteredFactory; repos: RepoRef[] }[] = [];
  for (const f of factories) {
    const repos = await factoryRepositories(f, options.fetched, problems);
    candidates.push({ f, repos });
  }
  const mapped = ({ repos }: { repos: RepoRef[] }) =>
    repos.some((r) => mappedKeys.some((k) => keyMatches(k, r)));
  // The remotes can only add a factory the mapping did not find: with none left, git is not asked.
  const settled = candidates.length === 1 && candidates.every(mapped);
  const found = settled ? [] : await remotes(top);
  const byRemote = (r: RepoRef) => found.some((x) => remoteMatches(r, x.repo));
  const matches = candidates
    .filter((c) => mapped(c) || c.repos.some(byRemote))
    .map(({ f }) => f);
  const [onlyMatch] = matches;
  if (matches.length === 1 && onlyMatch !== undefined) return onlyMatch;
  const what =
    found.length > 0
      ? found.map((r) => describeRemote(r.repo)).join(", ")
      : `the checkout at ${top}`;
  if (matches.length === 0) {
    // A factory whose source branch could not be read may be the one: say why (417).
    const unread = problems.map((p) => `\nnot read: ${p}`).join("");
    throw new RegistryError(
      `no registered factory drives ${what}; pass --factory <name | id | path>.${unread}\n${candidatesText(factories)}`,
    );
  }
  throw new RegistryError(
    `several registered factories drive ${what}; pass --factory <name | id | path>.\n${candidatesText(matches)}`,
    [],
    { ambiguous: matches },
  );
}

/**
 * The checks of `ofs doctor` for `GET /api/doctor`: the command's own (`src/doctor/checks.ts`) over
 * a home that is only read. A factory is read and validated as the map reads it: nothing is
 * fetched, copied or written, and no driver is built. Without a probe nothing outside this machine
 * is reached, as with `ofs doctor --offline`: no agent, no `gh`, no program that prints a token.
 */
import { checkConfigured, checkMachine } from "../../doctor/checks.js";
import type { DoctorCheck, DoctorHost } from "../../doctor/types.js";
import { withEnvFile } from "../../exec/home.js";
import { validateFactory } from "../../load/index.js";
import { isString } from "../../load/json.js";
import {
  componentSourceOptions,
  type MachineConfig,
  type RegisteredFactory,
} from "../../registry/config.js";
import {
  FactorySourceError,
  NotCopiedError,
  readSource,
} from "../../registry/factory-source.js";
import { checkOnMachine } from "../../runtime/machine-check.js";
import {
  machineSetUp,
  type DoctorCheckView,
  type DoctorResponse,
} from "./api/doctor-types.js";
import type { UiContext } from "./context.js";
import { cleaner, messageAndFix, withoutPaths } from "./doctor-text.js";

/** How long checks are kept after they were made, in ms. */
const KEEP_MS = 30_000;

/** The most entries of one list, and the most characters of one text, that are sent. */
const MAX_ENTRIES = 200;
const MAX_TEXT = 400;

/** The checks as they are sent, and how many were left out. */
interface Checked {
  checks: DoctorCheckView[];
  leftOut: number;
  checkedAt: string;
}

/** What the machine is set up as, made small, and how many entries of its lists were left out. */
interface Bounded {
  setUp: DoctorResponse;
  leftOut: number;
}

interface Kept {
  /** The config they were made under: an edit of the file ends them. */
  config: MachineConfig | undefined;
  /** When they were done, by the server's clock; undefined while they run. */
  at?: number;
  checked: Promise<Checked>;
}

/** The checks of each server, with a probe and without: one never stands in for the other. */
const kept = new WeakMap<UiContext, Map<boolean, Kept>>();

/** The machine config, or undefined when it cannot be used. */
function configOf(ctx: UiContext): MachineConfig | undefined {
  try {
    return ctx.home.config();
  } catch {
    return undefined;
  }
}

/** The factory as a run would find it, from its files as they are here. */
async function readFactory(
  ctx: UiContext,
  config: MachineConfig,
  entry: RegisteredFactory,
): ReturnType<DoctorHost["factory"]> {
  const { env } = ctx.home;
  const named = `factory ${entry.name} (${entry.id})`;
  let root: string;
  try {
    ({ root } = await readSource(entry, env, {
      withState: false,
      fetch: false,
      copy: false,
    }));
  } catch (error) {
    if (!(error instanceof FactorySourceError)) throw error;
    const unusable = { problem: error.message, diagnostics: [] };
    return error instanceof NotCopiedError
      ? { ...unusable, unchecked: true }
      : unusable;
  }
  const { effective: validated, diagnostics } = await validateFactory(root, {
    defaultHarnessType: config.defaultHarness,
    ...componentSourceOptions(config, env),
    offline: true,
  });
  if (!validated) return { problem: `${named} is not valid`, diagnostics };
  if (validated.name !== entry.name)
    return {
      problem: `factory.yaml now names the factory ${validated.name}, but it is registered as ${entry.name}; run: ofs register ${entry.path}`,
      diagnostics: [],
    };
  const { effective, problems } = checkOnMachine(validated, config, env);
  const errors = problems.filter((d) => d.severity === "error");
  const warnings = [...diagnostics, ...problems].filter(
    (d) => d.severity === "warning",
  );
  if (errors.length > 0)
    return {
      problem: `${named} cannot run on this machine`,
      diagnostics: [...errors, ...warnings],
    };
  // Throws for a store that is there and cannot be read, which stops a run too.
  return { effective, warnings, store: ctx.home.storeOrNone(entry) };
}

function cut(text: string): string {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text;
}

/** A check in the words of the read. */
function viewOf(
  { status, check, detail, withoutFolder }: DoctorCheck,
  clean: (text: string) => string,
): DoctorCheckView {
  const said = clean(withoutFolder ?? detail)
    // What the command's flag leaves out, the read leaves out when it is asked for no probe.
    .replaceAll("(--offline)", "(no ?probe=1)");
  const { message, fix } = messageAndFix(status, said);
  const view: DoctorCheckView = {
    name: cut(clean(check)),
    state: status,
    message: cut(message),
  };
  if (fix !== undefined) view.fix = cut(fix);
  return view;
}

/** At most `MAX_ENTRIES` checks in their own order: what fails is kept first, then what warns. */
function most(checks: readonly DoctorCheck[]): DoctorCheck[] {
  const first = (["fail", "warn", "ok"] as const).flatMap((status) =>
    checks.filter((check) => check.status === status),
  );
  const chosen = new Set(first.slice(0, MAX_ENTRIES));
  return checks.filter((check) => chosen.has(check));
}

async function runChecks(
  ctx: UiContext,
  config: MachineConfig | undefined,
  probe: boolean,
): Promise<Checked> {
  const { home } = ctx.home;
  // As the command has it: with the home's env file under the environment.
  const env = withEnvFile(ctx.home.env);
  const clean = cleaner(home, config, env);
  const machine = { env, cwd: process.cwd(), home };
  const { checks } = await checkMachine(machine);
  if (config === undefined)
    checks.push({
      status: "fail",
      check: "config",
      // Why may quote the file's own lines, so it is not passed on.
      detail: "the machine config cannot be used; run: ofs doctor",
    });
  else {
    const host: DoctorHost = {
      ...machine,
      clean,
      factory: (entry) => readFactory(ctx, config, entry),
    };
    const scope = { sessions: probe, offline: !probe };
    checks.push(...(await checkConfigured(host, config, scope)).checks);
  }
  const sent = most(checks);
  return {
    checks: sent.map((check) => viewOf(check, clean)),
    leftOut: checks.length - sent.length,
    checkedAt: ctx.nowIso(),
  };
}

/**
 * The checks, made now or at most `KEEP_MS` ago. Requests that come while they are made wait for
 * the same ones. Checks that could not be made are not kept.
 */
export function doctorChecks(ctx: UiContext, probe: boolean): Promise<Checked> {
  const mine = kept.get(ctx) ?? new Map<boolean, Kept>();
  kept.set(ctx, mine);
  const config = configOf(ctx);
  const last = mine.get(probe);
  const fresh =
    last !== undefined &&
    last.config === config &&
    (last.at === undefined || ctx.now() - last.at < KEEP_MS);
  if (fresh) return last.checked;
  const next: Kept = { config, checked: runChecks(ctx, config, probe) };
  mine.set(probe, next);
  next.checked.then(
    () => {
      next.at = ctx.now();
    },
    () => {
      if (mine.get(probe) === next) mine.delete(probe);
    },
  );
  return next.checked;
}

/**
 * What the config holds, made small: each list and each text cut to its limit, and no text a path
 * (a model may be named by one). `leftOut` counts the entries of lists that were cut.
 */
export function bounded(setUp: DoctorResponse): Bounded {
  let leftOut = 0;
  // Every value of the answer passes the reviver, however deep it stands.
  const small: unknown = JSON.parse(JSON.stringify(setUp), (_key, one) => {
    if (isString(one)) return cut(withoutPaths(one));
    if (!Array.isArray(one) || one.length <= MAX_ENTRIES) return one;
    leftOut += one.length - MAX_ENTRIES;
    return one.slice(0, MAX_ENTRIES);
  });
  return { setUp: machineSetUp.parse(small), leftOut };
}

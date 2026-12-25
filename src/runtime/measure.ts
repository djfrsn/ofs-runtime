/** Connects `ofs score` and the benchmark runs of `ofs start` (`src/measure`) to the runtime assembly. */
import { resolveAdapters } from "../harness/adapters.js";
import { defaultRole } from "../harness/env.js";
import { MemorySessionTable } from "../harness/session-table.js";
import type { MeasureDeps, MeasureFactory } from "../measure/deps.js";
import { ofsHome } from "../exec/home.js";
import { benchPaths, trialsFolder } from "../measure/paths.js";
import type { TrialIsolation } from "../measure/trial-facts.js";
import {
  judgeCandidates,
  type JudgeCandidate,
} from "../measure/judge-model.js";
import type { EffectiveFactory } from "../model/types.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import type { SourceRead } from "../registry/factory-source.js";
import { machineRoles } from "../review/roles.js";
import { commandActor } from "./actor.js";
import { chooseFactory } from "./api.js";
import type { DriverApart } from "./factory-runtime.js";
import {
  trialIsolation,
  trialLaunch,
  wholeRepositories,
} from "./trial-apart.js";
import { openRuntime, type Runtime, type RuntimeOptions } from "./runtime.js";

/** `forge:owner/name` and `owner/name` keys of the machine config, as `owner/name` -> checkout path. */
function checkoutMap(
  checkouts: Readonly<Record<string, string>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, path] of Object.entries(checkouts)) {
    out[key] = path;
    const bare = key.includes(":") ? key.slice(key.indexOf(":") + 1) : key;
    if (!(bare in out)) out[bare] = path;
  }
  return out;
}

/**
 * The models the machine has for its roles, for a scorer that names none: the config's mappings and
 * the defaults of the roles nobody mapped, the reviewer's too in a factory that has no reviewer.
 */
function judgesOf(
  config: MachineConfig,
  factory: EffectiveFactory,
): JudgeCandidate[] {
  const { adapters } = resolveAdapters(config.adapters);
  const roles = machineRoles(config, factory);
  const author = roles["implementer"]?.adapter ?? config.harness.type;
  roles["reviewer"] ??= defaultRole(config.harness, "reviewer", author);
  return judgeCandidates(roles, (adapter) => adapter in adapters);
}

/**
 * What a benchmark or a scorer needs of a registered factory, on a runtime that is open already:
 * the machine config and the registry, and drivers of their own (same adapters and permission
 * policy as the factory, separate in-memory session tables). The agents of a trial are kept from
 * the checkouts too, and from the exam where the suite has one (`trial-apart.ts`). `read` names the
 * commit the factory is read from; without it, the source a new task would read.
 */
export async function measureFactoryOf(
  runtime: Runtime,
  entry: RegisteredFactory,
  read?: SourceRead,
): Promise<Omit<MeasureFactory, "close">> {
  const prepared = await runtime.prepare(entry, read);
  const createDriver = prepared.createDriver;
  if (!createDriver)
    throw new Error(`factory ${entry.name} has no driver factory`);
  const config = runtime.config();
  let known: TrialIsolation | undefined;
  const isolation = () => (known ??= trialIsolation(runtime.env));
  // The exam and the repository's later history are in these folders.
  const apart = (hiddenFiles: boolean): DriverApart => {
    const own = [prepared.effective.root, entry.path];
    const keepOut = wholeRepositories([
      ...own,
      ...Object.values(config.checkouts),
    ]);
    // The suite hides nothing in the factory's folder, and its workers may use programs in it.
    if (!hiddenFiles) return { keepOut, except: own };
    if (isolation().kind !== "sandbox") return { keepOut };
    const launch = trialLaunch({
      home: ofsHome(runtime.env),
      trials: trialsFolder(
        benchPaths({ name: entry.name, root: entry.path }, runtime.env),
      ),
      secret: keepOut,
      env: runtime.env,
    });
    return { keepOut, launch };
  };
  return {
    factory: prepared.effective,
    store: prepared.store,
    createDriver: (purpose) =>
      createDriver(
        new MemorySessionTable(),
        purpose.kind === "trial" ? apart(purpose.hiddenFiles) : undefined,
      ),
    trialIsolation: isolation,
    checkouts: checkoutMap(config.checkouts),
    defaultHarnessType: config.defaultHarness,
    judges: judgesOf(config, prepared.effective),
    env: runtime.env,
    // A benchmark's commands get the cleaned environment a run's commands get (239).
    commands: { parent: runtime.env, pass: config.commands.env.pass },
    actor: commandActor(runtime),
  };
}

/** `MeasureDeps` on a runtime of its own: the factory is chosen as every other command chooses it. */
export function runtimeMeasureDeps(options: RuntimeOptions = {}): MeasureDeps {
  return {
    async openFactory(selector): Promise<MeasureFactory> {
      const runtime = openRuntime(options);
      try {
        const entry = await chooseFactory(runtime, selector);
        const factory = await measureFactoryOf(runtime, entry);
        return { ...factory, close: () => runtime.close() };
      } catch (error) {
        await runtime.close();
        throw error;
      }
    },
  };
}

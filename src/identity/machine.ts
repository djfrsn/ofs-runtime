/**
 * This machine's named GitHub identities, built from its config: what a delivering stage's
 * `x-ofs.deliver.as` resolves to (docs/config.md).
 *
 * One of these is built per factory build and per `ofs doctor` run, so the tokens it holds live
 * no longer than what built it, and nothing of them is shared between processes.
 */
import { ofsHome } from "../exec/home.js";
import { configPath, type MachineConfig } from "../registry/config.js";
import type { ForgeFetch } from "./forge.js";
import { Identities } from "./tokens.js";

/**
 * The identities of a machine config. The key file of an App identity may not be inside a factory
 * folder, a task workspace or a checkout this machine maps, so each of those is named here.
 */
export function machineIdentities(
  config: MachineConfig,
  env: NodeJS.ProcessEnv,
  forge?: ForgeFetch,
): Identities {
  return new Identities({
    declared: config.identities,
    configFile: configPath(env),
    env,
    places: {
      home: ofsHome(env),
      factories: config.factories,
      checkouts: config.checkouts,
    },
    forge,
  });
}

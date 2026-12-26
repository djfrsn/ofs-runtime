/**
 * Two variables that said again what `OFS_HARNESSES` and `OFS_OPENCODE_MODEL` say
 * (docs/removed.md). Each does what it did for one version, and `ofs doctor` prints what to write
 * in its place. Only names of variables and of agents are said, never the value of a model.
 */

/** Named the agent that makes the change; `defaultHarness` in the machine config wins over it. */
export const DEFAULT_HARNESS_VARIABLE = "OFS_DEFAULT_HARNESS";

/** Said that OpenCode is set up; with `0` or `false`, that it is not. */
export const USE_OPENCODE_VARIABLE = "OFS_USE_OPENCODE";

export interface OldVariable {
  name: string;
  /** What to write in its place so that the same agents do the same work. */
  instead: string;
}

/** What the runtime chose (`HarnessChoice`), as far as the old variables ask. */
interface Chosen {
  type: string;
  source: string;
}

const valueOf = (env: NodeJS.ProcessEnv, name: string) =>
  (env[name] ?? "").trim();

/** The names in a value of `OFS_HARNESSES`, each once. */
export function listedNames(list: string | undefined): string[] {
  const names = (list ?? "").split(",").map((name) => name.trim());
  return [...new Set(names)].filter((name) => name !== "");
}

/** Whether the old switch says no: the model's name alone then does not set OpenCode up. */
export function switchedOff(env: NodeJS.ProcessEnv): boolean {
  return ["0", "false"].includes(
    valueOf(env, USE_OPENCODE_VARIABLE).toLowerCase(),
  );
}

function insteadOfDefault(
  env: NodeJS.ProcessEnv,
  { type, source }: Chosen,
  known: readonly string[],
): string {
  if (source === "configured")
    return "remove it: defaultHarness in the machine config wins over it";
  if (!known.includes(type))
    return "write OFS_HARNESSES=<agent> in its place, with the name of an adapter of this machine";
  const listed = listedNames(env["OFS_HARNESSES"]);
  const names = [type, ...listed.filter((name) => name !== type)].join(",");
  return listed.length > 0
    ? `write OFS_HARNESSES=${names} in its place and in place of the OFS_HARNESSES you have`
    : `write OFS_HARNESSES=${names} in its place`;
}

function insteadOfSwitch(env: NodeJS.ProcessEnv, chosen: Chosen): string {
  const isChosen = chosen.type === "opencode";
  const model = valueOf(env, "OFS_OPENCODE_MODEL") !== "";
  if (switchedOff(env)) {
    const named =
      isChosen || listedNames(env["OFS_HARNESSES"]).includes("opencode");
    return model && !named
      ? "remove it and OFS_OPENCODE_MODEL, which alone sets opencode up"
      : "remove it: it changes nothing";
  }
  if (model)
    return "remove it and keep the line OFS_OPENCODE_MODEL=..., which alone sets opencode up";
  if (isChosen && chosen.source === "configured")
    return "remove it: defaultHarness in the machine config names opencode";
  return "write OFS_OPENCODE_MODEL=<model> in its place, with a name from `ofs models opencode`";
}

/**
 * The old variables that are set, each with what to write in its place. `env` holds the names of
 * the home's env file too; `known` are the adapters of this machine.
 */
export function oldVariables(
  env: NodeJS.ProcessEnv,
  chosen: Chosen,
  known: readonly string[],
): OldVariable[] {
  const old: OldVariable[] = [];
  if (valueOf(env, DEFAULT_HARNESS_VARIABLE) !== "")
    old.push({
      name: DEFAULT_HARNESS_VARIABLE,
      instead: insteadOfDefault(env, chosen, known),
    });
  if (valueOf(env, USE_OPENCODE_VARIABLE) !== "")
    old.push({
      name: USE_OPENCODE_VARIABLE,
      instead: insteadOfSwitch(env, chosen),
    });
  return old;
}

/** The work of `ofs models`; `src/cli/commands/models.ts` declares the command. */
import { resolveAdapters } from "../../harness/adapters.js";
import {
  listAdapterModels,
  type AdapterModels,
  type ListModelsOptions,
} from "../../harness/models.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { json, withRuntime } from "../shared.js";

export interface ModelsFlags {
  json?: boolean;
  /** Select this model in the session before the levels are read. */
  model?: string;
}

/**
 * The model these lines are about, in words. What the **agent** reports for the session is the
 * model in use (`selected`, or `default` when nothing was asked for); the id `--model` gave it is
 * named beside it, and only on its own when the agent reports no model at all — a reader must be
 * able to tell an id that was passed to an agent from a model the agent confirmed (399).
 */
function modelPhrase(found: AdapterModels): string {
  const reported = found.selected ?? found.default;
  const asked = found.asked;
  if (reported === undefined)
    return asked === undefined
      ? "the agent's own, which it does not report"
      : `the one the agent chose for the requested ${asked}, which it does not report`;
  if (asked === undefined) return reported;
  return asked === reported
    ? `${reported} (selected)`
    : `${reported}, which the agent reports for the requested ${asked}`;
}

/**
 * The reasoning levels the agent offers for the model the session is on: what a role's
 * `reasoningLevel` and `ofs run --effort` may name. Another model may offer other levels, so the
 * line says which model these came from, and whether `--model` chose it. Without such an option
 * the level may still reach the agent in its environment (`levelEnv`), unchecked.
 */
function printLevels(io: CliIO, found: AdapterModels): void {
  // Named by every line below: an agent that reports no model list and no levels would
  // otherwise say nothing at all about the model `--model` gave it.
  const model = modelPhrase(found);
  const levels = found.levels;
  if (found.levelEnv !== undefined) {
    io.stdout(
      `it reports no reasoning level option for model ${model}; a reasoning level is passed to the agent in its environment (${found.levelEnv}) and is not checked against a list.\n`,
    );
    return;
  }
  if (levels === undefined) {
    io.stdout(
      `it reports no reasoning level option for model ${model}, so a level cannot be selected for it.\n`,
    );
    return;
  }
  io.stdout(
    `reasoning levels (option \`${levels.option}\`, for model ${model}): ${levels.values.join(", ")}; now ${levels.current}\n`,
  );
  io.stdout(
    "use one as a role's `reasoningLevel` in the machine config, or with `ofs run --effort`.\n",
  );
}

function printModels(io: CliIO, found: AdapterModels): void {
  if (found.models.length === 0) {
    io.stdout(
      `adapter ${found.adapter} reports no model list for a new session.\n`,
    );
    io.stdout(
      found.env
        ? `  it takes the model from ${found.env}, so a worker's \`model\` still reaches it; the agent itself decides which ids it accepts.\n`
        : "  a worker's `model` cannot be selected for this adapter; the agent uses whatever it is configured with.\n",
    );
    printLevels(io, found);
    return;
  }
  io.stdout(
    `adapter ${found.adapter}: ${found.models.length} model${found.models.length === 1 ? "" : "s"}${found.option ? ` (option \`${found.option}\`)` : ""}\n`,
  );
  const width = Math.max(...found.models.map((m) => m.id.length));
  for (const model of found.models) {
    const parts = [
      model.name,
      model.group ? `in ${model.group}` : undefined,
      // The agent reports the session is on this one, with or without `--model`.
      model.selected ? "(selected)" : undefined,
      model.default ? "(default)" : undefined,
    ].filter((p) => p !== undefined);
    io.stdout(
      `  ${model.id.padEnd(width)}${parts.length > 0 ? `  ${parts.join("  ")}` : ""}\n`,
    );
  }
  io.stdout(
    "use an id as a worker's `model` (or `workerDefaults.model`) in the factory.\n",
  );
  printLevels(io, found);
}

/** The models that adapter's agent offers here. Sends no prompt. */
export function modelsAction(
  context: CliContext,
  name: string,
  opts: ModelsFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    const { adapters } = resolveAdapters(runtime.config().adapters);
    const adapter = adapters[name];
    if (!adapter) {
      context.io.stderr(
        `error: no adapter \`${name}\`. Known adapters: ${Object.keys(adapters).toSorted().join(", ")}. Add one under \`adapters\` in the machine config ($OFS_HOME/config.yaml).\n`,
      );
      return EXIT.usage;
    }
    const listOptions: ListModelsOptions = { env: runtime.env };
    if (opts.model !== undefined) listOptions.model = opts.model;
    const found = await listAdapterModels(name, adapter, listOptions);
    if (opts.json) json(context.io, found);
    else printModels(context.io, found);
    return EXIT.ok;
  });
}

import { resolveAdapters } from "../../harness/adapters.js";
import { listAdapterModels, type AdapterModels } from "../../harness/models.js";
import type { CliCommand, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { json, withRuntime } from "../shared.js";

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
      model.default ? "(default)" : undefined,
    ].filter((p) => p !== undefined);
    io.stdout(
      `  ${model.id.padEnd(width)}${parts.length > 0 ? `  ${parts.join("  ")}` : ""}\n`,
    );
  }
  io.stdout(
    "use an id as a worker's `model` (or `workerDefaults.model`) in the factory.\n",
  );
}

/** `ofs models <adapter> [--json]`: the models that adapter's agent offers here. Sends no prompt. */
export const modelsCommand: CliCommand = {
  register(program, context) {
    program
      .command("models")
      .argument(
        "<adapter>",
        "harness type of the adapter, for example claude-code",
      )
      .description(
        "List the models an adapter's agent offers on this machine (opens a session, sends no prompt)",
      )
      .option("--json", "print as JSON")
      .action((name: string, opts: { json?: boolean }) =>
        withRuntime(context, async (runtime) => {
          const { adapters } = resolveAdapters(runtime.config().adapters);
          const adapter = adapters[name];
          if (!adapter) {
            context.io.stderr(
              `error: no adapter \`${name}\`. Known adapters: ${Object.keys(adapters).toSorted().join(", ")}. Add one under \`adapters\` in the machine config ($OFS_HOME/config.yaml).\n`,
            );
            return EXIT.usage;
          }
          const found = await listAdapterModels(name, adapter, {
            env: runtime.env,
          });
          if (opts.json) json(context.io, found);
          else printModels(context.io, found);
          return EXIT.ok;
        }),
      );
  },
};

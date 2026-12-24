import type { Command } from "commander";
import type { RecordsFlags } from "../actions/plugin-records.js";
import type { SetFlags } from "../actions/plugin-settings.js";
import type { CliCommand, CliContext } from "../context.js";

/** The work of every one, loaded when one runs. */
const actions = () => import("../actions/plugin.js");
const settings = () => import("../actions/plugin-settings.js");

/** The option that names one factory; there is no default, so nothing is enabled by where one stands. */
const forFactory = (command: Command) =>
  command.requiredOption(
    "--factory <factory>",
    "the registered factory: its name, id or path",
  );

/** `ofs plugin set`, `unset` and `settings`: what a person supplies for a plugin and one factory. */
function registerSettings(plugin: Command, context: CliContext): void {
  forFactory(
    plugin
      .command("set")
      .description(
        "Set what a plugin needs for one factory: the value of a setting, or where a credential comes from",
      )
      .argument("<id>", "the plugin's id")
      .argument("<name>", "the setting or the credential, as it declares it")
      .argument("[value]", "the value of a setting"),
  )
    .option(
      "--from-env <variable>",
      "a credential is the value of this variable of the runner's environment",
    )
    .option(
      "--from-command <command>",
      "a credential is what this command writes on its standard output",
    )
    .action(
      async (
        id: string,
        name: string,
        value: string | undefined,
        opts: SetFlags,
      ) => (await settings()).setAction(context, { id, name, value }, opts),
    );
  forFactory(
    plugin
      .command("unset")
      .description("Take back what was set for a plugin and one factory")
      .argument("<id>", "the plugin's id")
      .argument("<name>", "the setting or the credential"),
  ).action(async (id: string, name: string, opts: { factory: string }) =>
    (await settings()).unsetAction(context, { id, name }, opts.factory),
  );
  forFactory(
    plugin
      .command("settings")
      .description(
        "Show what a plugin declares and what is set for one factory; of a credential its source, never its value",
      )
      .argument("<id>", "the plugin's id"),
  )
    .option("--json", "print them as JSON")
    .action(async (id: string, opts: { factory: string; json?: boolean }) =>
      (await settings()).settingsAction(context, id, opts),
    );
}

/** `ofs plugin …`: what is installed, what is enabled for which factory, and whether it works (docs/plugins.md). */
export const pluginCommand: CliCommand = {
  register(program, context) {
    const plugin = program
      .command("plugin")
      .description("Install, enable and check plugins on this machine");
    plugin
      .command("install")
      .description("Install a copy of a plugin; nothing of it is run")
      .argument("<path>", "the plugin's folder, or a tarball of it")
      .action(async (path: string) =>
        (await actions()).installAction(context, path),
      );
    plugin
      .command("link")
      .description(
        "Use a plugin from its folder while you develop it: every start reads the folder as it is",
      )
      .argument("<folder>", "the plugin's folder")
      .action(async (folder: string) =>
        (await actions()).linkAction(context, folder),
      );
    plugin
      .command("list")
      .description("List the plugins on this machine")
      .option("--json", "print the plugins as JSON")
      .action(async (opts: { json?: boolean }) =>
        (await actions()).listPluginsAction(context, opts),
      );
    forFactory(
      plugin
        .command("enable")
        .description(
          "Let a plugin run for one factory, with the permissions it asks for",
        )
        .argument("<id>", "the plugin's id"),
    ).action(async (id: string, opts: { factory: string }) =>
      (await actions()).enableAction(context, id, opts.factory),
    );
    forFactory(
      plugin
        .command("disable")
        .description("Stop a plugin from running for one factory")
        .argument("<id>", "the plugin's id"),
    ).action(async (id: string, opts: { factory: string }) =>
      (await actions()).disableAction(context, id, opts.factory),
    );
    plugin
      .command("uninstall")
      .description("Remove a plugin from this machine; its data is kept")
      .argument("<id>", "the plugin's id")
      .option(
        "--purge",
        "also remove the records it stored, how far it was delivered events, the checkpoints of its jobs and what was set for it",
      )
      .action(async (id: string, opts: { purge?: boolean }) =>
        (await actions()).uninstallAction(context, id, opts),
      );
    plugin
      .command("doctor")
      .description(
        "Start each plugin once for every factory it is enabled for and report how it went",
      )
      .argument("[id]", "one plugin's id; default: every plugin")
      .option("--json", "print the report as JSON")
      .action(async (id: string | undefined, opts: { json?: boolean }) =>
        (await actions()).pluginDoctorAction(context, id, opts),
      );
    registerSettings(plugin, context);
    forFactory(
      plugin
        .command("records")
        .description(
          "List the records plugins handed the host for one factory, newest first; no plugin is started",
        )
        .argument("[plugin]", "one plugin's id; default: every plugin"),
    )
      .option("--task <task>", "only the records about this task, by its id")
      .option("--limit <n>", "at most this many records", "50")
      .option("--json", "print the records as one JSON document")
      .action(async (id: string | undefined, opts: RecordsFlags) => {
        const { pluginRecordsAction } = await import(
          "../actions/plugin-records.js"
        );
        await pluginRecordsAction(context, id, opts);
      });
  },
};

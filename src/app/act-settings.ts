/**
 * What the control room's page and its server say to each other about changing a setting of the
 * machine: how many tasks run at once, where a factory is read from, and whether a plugin is
 * enabled for a factory. One schema for both sides; this module imports zod alone (`app/` builds
 * it into the page), as `act.ts` does.
 *
 * Each body says how the setting shall be, never "one more" or "the other way", so a request that
 * is sent twice leaves it as the first one did. Enabling a plugin twice grants the same again.
 */
import { z } from "zod";

export const PARALLEL_TASKS_PATH = "/api/act/settings/parallel-tasks";
export const SOURCE_PATH = "/api/act/settings/source";
export const PLUGIN_ENABLE_PATH = "/api/act/plugins/enable";
export const PLUGIN_DISABLE_PATH = "/api/act/plugins/disable";

/** What opens the machine's config in a terminal, for a setting that no command changes. */
export const OPEN_CONFIG =
  '${EDITOR:-vi} "${OFS_HOME:-$HOME/.ofs}/config.yaml"';

const named = (max: number) => z.string().trim().min(1).max(max);
const names = z.array(z.string().max(200)).max(200);

/** `limits.parallelRuns` of the machine's config. */
export const ParallelTasksBody = z.strictObject({
  parallelRuns: z.number().int().min(1),
});
export type ParallelTasksBody = z.infer<typeof ParallelTasksBody>;

/** Where the factory is read from: a branch (`ofs register --branch`) or the checkout (`--worktree`). */
export const SourceBody = z.discriminatedUnion("from", [
  z.strictObject({
    factory: named(200),
    from: z.literal("branch"),
    branch: named(250),
  }),
  z.strictObject({ factory: named(200), from: z.literal("checkout") }),
]);
export type SourceBody = z.infer<typeof SourceBody>;

export const PluginDisableBody = z.strictObject({
  factory: named(200),
  plugin: named(200),
});
export type PluginDisableBody = z.infer<typeof PluginDisableBody>;

/**
 * Enabling grants a plugin all it asks for. The body says what the person was shown that it asks
 * for, and the server refuses when it asks for something else by now.
 */
export const PluginEnableBody = z.strictObject({
  factory: named(200),
  plugin: named(200),
  permissions: names,
  /** Each as `type@version`. */
  events: names,
  credentials: names,
});
export type PluginEnableBody = z.infer<typeof PluginEnableBody>;

/** What the server says of a setting that is as asked. False when it was so already. */
export const SettingChanged = z.object({ changed: z.boolean() });
export type SettingChanged = z.infer<typeof SettingChanged>;

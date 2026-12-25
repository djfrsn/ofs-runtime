/**
 * What a plugin imports, as `ofs-runtime/plugin-sdk` (docs/plugins.md). It needs only Node, so a
 * plugin bundles it into its entry point and an installed plugin depends on nothing.
 */
import { serve, type PluginDefinition } from "./serve.js";

export type {
  JobAnswer,
  MeasureDeclaration,
  MeasureRecord,
  RecordPage,
  RecordQuery,
  SettingValue,
  SignalRecord,
} from "../protocol.js";
export type { PluginContext, PluginDefinition, PluginJob } from "./serve.js";

/**
 * Defines the plugin and starts answering the host on standard input and output. Call it once,
 * in the entry point. Standard output belongs to the protocol: write logs with `console.error`.
 */
export function definePlugin(definition: PluginDefinition): PluginDefinition {
  serve(definition, {
    input: process.stdin,
    output: process.stdout,
    errors: process.stderr,
    exit: (code) => process.exit(code),
  });
  return definition;
}

/** The factory as its files resolve, for a read that needs more of it than the map shows. */
import { validateFactory } from "../../load/index.js";
import type { EffectiveFactory } from "../../model/types.js";
import {
  componentSourceOptions,
  type RegisteredFactory,
} from "../../registry/config.js";
import type { UiContext } from "./context.js";
import { mapRoot } from "./factory-map.js";

/**
 * The factory as its files resolve, read as the map reads it: offline, and without the roles of
 * this machine. Undefined when its folder or its source cannot be read or its files do not load;
 * the map says why.
 */
export async function effectiveFactory(
  ctx: UiContext,
  entry: RegisteredFactory,
): Promise<EffectiveFactory | undefined> {
  const source = await mapRoot(entry, ctx.home.env);
  if ("problem" in source) return undefined;
  const config = ctx.home.config();
  const { effective } = await validateFactory(source.root, {
    defaultHarnessType: config.defaultHarness,
    ...componentSourceOptions(config, ctx.home.env),
    offline: true,
  });
  return effective ?? undefined;
}
